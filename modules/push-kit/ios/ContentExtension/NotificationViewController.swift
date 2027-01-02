import UIKit
import UserNotifications
import UserNotificationsUI

/// The expanded notification: a header, the main media pane and, when there is more than one item, a strip of
/// tiles under it. The default content is hidden (Info.plist), so everything shown is drawn here. This
/// controller only wires the pieces: `HeaderView`, `MediaView` (the pane), `MediaStrip` and `MediaSession`
/// (what is ready, loading or failed). System colours and the black media stage are the original's.
final class NotificationViewController: UIViewController, UNNotificationContentExtension {
  private let log = PushKitLog(subsystem: Bundle.main.bundleIdentifier ?? "push-kit", source: "nce")
  private lazy var executor: ActionExecutor? = {
    do { return ActionExecutor.live(config: try PushKitConfig.load(), log: log) } catch {
      log.error("configuration is incomplete; buttons do nothing", ["error": "\(error)"])
      return nil
    }
  }()

  private let stack = UIStackView()
  private let header = HeaderView()
  private let mediaView = MediaView()
  private let strip = MediaStrip()
  private let controlsRow = ControlGridView()
  private let reviewCanvas = ReviewCanvasView()
  private let reviewPanel = ReviewPanelView()
  private var review: ReviewCoordinator?
  /// The area the app describes (planning#1502): read by the coordinator, drawn in the slot, nothing here but the wiring.
  private let contentSlot = ContentSlot()
  private var contentRead: ContentCoordinator?
  private var contentHeight: NSLayoutConstraint?
  /// The answer block of that content (planning#1504): its state is the coordinator's, the slot draws it below the area.
  private let askSlot = AskSlot()
  private var askRead: AskCoordinator?
  private var askHeight: NSLayoutConstraint?
  /// The block of the content on screen was handed to the coordinator: a second `contentChanged` does not restart it.
  private var askStarted = false
  /// The alarm's buttons (planning#1550), drawn below the area. Only while the slot draws
  /// them are they off the system's list.
  private let alarmSlot = AlarmSlot()
  private lazy var alarmPanel = AlarmPanel(
    AlarmPanel.Ports(
      canDraw: { [weak self] in
        // The slot enters the stack when the view loads.
        self?.loadViewIfNeeded()
        return self?.alarmSlot.canDraw == true
      },
      unlocked: { [log] in DeviceLockProbe.isProvenUnlocked(log: log) },
      // Closing the notification suspends this process.
      hold: { FinishingTime.hold { ProcessInfo.processInfo.performExpiringActivity(withReason: "alarm-button", using: $0) } },
      send: { [weak self] id, answer in
        guard let self, let executor = self.executor else { return answer(.failed("no-credentials")) }
        executor.respond(actionIdentifier: id, userInfo: self.pushUserInfo, requestIdentifier: self.notificationID, completion: answer)
      },
      deliver: { work in DispatchQueue.main.async(execute: work) },
      now: { ProcessInfo.processInfo.systemUptime },
      changed: { [weak self] in self?.alarmChanged($0) },
      dropped: { [log] in log.info("an alarm button did nothing", ["reason": $0]) }))
  private var alarmHeight: NSLayoutConstraint?
  /// The buttons the system's list was last set without.
  private var listedWithout: Set<String> = []
  /// `content/<dlv>`: the reference the area is read with, when the push carries one.
  private var contentPath: String?
  /// The text only says the content again: it is left out while the area is drawn.
  private var bodyRepeats = false
  private var reviewCanvasHeight: NSLayoutConstraint?
  private var reviewPanelHeight: NSLayoutConstraint?
  /// `review/<dlv>`: the reference the review set is read with, when the push carries one.
  private var reviewPath: String?
  /// The review's frame as it came, nothing drawn on it: what the picture tile shows.
  private var reviewPicture: UIImage?
  /// The push's own info, kept so the verdict buttons can be hidden once the review is usable.
  private var pushUserInfo: [AnyHashable: Any] = [:]
  /// The review panel answers for the verdict buttons of the notification on screen.
  private var verdictsHidden = false
  /// The mute durations are open; it survives every redraw of the button list (`applyButtons`).
  private var choosingMute = false
  /// Holds the chips row's space (a neutral block) from expand until the linked devices answer.
  private let controlsPlaceholder = GridPlaceholderView()
  private var controlsPlaceholderHeight: NSLayoutConstraint?
  /// The push carries media (tiles or a still): the pane's space is held from expand until it resolves.
  private var mediaExpected = false
  /// Fires once when an unresolved reservation times out, so the space of a hub that never answers is given back.
  private var reservationTimer: DispatchWorkItem?
  private var controls: ControlsCoordinator?
  private lazy var passBroker = LivePassBroker(
    cache: (try? PushKitConfig.load()).map(LivePassCache.init(config:)), transport: URLSessionLiveGrantTransport())
  private var mediaHeight: NSLayoutConstraint?
  private var scopedURL: URL?
  private var pin = NotificationPin()
  /// Every control of the notification presses only for a tap (planning#1618).
  private let tapGuard = TapGuard()
  private var grantGate = LiveGrantGate()
  private var session: MediaSession?
  private var liveURL: URL?
  /// What the pane starts on, and the way back when a chosen tile cannot be shown (planning#1715).
  private var opening = NotificationOpening(nil, in: MediaTileModel(tiles: []))
  /// The live cameras of the push, the primary first (two at most, planning#1249), with what each tile knows on its own:
  /// `live/<dlv>`, asked with the device credential when that camera's pane is shown; its HLS decisions (planning#1359); how
  /// it ended. A new one per notification shown.
  private var cameras = LiveCameras()
  /// `controls/<dlv>`: the reference the linked-device chips take their pass from, when the push
  /// carries one. Without it there are no chips.
  private var controlsPath: String?
  /// The list version the push named for it, when it did.
  private var controlsVersion: String?
  /// The camera the hub said the notification is about; seeds the open timeline so its first lines carry the tag.
  private var deliveryDeviceId: Int?
  /// When the viewer tapped the live tile; nil while the live view starts on its own (then the expand is the zero).
  private var liveTapAt: Date?
  /// When this notification was expanded: the origin of the open timeline until the tap (planning#1314).
  private var expandAt = Date()
  /// The open of this notification, from expand to the first picture. Written once: `playing`, or `abandoned`/`failed`.
  private var openTimeline: LiveTimeline?
  /// The live tile `openTimeline` is about.
  private var openTile: String?
  /// `openTimeline` is on screen in the media view (which abandons it when the pane is replaced).
  private var openAttached = false
  /// The live pane was asked for (tap, or the live tile is the default): only then is an unfinished open reported.
  private var liveRequested = false
  private var networkLabel: String?
  private let networkProbe = NetworkPathProbe()
  /// The hub slot that sent the notification on screen: the icon picks of THAT hub are the ones that apply.
  private var pushSlot: PushSlot = .legacy
  /// The device credential of the slot that opened this notification; every hub call of the view carries it.
  private var hubCredentials: ApiCredentials?
  /// Acts on that slot when the hub refuses its credential, whichever call it was (planning#1285).
  private var onCredentialRefused: CredentialRefusedHandler?
  /// What the pane shows now (tile, state, poster): the same signature again does not restart a clip.
  /// A live view on screen is `keepsLiveView`'s to leave alone.
  private var displayedSignature: String?
  private var notificationID = ""
  /// The audio tile the viewer tapped; it starts playing as soon as its file is shown.
  private var autoplayID: String?
  private var legacyStill: (url: URL, kind: AttachmentPolicy.MediaKind)?

  override func viewWillAppear(_ animated: Bool) {
    super.viewWillAppear(animated)
    controls?.resume()
    session?.resume()
  }

  override func viewDidDisappear(_ animated: Bool) {
    super.viewDidDisappear(animated)
    // After the dismiss animation (tearing down earlier collapses the layout mid-animation);
    // the live page keeps decoding video until then.
    controls?.stop()
    contentSlot.forgetPages()
    session?.cancel()
    // The process is suspended right after: the open that never showed a picture is written now.
    abandonOpen()
    mediaView.tearDown()
    log.flush()
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    // First line of the process: written now, so a later crash cannot lose proof the extension launched.
    log.info("view loaded")
    log.flush()
    networkProbe.start { [weak self] label in
      self?.networkLabel = label
      self?.openTimeline?.network = label
    }
    header.onTap = { [weak self] in self?.openApp() }
    view.addGestureRecognizer(tapGuard)

    mediaView.translatesAutoresizingMaskIntoConstraints = false
    mediaView.onStageCollapsed = { [weak self] in self?.refreshSize() }
    mediaView.onContentChange = { [weak self] in self?.refreshSize() }
    mediaView.onPlaybackChange = { [weak self] playing in
      if playing { self?.extensionContext?.mediaPlayingStarted() } else { self?.extensionContext?.mediaPlayingPaused() }
    }
    mediaHeight = mediaView.heightAnchor.constraint(equalToConstant: 0)
    mediaHeight?.isActive = true

    strip.translatesAutoresizingMaskIntoConstraints = false
    strip.heightAnchor.constraint(equalToConstant: MediaStrip.height).isActive = true
    strip.isHidden = true
    strip.onSelect = { [weak self] id in self?.choose(id, userTapped: true) }
    mediaView.onAudioLine = { [weak self] line in
      guard let self else { return }
      var metadata: [String: Any] = [:]
      if let device = self.paneDevice { metadata["deviceId"] = device }
      if line.warning { self.log.warning(line.message, metadata) } else { self.log.info(line.message, metadata) }
    }
    strip.onRetry = { [weak self] id in
      self?.opening.tapped()
      switch self?.session?.model.tile(id: id)?.kind {
      case .live?: self?.retryLive(id)
      case .review?: self?.review?.retry()
      default: self?.session?.retry(id)
      }
    }
    mediaView.onLiveFailed = { [weak self] in self?.livePageFailed() ?? false }

    controlsPlaceholder.translatesAutoresizingMaskIntoConstraints = false
    controlsPlaceholder.isHidden = true
    controlsPlaceholderHeight = controlsPlaceholder.heightAnchor.constraint(equalToConstant: 0)
    controlsPlaceholderHeight?.isActive = true

    controlsRow.translatesAutoresizingMaskIntoConstraints = false
    controlsRow.isHidden = true
    let picks = (try? PushKitConfig.load()).flatMap(ControlIconPicks.init(config:))
    let controls = ControlsCoordinator(
      row: controlsRow, log: log,
      localPick: { [weak self] camera, device in
        picks?.pick(slot: self?.pushSlot ?? .legacy, camera: camera, device: device)
      })
    controls.onChange = { [weak self] in self?.refreshSize() }
    controlsRow.onTouchedCellChange = { [weak self] in self?.tapGuard.dropTouches() }
    reviewCanvas.translatesAutoresizingMaskIntoConstraints = false
    reviewCanvas.isHidden = true
    reviewCanvasHeight = reviewCanvas.heightAnchor.constraint(equalToConstant: 0)
    reviewCanvasHeight?.isActive = true
    reviewPanel.translatesAutoresizingMaskIntoConstraints = false
    reviewPanel.isHidden = true
    reviewPanelHeight = reviewPanel.heightAnchor.constraint(equalToConstant: 0)
    reviewPanelHeight?.isActive = true
    contentSlot.translatesAutoresizingMaskIntoConstraints = false
    contentSlot.isHidden = true
    contentSlot.onTraitChange = { [weak self] in self?.refreshSize() }
    contentHeight = contentSlot.heightAnchor.constraint(equalToConstant: 0)
    contentHeight?.isActive = true
    let contentRead = ContentCoordinator(
      transport: URLSessionControlsTransport(), cache: NotificationContentCache(appGroup: (try? PushKitConfig.load())?.appGroup),
      log: { [log] message, fields in log.info(message, fields) })
    contentRead.onChange = { [weak self] in self?.contentChanged() }
    self.contentRead = contentRead
    askSlot.translatesAutoresizingMaskIntoConstraints = false
    askSlot.isHidden = true
    askSlot.onTraitChange = { [weak self] in self?.refreshSize() }
    askHeight = askSlot.heightAnchor.constraint(equalToConstant: 0)
    askHeight?.isActive = true
    let askRead = Self.askCoordinator(log: log)
    askRead.onChange = { [weak self] in self?.askChanged() }
    askSlot.onChoose = { [weak askRead] in askRead?.choose($0) }
    askSlot.onAdvance = { [weak self, weak askRead] in
      askRead?.advance()
      self?.tapGuard.dropTouches()
    }
    askSlot.onOpen = { [weak self] in self?.openApp() }
    self.askRead = askRead
    alarmSlot.translatesAutoresizingMaskIntoConstraints = false
    alarmSlot.isHidden = true
    alarmSlot.onTraitChange = { [weak self] in self?.refreshSize() }
    alarmSlot.onTap = { [weak self] in self?.alarmPanel.tap($0) }
    alarmSlot.onPlaced = { [weak self] in self?.alarmPanel.placed(top: Double($0), height: Double($1)) }
    alarmHeight = alarmSlot.heightAnchor.constraint(equalToConstant: 0)
    alarmHeight?.isActive = true
    let review = ReviewCoordinator(canvas: reviewCanvas, panel: reviewPanel, log: log)
    review.onChange = { [weak self] in self?.refreshSize() }
    review.onObjectChange = { [weak self] in self?.tapGuard.dropTouches() }
    review.onPhase = { [weak self] phase, picture in self?.reviewMoved(to: phase, picture: picture) }
    review.onFullySaved = { [weak self] in self?.reviewDone() }
    self.review = review
    controls.onOpenApp = { [weak self] in self?.openApp() }
    self.controls = controls

    stack.axis = .vertical
    stack.spacing = CGFloat(ContentSizing.spacing)
    stack.addArrangedSubview(header)
    stack.addArrangedSubview(mediaView)
    stack.addArrangedSubview(reviewCanvas)
    stack.addArrangedSubview(strip)
    stack.addArrangedSubview(contentSlot)
    stack.addArrangedSubview(askSlot)
    stack.addArrangedSubview(alarmSlot)
    stack.addArrangedSubview(reviewPanel)
    stack.addArrangedSubview(controlsPlaceholder)
    stack.addArrangedSubview(controlsRow)
    stack.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(stack)
    NSLayoutConstraint.activate([
      stack.topAnchor.constraint(equalTo: view.topAnchor),
      stack.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      stack.trailingAnchor.constraint(equalTo: view.trailingAnchor),
    ])
  }

  deinit {
    abandonOpen()
    log.flush()
    networkProbe.stop()
    scopedURL?.stopAccessingSecurityScopedResource()
    mediaView.tearDown()
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    refreshSize()
  }

  /// The height is set explicitly (iOS opens the container at the Info.plist ratio and grows it only from here),
  /// at every state change: content applied, media loaded or failed, tile switched, controls changed.
  private func refreshSize() {
    let width = layoutWidth
    let waited = Date().timeIntervalSince(expandAt)
    // Everything under the strip belongs to one of two panels, and the selected picture says which one is there.
    let panel = NotificationPanel.shown(selected: session?.selectedID)
    let reviewShown = panel == .review && review?.phase == .ready
    let canvasHeight = reviewShown ? reviewCanvas.preferredHeight(forWidth: width) : 0
    var mediaState: ContentSizing.PartState = reviewShown ? (canvasHeight > 0 ? .loaded(Double(canvasHeight)) : .hidden) : mediaPartState(width: width)
    reviewCanvas.isHidden = canvasHeight <= 0
    if reviewCanvasHeight?.constant != canvasHeight { reviewCanvasHeight?.constant = canvasHeight }
    let areaState = panel.part(contentSlot.isShowing ? .loaded(Double(contentSlot.height(forWidth: width))) : .hidden, of: .general)
    let areaHeight = CGFloat(ContentSizing.height(of: areaState, waited: waited) ?? 0)
    contentSlot.isHidden = areaHeight <= 0
    // Before the header is measured below, so the text leaves and the area comes in one change of height.
    header.leaveBodyOut(ContentHandOver.leavesBodyOut(repeats: bodyRepeats, areaHeight: Double(areaHeight)))
    // Measured once per width and text size (the host keeps it); the coordinator logs the first and any change of the flag.
    if areaHeight > 0 { contentRead?.drawn(clipped: contentSlot.isClipped) }
    if contentHeight?.constant != areaHeight { contentHeight?.constant = areaHeight }
    // The answer block holds its place while its state is read (the fresh block, measured and not drawn), like the
    // other late parts: what is below it does not move when it appears.
    // With nothing between them the header and the question are ONE card (planning#1818): decided before either is
    // measured, because the join changes the height of both.
    let joined = ContentSizing.joinsHeader(
      ask: askSlot.isShowing && !reviewShown ? 1 : 0,
      between: [ContentSizing.height(of: mediaState, waited: waited), strip.isHidden ? nil : Double(MediaStrip.height), Double(areaHeight)])
    askSlot.setJoined(joined)
    let askMeasured = askSlot.isShowing ? Double(askSlot.height(forWidth: width)) : 0
    let askState = panel.part(
      askMeasured <= 0 ? .hidden : askSlot.isConcealed ? .loading(reserved: askMeasured, observed: 0) : .loaded(askMeasured), of: .general)
    let askBlockHeight = CGFloat(ContentSizing.height(of: askState, waited: waited) ?? 0)
    askSlot.isHidden = askBlockHeight <= 0
    if askHeight?.constant != askBlockHeight { askHeight?.constant = askBlockHeight }
    let isOneCard = joined && askBlockHeight > 0
    header.setJoined(isOneCard)
    let headerGap = isOneCard ? 0 : CGFloat(ContentSizing.spacing)
    if stack.customSpacing(after: header) != headerGap { stack.setCustomSpacing(headerGap, after: header) }
    // The alarm's buttons belong to neither panel: they are on no other list, so they are there whichever picture is selected.
    let alarmButtonsHeight = alarmSlot.height(forWidth: width)
    let alarmState = alarmButtonsHeight > 0 ? ContentSizing.PartState.loaded(Double(alarmButtonsHeight)) : .hidden
    alarmSlot.isHidden = alarmButtonsHeight <= 0
    if alarmHeight?.constant != alarmButtonsHeight { alarmHeight?.constant = alarmButtonsHeight }
    let panelState = panel.part(.loaded(Double(reviewPanel.height(forWidth: width))), of: .review)
    let panelHeight = CGFloat(ContentSizing.height(of: panelState, waited: waited) ?? 0)
    reviewPanel.isHidden = panelHeight <= 0
    if reviewPanelHeight?.constant != panelHeight { reviewPanelHeight?.constant = panelHeight }
    controls?.setSuppressed(panel == .review)
    let fit = CGSize(width: width, height: UIView.layoutFittingCompressedSize.height)
    func fitted(_ part: UIView) -> Double? {
      part.isHidden ? nil : Double(part.systemLayoutSizeFitting(fit, withHorizontalFittingPriority: .required, verticalFittingPriority: .fittingSizeLevel).height)
    }
    // Chips: the real row once it is drawn, else one row of neutral placeholder until the devices answer.
    let reservedChips = controlsRow.reservedHeight(width: width)
    var chips = ContentSizing.PartState.hidden
    if let real = fitted(controlsRow) {
      chips = .loaded(real)
    } else if controls?.isAwaitingFirstAnswer == true {
      chips = .loading(reserved: reservedChips, observed: 0)
    }
    chips = panel.part(chips, of: .general)
    let chipsHeight = ContentSizing.height(of: chips, waited: waited)
    controlsPlaceholder.isHidden = controlsRow.isHidden == false || chipsHeight == nil
    controlsPlaceholderHeight?.constant = CGFloat(chipsHeight ?? 0)
    let others: [ContentSizing.PartState] = [
      fitted(header).map { .loaded($0) } ?? .hidden, strip.isHidden ? .hidden : .loaded(Double(MediaStrip.height)),
      areaState, askState, alarmState, panelState, chips,
    ]
    if !reviewShown, alarmSlot.isShowing, pictureCanShrink, let wanted = ContentSizing.height(of: mediaState, waited: waited) {
      mediaState = .loaded(
        ContentSizing.pictureHeight(
          wanted, others: ContentSizing.totalHeight(states: others, waited: waited) + ContentSizing.spacing,
          room: Double(UIScreen.main.bounds.height) * ContentSizing.viewedShare))
    }
    let media = reviewShown ? nil : ContentSizing.height(of: mediaState, waited: waited)
    if mediaHeight?.constant != CGFloat(media ?? 0) { mediaHeight?.constant = CGFloat(media ?? 0) }
    mediaView.isHidden = media == nil
    // The one card is as wide as the notification: when nothing stands under it, it is also where the notification ends.
    let endsInCard = isOneCard && [alarmState, panelState, chips].allSatisfy { (ContentSizing.height(of: $0, waited: waited) ?? 0) <= 0 }
    let total = ContentSizing.totalHeight(states: others + [mediaState], waited: waited, joins: isOneCard ? 1 : 0, flushEnd: endsInCard)
    let size = CGSize(width: width, height: CGFloat(total))
    if preferredContentSize != size { preferredContentSize = size }
  }

  /// The pane holds a still picture or the place of one: a clip and a live view keep their shape and their controls.
  private var pictureCanShrink: Bool {
    if session?.selectedID.flatMap({ session?.model.tile(id: $0) })?.kind == .live { return false }
    switch mediaView.kind {
    case .image?, .gif?, nil: return true
    case .video?, .audio?, .live?: return false
    }
  }

  private var layoutWidth: CGFloat { view.bounds.width > 0 ? view.bounds.width : UIScreen.main.bounds.width }

  /// The content coordinator answered: the area is drawn when there is one, and the slot is empty on every other outcome.
  private func contentChanged() {
    if case .shown(let area)? = contentRead?.display {
      contentSlot.show(area, in: self)
      header.showSummary(area.summary)
      if !askStarted {
        askStarted = true
        askRead?.start(block: area.ask, contentPath: contentPath, slot: pushSlot)
        drawAsk()
      }
    } else {
      contentSlot.clear()
      header.showSummary(nil)
      resetAsk()
    }
    refreshSize()
  }

  /// The block's state changed: it opened, an answer was marked, the step moved. The slot redraws, the height follows.
  private func askChanged() {
    drawAsk()
    refreshSize()
  }

  /// The block's state when there is one; until then the fresh block, concealed, holding the place.
  private func drawAsk() {
    askSlot.show(askRead?.state ?? askRead?.reserving, concealed: askRead?.state == nil, in: self)
  }

  private func resetAsk() {
    askStarted = false
    askRead?.replaced()
    askSlot.clear()
  }

  /// The coordinator of the answer block. The queue of unsent answers is in the app group, shared with the app, and
  /// its files are read and written off the main thread; each answer is sent with the credential of the slot that
  /// received its notification.
  private static func askCoordinator(log: PushKitLog) -> AskCoordinator {
    let config = try? PushKitConfig.load()
    return AskCoordinator(
      queue: config.flatMap { AskStoredAccess.queue(config: $0, log: log) }, transport: URLSessionControlsTransport(),
      credentials: { slot in config.flatMap { AskStoredAccess.credentials(config: $0)(slot) } },
      onCredentialRefused: { slot in config.flatMap { AskStoredAccess.onCredentialRefused(config: $0)(slot) } },
      log: { message, fields in log.info(message, fields) })
  }

  /// What the media pane stands for: held at 16:9 from expand while the file or the live view is on its way,
  /// the real height once it is drawn, nothing when it failed without leaving a stage.
  private func mediaPartState(width: CGFloat) -> ContentSizing.PartState {
    let observed = mediaView.kind == nil ? 0 : Double(mediaView.preferredHeight(forWidth: width))
    guard mediaExpected else { return observed > 0 ? .loaded(observed) : .hidden }
    // The review frame is a camera frame: its place is held at that shape until it is there, however long it takes (its
    // read ends by itself), and whatever the shape of the picture standing in for it. The same for its clean picture.
    let awaitsPicture = session?.selectedID == MediaTileModel.pictureTileID && reviewPicture == nil && review?.isFrameless != true
    if awaitsPicture || NotificationPanel.shown(selected: session?.selectedID) == .review {
      return .loaded(ContentSizing.reservedMediaHeight(width: Double(width)))
    }
    let selected = session?.selectedID.flatMap { id in session?.model.tile(id: id) }
    let state = session?.selectedID.flatMap { session?.states[$0] }
    // The second camera has no picture to stand in for it: its place keeps the shape its view will have.
    if selected?.id == MediaTileModel.secondLiveTileID, mediaView.kind != .live {
      return .loaded(ContentSizing.reservedMediaHeight(width: Double(width)))
    }
    if mediaView.kind == nil {
      switch state {
      case .failed?, .gone?: return .failed
      default: break
      }
    }
    let waitingForLive = selected?.kind == .live && mediaView.kind != .live
    if mediaView.kind == nil || waitingForLive || state == .loading {
      return .loading(reserved: ContentSizing.reservedMediaHeight(width: Double(width)), observed: observed)
    }
    return .loaded(observed)
  }

  // MARK: UNNotificationContentExtension

  func didReceive(_ notification: UNNotification) {
    // The extension may be torn down without a disappear callback: the log is written on the way out.
    log.info("didReceive", ["category": notification.request.content.categoryIdentifier])
    log.flush()
    defer { log.flush() }
    // iOS calls this again for every newer notification of the same thread while this one is
    // shown. The first stays: its buttons must act on it, not on whatever arrived since.
    guard pin.offer(identifier: notification.request.identifier, userInfo: notification.request.content.userInfo)
      != .ignoreNewer
    else {
      log.info("a newer notification of the thread was ignored", ["id": notification.request.identifier])
      // The system may have put the newer one's list there; its category can be the one without buttons.
      applyButtons()
      return
    }
    let content = notification.request.content
    header.apply(
      title: content.title, subtitle: content.subtitle, body: content.body,
      bucket: BucketIdentity(userInfo: content.userInfo),
      openIcon: OpenAppButton.icon(fromUserInfo: content.userInfo) { CatalogIcons.path(for: $0) != nil })
    pushUserInfo = content.userInfo
    verdictsHidden = false
    alarmPanel.show(ButtonRecord.decode(userInfo: pushUserInfo), delivery: ActionExecutor.notificationId(pushUserInfo))
    applyButtons()
    showMedia(of: content, id: notification.request.identifier)
    refreshSize()
  }

  func didReceive(
    _ response: UNNotificationResponse,
    completionHandler completion: @escaping (UNNotificationContentExtensionResponseOption) -> Void
  ) {
    // "Mute" and "Back" only change the list: nothing is sent and the notification stays open.
    if let choosing = MuteGroup.choosing(afterTap: response.actionIdentifier) {
      choosingMute = choosing
      applyButtons()
      return completion(.doNotDismiss)
    }
    guard let executor = executor else { return completion(.dismiss) }
    // The system closes this extension the moment `completion` runs, so it
    // runs when the work is finished, never before.
    let source = pin.actionSource(
      responseIdentifier: response.notification.request.identifier,
      responseUserInfo: response.notification.request.content.userInfo)
    executor.respond(
      actionIdentifier: response.actionIdentifier, userInfo: source.userInfo,
      // What iOS delivers to the app for this response, so the app finds the action already handled.
      requestIdentifier: response.notification.request.identifier
    ) {
      outcome in
      DispatchQueue.main.async { self.end(outcome.tapEnd, answering: completion) }
    }
  }

  /// The one way the notification ends itself: for a button of the list, through the answer iOS waits for; for a button
  /// drawn in the panel (Send), which iOS knows nothing of, through the extension's own request for the same thing.
  private func end(
    _ end: NotificationTapEnd, answering completion: ((UNNotificationContentExtensionResponseOption) -> Void)? = nil
  ) {
    switch (end, completion) {
    case (.close, let completion?): completion(.dismiss)
    case (.closeAndForward, let completion?): completion(.dismissAndForwardAction)
    case (.close, nil):
      log.flush()
      extensionContext?.dismissNotificationContentExtension()
    case (.closeAndForward, nil): openApp()
    }
  }

  /// Every object is answered and the hub took it: nothing is left to do with this notification, so it also leaves the
  /// notification list. Only here: iOS has no "read" for one that was merely expanded, and that one stays.
  private func reviewDone() {
    let id = notificationID
    if !id.isEmpty { UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: [id]) }
    end(.close)
  }

  /// The one place the button list is set, from the notification on screen and what is open in it.
  private func applyButtons() {
    listedWithout = alarmPanel.inside
    ActionBar.apply(userInfo: pushUserInfo, to: extensionContext, hidingVerdicts: verdictsHidden, drawnInside: alarmPanel.inside,
      choosingMute: choosingMute)
  }

  /// The alarm's buttons changed: they are redrawn, and the system's list holds the ones that are not drawn.
  private func alarmChanged(_ announcement: String?) {
    alarmSlot.show(alarmPanel.drawn, in: self)
    if alarmPanel.inside != listedWithout { applyButtons() }
    refreshSize()
    if let announcement { UIAccessibility.post(notification: .announcement, argument: announcement) }
  }

  // MARK: media

  private func showMedia(of content: UNNotificationContent, id: String) {
    scopedURL?.stopAccessingSecurityScopedResource()
    scopedURL = nil
    session?.cancel()
    // A newer notification replaces the one on screen: its unfinished open ends here.
    abandonOpen()
    // What the pane drew belonged to that notification: two live-only ones have the same signature, and the second must start.
    displayedSignature = nil
    expandAt = Date()
    liveTapAt = nil
    notificationID = id
    var attachment: (url: URL, kind: AttachmentPolicy.MediaKind)?
    if let first = content.attachments.first, first.url.startAccessingSecurityScopedResource() {
      scopedURL = first.url
      if let kind = AttachmentPolicy.mediaKind(fileExtension: first.url.pathExtension) {
        attachment = (first.url, kind)
      } else {
        log.warning("attachment type is not shown", ["ext": first.url.pathExtension])
      }
    }
    liveURL = LiveHandOver.url(fromUserInfo: content.userInfo)
    controlsPath = ControlsHandOver.path(fromUserInfo: content.userInfo)
    controlsVersion = ControlsHandOver.version(fromUserInfo: content.userInfo)
    reviewPath = ReviewHandOver.path(fromUserInfo: content.userInfo)
    reviewPicture = nil
    contentPath = ContentHandOver.path(fromUserInfo: content.userInfo)
    bodyRepeats = ContentHandOver.bodyRepeats(fromUserInfo: content.userInfo)
    contentRead?.replaced()
    contentSlot.clear()
    resetAsk()
    deliveryDeviceId = DeliveryHandOver.facts(fromUserInfo: content.userInfo).deviceId
    // A plain live page (the test push) is the only live view of its notification.
    cameras = LiveCameras(liveURL == nil ? LiveHandOver.cameras(fromUserInfo: content.userInfo) : [], device: deliveryDeviceId)
    let primary = cameras.all.first?.path
    // The open is timed from this expand, so the pass fetched below is on it before anyone taps.
    if liveURL != nil || primary != nil { _ = liveOpen(MediaTileModel.liveTileID) }
    let config = try? PushKitConfig.load()
    let slot = (content.userInfo[PushKitUserInfo.slot] as? String).map { PushSlot(id: $0) } ?? .legacy
    pushSlot = slot
    hubCredentials = config.flatMap { ApiCredentials.stored(config: $0, slot: slot) }
    onCredentialRefused = config.map { RegistrationStore(config: $0, slot: slot).credentialRefused() }
    let reviewPhase = ReviewPhase.atOpen(hasReference: reviewPath != nil, hasCredentials: hubCredentials != nil)
    review?.reset(to: reviewPhase)
    let exchangeNow = grantGate.show(id: id, hasLiveURL: liveURL != nil, hasGrant: primary != nil)
    let reservation = controlsReservation(hasGrant: controlsPath != nil)
    controls?.reset(reserve: reservation == .reserve)
    if case .skip(let reason) = reservation, controlsPath != nil { log.info("controls placeholder skipped", ["reason": reason]) }
    drawStoredControls()

    // Drops are logged once, by the service extension; this list is what it already accepted.
    let items = MediaHandOver.items(fromUserInfo: content.userInfo)
    let media = MediaTileModel.build(items: items, liveNames: liveURL == nil ? cameras.all.map(\.name) : [nil])
    legacyStill = items.isEmpty ? attachment : nil
    // The review is in the strip from the start, first and selected. The notification's own picture, which has the pane to
    // itself without a review, becomes a tile next to it.
    let model = reviewPhase.hasTile ? media.addingReview(attachment: legacyStill.flatMap { MediaTileModel.attachmentTileKind($0.kind) }) : media
    mediaExpected = !model.tiles.isEmpty || legacyStill != nil
    reservationTimer?.cancel()
    let timer = DispatchWorkItem { [weak self] in self?.refreshSize() }
    reservationTimer = timer
    DispatchQueue.main.asyncAfter(deadline: .now() + ContentSizing.reservationTimeout + 0.05, execute: timer)
    let prefetcher = MediaPrefetcher(
      appGroup: config?.appGroup, slot: slot, credentials: hubCredentials, onCredentialRefused: onCredentialRefused, log: log)
    // The content kept for this notification is about to be read: it does not go to make room. Its age is judged by that read.
    let keptContent = contentPath.flatMap { NotificationContentCache.fileName(slot: slot, path: $0) }
    prefetcher.prune(protected: Set(items.map(MediaCache.fileName(for:)) + [keptContent].compactMap { $0 }))
    var preloaded: [String: URL] = [:]
    if let attachment, let tile = Self.tile(of: attachment.kind, in: model) { preloaded[tile] = attachment.url }
    if let own = legacyStill, model.tile(id: MediaTileModel.attachmentTileID) != nil { preloaded[MediaTileModel.attachmentTileID] = own.url }
    let session = MediaSession(model: model, preloaded: preloaded, prefetcher: prefetcher, log: log)
    session.onStateChange = { [weak self] id in self?.stateChanged(id) }
    session.onArrival = { [weak self] id in self?.itemArrived(id) }
    session.onLoss = { [weak self] id in self?.itemLost(id) }
    self.session = session
    log.info("media opened", ["tiles": model.tiles.count, "preloaded": preloaded.count])

    strip.configure(model)
    strip.isHidden = !model.showsStrip
    // Only the stills are fetched at open: the other tiles wait for their selection, showing their poster.
    let atOpen = Set(model.fetchedAtOpen.map(\.id))
    for tile in model.tiles where tile.item != nil { strip.setState(atOpen.contains(tile.id) ? .loading : .idle, for: tile.id) }
    if reviewPhase == .loading { strip.setState(.loading, for: MediaTileModel.reviewTileID) }
    for id in preloaded.keys { stateChanged(id) }
    session.start()
    opening = NotificationOpening(OpensOn(userInfo: content.userInfo), in: model)
    if let chosen = opening.onTrial {
      log.info("opened on the chosen tile", ["tile": chosen])
      // The person chose to open on live, so a sleeping camera is woken as by a tap.
      if model.tile(id: chosen)?.kind == .live { _ = cameras.withUse(of: chosen) { $0.tapped() } }
    }
    if let first = opening.first {
      choose(first)
    } else if let legacy = legacyStill {
      mediaView.show(fileURL: legacy.url, kind: legacy.kind)
    }
    // The chips are listed here, at expand, with the device credential (no pass). The live exchange of a push without
    // a controls reference still starts here; with one, it waits for the live pane.
    // The review set is read next to the media, never ahead of it: the first picture does not wait for it.
    // Answers an earlier notification could not send go now, whatever this one shows.
    askRead?.flushAll()
    // The content area is drawn here when the service extension kept it, and read next to the media when it did not; a
    // push without one, or an iOS that cannot draw it, is untouched.
    var drawable = false
    if #available(iOS 16.0, *) { drawable = true }
    contentRead?.start(
      path: contentPath, slot: slot, credentials: hubCredentials, supported: drawable, onCredentialRefused: onCredentialRefused)
    if let path = reviewPath { review?.start(path: path, credentials: hubCredentials, onCredentialRefused: onCredentialRefused) }
    if let path = controlsPath {
      controls?.start(path: path, credentials: hubCredentials, onCredentialRefused: onCredentialRefused)
    } else if primary != nil, exchangeNow {
      acquirePass(MediaTileModel.liveTileID, id: id, announceFailure: false)
    }
  }

  private func controlsReservation(hasGrant: Bool) -> ControlsReservation.Decision {
    var count: Int?
    if hasGrant, let version = controlsVersion, let device = deliveryDeviceId,
      let cache = ControlsPreviewCache(appGroup: (try? PushKitConfig.load())?.appGroup) {
      count = cache.entryCount(deviceID: device, version: version)
    }
    return ControlsReservation.decide(hasGrant: hasGrant, deviceID: deliveryDeviceId, cachedEntryCount: count)
  }

  /// The cached list of the push's version, drawn before the exchange so the row opens at its real height. No version,
  /// or one not cached, leaves the path (placeholder, then the list) untouched.
  private func drawStoredControls() {
    guard controlsPath != nil else { return }
    let cache = ControlsPreviewCache(appGroup: (try? PushKitConfig.load())?.appGroup)
    controls?.cache = cache
    guard let version = controlsVersion, let device = deliveryDeviceId else {
      return log.info("controls cache miss", ["reason": "no-version-or-camera"])
    }
    guard let cache else { return log.info("controls cache miss", ["reason": "no-app-group"]) }
    // A push version that misses (the list changed in flight) is rare and just waits for the GET.
    guard let preview = cache.read(deviceID: device, version: version) else { return log.info("controls cache miss", ["reason": "not-cached"]) }
    log.info("controls cache hit", ["entries": preview.entries.count])
    controls?.drawStored(preview)
  }

  /// The tile the notification attachment stands for: the still, else the first item of its kind.
  private static func tile(of kind: AttachmentPolicy.MediaKind, in model: MediaTileModel) -> String? {
    let wanted: MediaItem.Kind
    switch kind {
    case .image: wanted = .image
    case .gif: wanted = .gif
    case .video: wanted = .video
    case .audio, .live: return nil
    }
    // The attachment is a file: it never stands for an item the hub is still making.
    let there = model.tiles.filter { $0.item?.pending != true }
    if wanted == .image, let still = there.first(where: { $0.kind == .still }) { return still.id }
    return there.first { $0.item?.kind == wanted }?.id
  }

  /// The review's read ended or started again: its tile says so, and the pane does what the model decided.
  private func reviewMoved(to phase: ReviewPhase, picture: UIImage?) {
    guard let session else { return }
    let id = MediaTileModel.reviewTileID
    switch phase {
    case .absent: break
    case .loading:
      strip.setState(.loading, for: id)
    case .ready:
      reviewPicture = picture
      if let picture {
        strip.setPicture(picture, for: id)
        strip.setPicture(picture, for: MediaTileModel.pictureTileID)
      } else {
        // A count without a frame: the notification's own picture takes the pane, when it is there.
        standInForReview()
      }
      strip.setState(.ready, for: id)
      // The panel answers for the Correct / Wrong buttons.
      verdictsHidden = true
      applyButtons()
    case .failed: strip.setState(.failed, for: id)
    case .gone: strip.setState(.gone, for: id)
    case .denied: strip.setState(.denied, for: id)
    }
    switch session.model.paneChange(on: phase, selected: session.selectedID) {
    case .stay: break
    case .redraw: if let selected = session.selectedID { display(selected) }
    case .select(let target): choose(target)
    }
    refreshSize()
  }

  /// The notification's own picture under a question that has no frame of its own.
  private func standInForReview() {
    guard review?.isFrameless == true, let file = posterFile(), let picture = MediaView.downsampled(file, maxPixels: 1280) else { return }
    review?.standIn(picture)
    strip.setPicture(picture, for: MediaTileModel.reviewTileID)
  }

  /// The chosen tile could not be shown: the pane goes to the tile it opens on without a choice, and the failed one says so
  /// in the strip. False when there is nowhere to go, or when `id` is not the tile the notification opened on.
  private func leaveChosen(_ id: String) -> Bool {
    guard let session, let target = opening.failed(id, in: session.model, review: review?.phase ?? .absent) else { return false }
    log.info("the chosen tile could not be shown", ["tile": id, "to": target])
    choose(target)
    return true
  }

  private func choose(_ id: String, userTapped: Bool = false) {
    guard let session, let tile = session.model.tile(id: id) else { return }
    if tile.kind == .review, review?.phase.canBeSelected != true { return }
    if userTapped { opening.tapped() }
    // Audio plays only when the viewer picked it: it is never started by the notification opening.
    autoplayID = userTapped && tile.kind == .audio ? id : nil
    // The other camera's open ends here, before this one's tap is timed; `display` releases its player before asking.
    if tile.kind == .live, let open = openTile, open != id { abandonOpen() }
    // The pane had opened on its own and a sleeping camera refused the glance: this tap opens it again, as a play.
    // The open on screen ends first, so the new one is timed from this tap.
    if userTapped, tile.kind == .live, cameras.withUse(of: id, { $0.tapped() }) {
      abandonOpen()
      displayedSignature = nil
    }
    if userTapped, tile.kind == .live, liveTapAt == nil {
      let tap = Date()
      liveTapAt = tap
      openTimeline?.tapped(at: tap)
    }
    session.select(id)
    strip.select(id)
    display(id)
  }

  /// A tap on the live tile that failed: it is asked for again, as the viewer's.
  private func retryLive(_ id: String) {
    cameras.retried(id)
    strip.setState(.idle, for: id)
    abandonOpen()
    displayedSignature = nil
    choose(id, userTapped: true)
  }

  private func stateChanged(_ id: String) {
    guard let session, let state = session.states[id] else { return }
    switch state {
    case .loading: strip.setState(.loading, for: id)
    case .failed: strip.setState(.failed, for: id)
    case .gone: strip.setState(.gone, for: id)
    case .ready(let url):
      strip.setState(.ready, for: id)
      if let tile = session.model.tile(id: id), tile.kind != .live,
        let image = MediaView.downsampled(url, maxPixels: 240), tile.item?.kind != .video, tile.item?.kind != .audio
      {
        strip.setPicture(image, for: id)
      }
      // A GIF, a clip and live borrow the still as their poster once it is there.
      if session.model.tile(id: id)?.kind == .still, let image = MediaView.downsampled(url, maxPixels: 240) {
        for other in session.model.borrowers(of: id, reviewReady: review?.phase == .ready) { strip.setPicture(image, for: other.id) }
        standInForReview()
      }
    }
    if state == .failed || state == .gone, leaveChosen(id) { return refreshSize() }
    // The pane follows its selected tile, and a poster arriving redraws what waits on it.
    if let selected = session.selectedID, selected == id || session.model.tile(id: selected)?.posterID == id {
      display(selected)
    }
    refreshSize()
  }

  /// An item the hub was still making came: it is shown by itself unless the person picked another tile.
  private func itemArrived(_ id: String) {
    guard let session, session.model.arrivalTakesPane(id, selected: session.selectedID, picked: opening.picked) else { return }
    choose(id)
  }

  /// It will never come: its tile goes, and the pane goes back to the picture when it was waiting there.
  private func itemLost(_ id: String) {
    guard let session else { return }
    strip.remove(id)
    strip.isHidden = !session.model.showsStrip
    if session.selectedID == id, !leaveChosen(id), let target = session.model.usualFirstID { choose(target) }
    refreshSize()
  }

  /// The still file of the notification, the poster of whatever is not loaded.
  private func posterFile() -> URL? {
    guard let session else { return legacyStill?.url }
    for tile in session.model.tiles where tile.kind == .still {
      if case .ready(let url)? = session.states[tile.id] { return url }
    }
    return legacyStill?.url
  }

  private func display(_ id: String) {
    guard let session, let tile = session.model.tile(id: id) else { return }
    defer { refreshSize() }
    if tile.kind == .live, MediaTileModel.keepsLiveView(of: id, open: openTile, attached: openAttached) { return }
    let poster = tile.kind == .live ? livePoster(id) : posterFile()
    let state = session.states[id]
    let reviewReady = tile.kind == .review && review?.phase == .ready
    let pictureIn = id == MediaTileModel.pictureTileID && reviewPicture != nil
    let signature = reviewReady || pictureIn ? id : MediaTileModel.paneSignature(of: id, state: state, poster: poster)
    guard signature != displayedSignature else { return }
    displayedSignature = signature
    if tile.kind == .review {
      // A live view or a clip that had the pane stops. The frame has its own pane; until it is there the picture already
      // known stands in, with the pane's loading sign.
      if liveRequested { abandonOpen() }
      if reviewReady { mediaView.tearDown() } else { mediaView.showLoading(posterFileURL: tile.posterID == nil ? nil : poster) }
      return
    }
    if tile.kind == .live {
      startLive(id, poster: poster)
      return
    }
    // Another tile took the pane: a live open still waiting for its pass or its picture is over.
    if liveRequested { abandonOpen() }
    guard let item = tile.item else {
      if id == MediaTileModel.pictureTileID { mediaView.show(picture: reviewPicture) }
      // The notification's own attachment, a tile since the review frame took the pane.
      if id == MediaTileModel.attachmentTileID, let own = legacyStill {
        mediaView.show(fileURL: own.url, kind: own.kind)
        if autoplayID == id {
          autoplayID = nil
          mediaView.play()
        }
      }
      return
    }
    switch state {
    case .ready(let url)?:
      mediaView.show(fileURL: url, kind: Self.paneKind(item.kind))
      if autoplayID == id {
        autoplayID = nil
        mediaView.play()
      }
    case .failed?:
      mediaView.showLoading(posterFileURL: tile.posterID == nil ? nil : poster)
      mediaView.showNotice(MediaText.text(.unavailable))
    case .gone?:
      mediaView.showLoading(posterFileURL: tile.posterID == nil ? nil : poster)
      // It was waited for with the loading sign up: the wait is over.
      mediaView.showNotice(MediaText.text(.gone), ended: item.pending)
    default:
      mediaView.showLoading(posterFileURL: tile.posterID == nil ? nil : poster)
    }
  }

  private static func paneKind(_ kind: MediaItem.Kind) -> AttachmentPolicy.MediaKind {
    switch kind {
    case .image: return .image
    case .gif: return .gif
    case .video: return .video
    case .audio: return .audio
    }
  }

  /// The live pane with its open timeline (planning#1314): timed from the tap, every step written to the log and
  /// the summary, and each failure, flushed at once because the process may be suspended right after.
  ///
  /// `outcome` is the exchange answer the page came from: when it offered an HLS session the platform player opens
  /// that instead (planning#1359), and the page is what it falls back to. A plain LIVE page has no answer and no HLS.
  private func showLive(_ tile: String, _ url: URL, poster: URL?, outcome: LiveGrant.Outcome? = nil) {
    // A live view shown again is a new open: the old one ends where it was.
    if openAttached { abandonOpen() }
    liveRequested = true
    var hls: LiveHls.Target?
    let canAskFresh = cameras.path(of: tile) != nil
    let route = cameras.withUse(of: tile) {
      $0.route(outcome?.transport ?? .page(skipped: nil), pass: outcome?.pass, now: Date(), canAskFresh: canAskFresh)
    }
    // Decided before the open is attached to the pane: a renewal is still the same open, waiting for its pass.
    if route == .refresh, canAskFresh, let outcome {
      // The pass is about to expire and the session would end with it: a fresh one first. Should the hub not
      // answer, the open goes ahead on the pass in hand.
      mediaView.showLoading(posterFileURL: poster)
      return acquirePass(tile, id: notificationID, announceFailure: true, fresh: true, inHand: outcome)
    }
    let open = liveOpen(tile)
    openAttached = true
    switch route {
    case .hls(let target): hls = target
    case .refresh: break
    case .page(let skipped?):
      // The hub offered HLS and the page opens instead: the summary says so, with the reason.
      open.transport = "webrtc"
      open.hlsSkipped = skipped
      var metadata: [String: Any] = ["reason": skipped]
      if let device = cameras.device(of: tile) { metadata["deviceId"] = device }
      log.info("live hls offered but not used", metadata)
    case .page(nil): break
    }
    let id = notificationID
    mediaView.showLive(
      url: url, stillFileURL: poster, timeline: open, hls: hls, intent: cameras.use(of: tile).intent,
      onHlsFallBack: { [weak self] reason, intent in self?.hlsFellBack(tile, reason: reason, intent: intent, id: id) ?? .page },
      hlsLog: { [log] line in
        let metadata: [String: Any] = ["deviceId": line.deviceId]
        switch line.level {
        case .info: log.info(line.message, metadata)
        case .warning: log.warning(line.message, metadata)
        }
      },
      log: { [log] message in log.warning(message) },
      timing: { [weak self] line in self?.emit(line) })
  }

  /// The HLS open of notification `id` gave way; its player and session are released. `.page` is loaded by the media
  /// view itself; the other two are started here, after it returned.
  private func hlsFellBack(_ tile: String, reason: String, intent: LiveHls.Intent, id: String) -> LiveHlsUse.Next {
    let next = cameras.withUse(of: tile) { $0.fellBack(reason: reason, intent: intent) }
    guard next != .page else { return .page }
    DispatchQueue.main.async { [weak self] in
      guard let self, self.notificationID == id, self.grantGate.isCurrent(id),
        MediaTileModel.liveAnswerIsShown(of: tile, selected: self.session?.selectedID)
      else { return }
      switch next {
      case .page: break
      case .freshPage:
        // The hub refused the token the page was built on: the page of a fresh pass, never of the cached one.
        guard self.cameras.path(of: tile) != nil else { return }
        // The open that fell back is over; the page of the fresh pass is a new one.
        self.abandonOpen()
        self.liveRequested = true
        // Out of the cache now: should the fresh exchange fail, the refused pass is not what the next ask gets.
        self.passBroker.forget(id: LiveCameras.passID(notification: id, tile: tile))
        self.mediaView.showLoading(posterFileURL: self.livePoster(tile))
        self.acquirePass(tile, id: id, announceFailure: true, fresh: true)
      case .reopen:
        self.abandonOpen()
        self.displayedSignature = nil
        if let selected = self.session?.selectedID { self.display(selected) }
      }
    }
    return next
  }

  /// The open timeline of this notification: kept while unfinished, else a new one from the same expand.
  private func liveOpen(_ tile: String) -> LiveTimeline {
    if let open = openTimeline, !open.isFinished { return open }
    let open = LiveTimeline(expandAt: expandAt, deviceId: cameras.device(of: tile))
    open.network = networkLabel
    if let tap = liveTapAt { open.tapped(at: tap) }
    openTimeline = open
    openTile = tile
    openAttached = false
    return open
  }

  private func emit(_ line: LiveTimeline.Line) {
    log.info(line.message, line.metadata)
    if line.urgent { log.flush() }
  }

  private func markOpen(_ step: String, deviceId: Int? = nil, detail: [String: String] = [:]) {
    guard let open = openTimeline else { return }
    for line in open.mark(step, at: Date(), deviceId: deviceId, detail: detail) { emit(line) }
  }

  /// The camera the pane is about, for the log: the second camera's own while it is the one on screen.
  private var paneDevice: Int? {
    session?.selectedID == MediaTileModel.secondLiveTileID ? cameras.device(of: MediaTileModel.secondLiveTileID) : deliveryDeviceId
  }

  /// The picture under a live view until its first frame. The notification's still is the primary's: the other camera has none.
  private func livePoster(_ tile: String) -> URL? { tile == MediaTileModel.secondLiveTileID ? nil : posterFile() }

  /// Ends the open without a picture, once: a finished open (played, or already abandoned) writes nothing.
  private func abandonOpen() {
    // A notification whose live tile was never asked for has no open to report; its pass steps are dropped.
    if liveRequested, let open = openTimeline, let line = open.abandon(at: Date()) { emit(line) }
    openTimeline = nil
    openTile = nil
    openAttached = false
    liveRequested = false
    // The next open is timed from its own tap, never from this one's.
    liveTapAt = nil
  }

  /// Live starts only here: the tile was tapped, the rule opens on it, or the notification opened on it because the push has
  /// nothing before it. The still, when it is there by now, stays under it until the first frame.
  /// One view at a time: `showLoading` releases what the pane was playing, the other camera included, before this one is
  /// asked for.
  private func startLive(_ tile: String, poster: URL?) {
    // What the pane was playing goes now, so the answer below opens a view and does not find one.
    if openAttached { abandonOpen() }
    if let end = cameras.end(of: tile) { return showLiveEnd(end, of: tile) }
    liveRequested = true
    if cameras.isPair { _ = liveOpen(tile) }
    if let live = liveURL {
      showLive(tile, live, poster: poster)
    } else if cameras.path(of: tile) != nil {
      mediaView.showLoading(posterFileURL: poster)
      // The broker answers from a valid pass or the request already in flight, and asks the hub again only when
      // the pass has expired (the hub mints a fresh token per GET).
      acquirePass(tile, id: notificationID, announceFailure: true)
    } else {
      mediaView.showLoading(posterFileURL: poster)
    }
  }

  /// How one of two cameras ended stays on its tile: the pane says so while it is selected, and the other is untouched.
  private func liveEnded(_ end: LiveEnd, of tile: String) {
    cameras.ended(end, of: tile)
    switch end {
    case .gone: strip.setState(.gone, for: tile)
    case .denied: strip.setState(.denied, for: tile)
    case .failed: strip.setState(.failed, for: tile)
    }
    if leaveChosen(tile) { return }
    if MediaTileModel.liveAnswerIsShown(of: tile, selected: session?.selectedID) { showLiveEnd(end, of: tile) }
  }

  private func showLiveEnd(_ end: LiveEnd, of tile: String) {
    mediaView.showLoading(posterFileURL: livePoster(tile))
    let text: String
    switch end {
    case .gone: text = LiveGrant.message(for: .gone)
    case .denied: text = ReviewText.text(.notAllowed)
    case .failed: text = LiveGrant.message(for: .unavailable)
    }
    mediaView.showNotice(text, ended: true)
    refreshSize()
  }

  /// Whether an end of this camera's live view is written on its tile: with two cameras, and when the notification was to open
  /// on it and has another picture to go to. Any other live view ends as it always did.
  private func tileTakesEnd(_ tile: String) -> Bool {
    guard !cameras.isPair, let session else { return cameras.isPair }
    var trial = opening
    return trial.failed(tile, in: session.model, review: review?.phase ?? .absent) != nil
  }

  /// The live page on screen did not load. True when this controller drew what takes its place.
  private func livePageFailed() -> Bool {
    guard let tile = session?.selectedID, tileTakesEnd(tile) else { return false }
    liveEnded(.failed, of: tile)
    return true
  }

  /// The live pass is asked for when the live pane is shown, and again whenever the live pane is shown after it
  /// expired; the broker reuses a valid one. Never in the service extension.
  ///
  /// `fresh` asks the hub past the cached pass (planning#1359). `inHand` is the answer the live view opens on when
  /// the fresh one could not be had: a pass that is only about to expire is still a pass.
  private func acquirePass(
    _ tile: String, id: String, announceFailure: Bool, fresh: Bool = false, inHand: LiveGrant.Outcome? = nil
  ) {
    guard let grant = cameras.path(of: tile) else { return }
    markOpen("pass-start")
    passBroker.pass(
      id: LiveCameras.passID(notification: id, tile: tile), path: grant, credentials: hubCredentials, fresh: fresh, onCredentialRefused: onCredentialRefused
    ) { [weak self] answer in
      DispatchQueue.main.async {
        guard let self = self else { return }
        let outcome = answer.liveURL == nil ? (inHand ?? answer) : answer
        // The user moved on to another notification: its view is not this one's, and neither are its cameras.
        let current = self.grantGate.isCurrent(id)
        if current { self.cameras.learned(device: answer.pass?.deviceID, of: tile) }
        var metadata: [String: Any] = [:]
        if let device = answer.pass?.deviceID ?? (current ? self.cameras.device(of: tile) : nil) { metadata["deviceId"] = device }
        self.log.info(answer.logLine, metadata)
        if answer.liveURL == nil, inHand != nil {
          self.log.info("live pass not renewed: opening on the pass in hand", metadata)
        }
        if let warning = outcome.warning { self.log.warning(warning, metadata) }
        self.log.flush()
        guard current else { return }
        // The viewer chose the other camera while this one's exchange ran: the open on screen is not this one's.
        let selected = self.session?.selectedID
        let otherCamera = selected != tile && selected.flatMap { self.cameras.path(of: $0) } != nil
        if !otherCamera {
          let source = outcome.fromCache ? "cache" : (outcome.pass == nil && outcome.liveURL == nil ? "failed" : "network")
          self.markOpen("pass-end", deviceId: self.cameras.device(of: tile), detail: ["source": source])
          if outcome.liveURL == nil, outcome.failure != nil, announceFailure {
            self.markOpen("failure", detail: ["step": "pass"])
          }
        }
        if let live = outcome.liveURL {
          // The viewer chose another tile while the exchange ran: the live view waits for the next tap. A second answer for
          // a view that is already open (two asks joined one exchange) does not open it again.
          guard MediaTileModel.liveAnswerIsShown(of: tile, selected: selected), !self.openAttached else { return }
          self.showLive(tile, live, poster: self.livePoster(tile), outcome: outcome)
          self.refreshSize()
        } else if announceFailure, self.tileTakesEnd(tile), let end = LiveEnd(outcome) {
          self.liveEnded(end, of: tile)
        } else if let failure = outcome.failure, announceFailure, MediaTileModel.liveAnswerIsShown(of: tile, selected: selected) {
          // A failure of a live view the pane no longer shows is not written over what took its place.
          let text = LiveGrant.message(for: failure)
          if self.mediaView.kind == nil {
            self.header.appendToBody(text)
          } else {
            self.mediaView.showNotice(text)
          }
          self.refreshSize()
        }
      }
    }
  }

  @objc private func openApp() {
    extensionContext?.performNotificationDefaultAction()
  }

  // MARK: system play / pause overlay

  var mediaPlayPauseButtonType: UNNotificationContentExtensionMediaPlayPauseButtonType {
    mediaView.usesSystemOverlay ? .overlay : .none
  }

  var mediaPlayPauseButtonFrame: CGRect {
    mediaView.convert(mediaView.bounds, to: view)
  }

  var mediaPlayPauseButtonTintColor: UIColor { .white }

  func mediaPlay() { mediaView.play() }
  func mediaPause() { mediaView.pause() }
}
