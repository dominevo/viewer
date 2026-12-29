import Foundation
import UserNotifications

/// The notification service extension: opens the sealed payload, rewrites the
/// visible content, fetches the first attachment, registers the buttons and,
/// when the sender allows it, gives the notification the communication style.
/// Every decision it takes is logged by shape (counts, reasons), never by content.
final class NotificationService: UNNotificationServiceExtension {
  private var contentHandler: ((UNNotificationContent) -> Void)?
  private var bestAttempt: UNMutableNotificationContent?
  private var work: Task<Void, Never>?
  private let delivery = SingleDelivery()
  private var categoryId: String?
  private let contentLock = NSLock()
  private let log = PushKitLog(subsystem: Bundle.main.bundleIdentifier ?? "push-kit", source: "nse")

  override func didReceive(
    _ request: UNNotificationRequest, withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
  ) {
    self.contentHandler = contentHandler
    let content = (request.content.mutableCopy() as? UNMutableNotificationContent) ?? UNMutableNotificationContent()
    bestAttempt = content
    work = Task { [self] in
      let final = await process(request: request, content: content)
      deliver(final)
      // Lines logged after a late delivery (the extension already expired) still reach the disk.
      log.flush()
    }
  }

  override func serviceExtensionTimeWillExpire() {
    log.warning("extension time expired; delivering what is ready")
    work?.cancel()
    if let best = bestAttempt {
      dropCategoryIfEmpty(best)
      deliver(best)
    }
    log.flush()
  }

  private func deliver(_ content: UNNotificationContent) {
    guard delivery.claim(), let handler = contentHandler else { return }
    // What iOS will bind a content extension to: the category as delivered, not as intended.
    let kinds = (content.userInfo[PushKitUserInfo.media] as? [[String: Any]])?.compactMap { $0["kind"] as? String }
    log.info(
      "delivering",
      [
        "category": content.categoryIdentifier.isEmpty ? "none" : content.categoryIdentifier,
        "attachments": content.attachments.count, "mediaKinds": (kinds ?? []).joined(separator: ","),
      ])
    // The process may be suspended the moment the handler runs: write the log first.
    log.flush()
    handler(content)
  }

  // MARK: pipeline

  private func process(request: UNNotificationRequest, content: UNMutableNotificationContent) async
    -> UNNotificationContent
  {
    let started = Date()
    let config: PushKitConfig
    do { config = try PushKitConfig.load() } catch {
      log.error("configuration is incomplete; delivering the payload as it came", ["error": "\(error)"])
      return content
    }
    let failureFlag = DecryptionFailureFlag(config: config)

    // `f` names the key the hub sealed for; a hub that predates it sends none, and every slot is tried.
    let fingerprint = request.content.userInfo["f"] as? String
    let candidates = loadCandidates(config: config, fingerprint: fingerprint)
    let hasSealedPart = Self.hasSealedPart(request.content.userInfo)
    var openedBy: PushSlot?

    if hasSealedPart && candidates.isEmpty {
      return fallback(content, reason: .missingKey, flag: failureFlag)
    }

    var payload: PushPayload
    do {
      payload = try PushPayload.parse(userInfo: request.content.userInfo) { sealed in
        let opened = try PushKeyResolver.decrypt(sealed, candidates: candidates)
        openedBy = opened.slot
        return opened.data
      }
    } catch {
      log.error("payload could not be opened", ["error": "\(error)"])
      return fallback(content, reason: .decryptFailed, flag: failureFlag)
    }
    // The slot that opened the push serves its attachments and buttons; an unsealed push belongs to the one `f` names.
    let slot = openedBy ?? candidates.first?.slot ?? .legacy
    // The device credential of that slot: the full payload, the media and the bucket image are all fetched with it.
    let hubCredentials = ApiCredentials.stored(config: config, slot: slot)
    // Every hub 401 acts on this slot the same way: the one handler for the push, the media and the bucket image.
    let onCredentialRefused = RegistrationStore(config: config, slot: slot).credentialRefused()
    // Read before any call below: a refused credential takes the address with it.
    let registeredAddress = registeredAddress(config: config, slot: slot)
    if payload.more != nil {
      // The full payload is sealed for the same key: only the slot that opened the trimmed one may open it.
      let sameSlot = candidates.filter { $0.slot == slot }
      payload = await PushMore.resolve(
        payload, userInfo: request.content.userInfo, http: URLSessionHTTP(), credentials: hubCredentials,
        onCredentialRefused: onCredentialRefused, open: { sealed in
          try PushKeyResolver.decrypt(sealed, candidates: sameSlot).data
        }, log: log)
    }
    content.userInfo[PushKitUserInfo.slot] = slot.id
    // The delivery waits once, for a bounded moment, for the content and the controls read together.
    let grace = DeliveryGrace()
    startContentPrefetch(payload, config: config, slot: slot, credentials: hubCredentials, started: started, grace: grace)
    log.info(LogRedaction.summary(of: payload))
    if payload.droppedActionCount > 0 {
      log.warning("actions with an unknown type were dropped", ["count": payload.droppedActionCount])
    }

    apply(payload, to: content)
    let token = ApiCredentials.storedForApiActions(config: config, slot: slot)?.token
    await registerButtons(payload, config: config, token: token, content: content)
    if let hub = NotificationHub.userInfoValue(for: payload, openedBy: openedBy, endpoint: { $0 == slot ? registeredAddress : nil }) {
      content.userInfo[PushKitUserInfo.slotHub] = hub
    }
    handOverLive(payload, to: content)
    handOverMedia(payload, to: content)
    if let delivery = DeliveryHandOver.userInfoValue(for: payload) { content.userInfo[PushKitUserInfo.delivery] = delivery }

    let bucket = payload.bucketIdentity()
    // Small, so it goes before the media budget: a missing image is fetched here and cached for the content extension.
    let imageStore = BucketImageStore(config: config)
    if let id = bucket?.imageId, let imageStore = imageStore {
      await BucketImageFetch.ensure(
        id: id, store: imageStore, credentials: hubCredentials,
        onCredentialRefused: onCredentialRefused,
        http: URLSessionHTTP(session: URLSessionHTTP.makeSession(request: BucketImageFetch.timeout, resource: BucketImageFetch.timeout)),
        log: log)
    }
    // The chips' read runs beside the still, so it adds nothing to the banner's wait beyond the shared grace.
    startControlsPreview(payload, config: config, credentials: hubCredentials, started: started, grace: grace)
    await attachFirstMedia(payload, credentials: hubCredentials, onCredentialRefused: onCredentialRefused, to: content)
    await grace.join(extensionElapsed: Date().timeIntervalSince(started))
    dropCategoryIfEmpty(content)

    if payload.bucketId != nil, bucket == nil {
      log.info("bucket not resolved: no name in the push and no full payload")
    }
    if let bucket = bucket { content.userInfo[PushKitUserInfo.bucket] = bucket.userInfoValue }
    guard let sender = payload.communicationSender(bucket: bucket) else {
      log.info("plain notification: no bucket face, no communication style")
      return content
    }
    let avatar = sender.bucket.flatMap { BucketAvatar.pngData(for: $0, store: imageStore) }
    return await CommunicationNotification.apply(to: content, sender: sender, avatar: avatar, log: log)
  }

  private func registeredAddress(config: PushKitConfig, slot: PushSlot) -> String? {
    do { return try RegistrationStore(config: config, slot: slot).apiEndpoint() } catch {
      log.error("the hub address could not be read; the watch leaves the alarm buttons to the system", ["error": "\(error)"])
      return nil
    }
  }

  private static func hasSealedPart(_ userInfo: [AnyHashable: Any]) -> Bool {
    ["enc", "e"].contains { (userInfo[$0] as? String)?.isEmpty == false }
  }

  /// The slot `f` names first, then the legacy slot, then every other slot: its current key, then the one a rotation
  /// replaced (a push sealed before the hub switched). A slot without a key is skipped.
  private func loadCandidates(config: PushKitConfig, fingerprint: String?) -> [PushKeyCandidate] {
    var candidates: [PushKeyCandidate] = []
    do {
      candidates = try PushKeyResolver(config: config).candidates(fingerprint: fingerprint)
    } catch {
      log.error("keychain read failed", ["error": "\(error)"])
    }
    #if DEBUG && targetEnvironment(simulator)
      if candidates.isEmpty, let fixture = DebugFixtureKey.read(appGroup: config.appGroup, log: log) {
        candidates.append(PushKeyCandidate(slot: .legacy, pems: [fixture]))
      }
    #endif
    return candidates
  }

  private func fallback(
    _ content: UNMutableNotificationContent, reason: DecryptionFailureFlag.Reason, flag: DecryptionFailureFlag?
  ) -> UNNotificationContent {
    log.error("showing the neutral text", ["reason": reason.rawValue])
    flag?.set(reason)
    let text = FallbackText.make()
    content.title = text.title
    content.body = text.body
    content.subtitle = ""
    return content
  }

  private func apply(_ payload: PushPayload, to content: UNMutableNotificationContent) {
    if let title = payload.title { content.title = title }
    content.body = payload.bannerBody(neutral: content.body)
    if let subtitle = payload.subtitle { content.subtitle = subtitle }
  }

  // MARK: buttons

  private func registerButtons(
    _ payload: PushPayload, config: PushKitConfig, token: String?, content: UNMutableNotificationContent
  ) async {
    let hubAccess = PushActionAccess(hub: payload.hub, key: payload.capability)
    if let hubAccess = hubAccess {
      content.userInfo[PushKitUserInfo.hub] = hubAccess.hub
      content.userInfo[PushKitUserInfo.capability] = hubAccess.key
    }
    let watch = WatchMuteFact(config: config)
    let groupsMutes = MuteGroup.groupsCategory(userInfo: content.userInfo, watchDraws: watch?.watchDraws() ?? false)
    let buttonless = watch?.watchSetsButtons() ?? false
    let built = ActionCategoryBuilder.build(
      categoryId: config.categoryId, actions: payload.actions, hasToken: token != nil, hasHubAccess: hubAccess != nil,
      groupsMutes: groupsMutes)
    for dropped in built.dropped {
      log.warning("an action was not shown", ["type": dropped.type.rawValue, "reason": dropped.reason])
    }
    let scheme = Bundle.main.object(forInfoDictionaryKey: WidgetDeepLink.schemeKey) as? String ?? ""
    if let destination = payload.tapDestination(scheme: scheme) { content.userInfo[PushKitUserInfo.tapURL] = destination }
    if let icon = payload.openIcon { content.userInfo[PushKitUserInfo.openIcon] = icon }
    let center = UNUserNotificationCenter.current()
    let existing = await center.notificationCategories()
    let plan = CategoryRegistration.plan(
      built: built.category,
      neededWithoutButtons: ExtensionCategory.neededByPayload(payload, hasButtons: false),
      mediaCategoryId: config.mediaCategoryId, existingIds: Set(existing.map(\.identifier)), buttonless: buttonless)
    let chosen: String
    switch plan {
    case .skip: return
    case .reuseExisting(let id):
      chosen = id
      log.info("category reused", ["chosen": id, "buttons": built.buttons.count, "registered": existing.map(\.identifier).sorted().joined(separator: ",")])
    case .register(let category):
      center.setNotificationCategories(CategoryMerge.merge(existing: existing, adding: category))
      chosen = category.identifier
      let registered = await center.notificationCategories().map(\.identifier).sorted()
      log.info("categories registered", ["chosen": chosen, "registered": registered.joined(separator: ","), "mutesGrouped": groupsMutes])
    }
    // The records first: when the time runs out in between, a category without them would be a notification without buttons.
    if built.category != nil { content.userInfo[PushKitUserInfo.buttons] = ActionCategoryBuilder.userInfoValue(for: built.buttons) }
    categoryId = chosen
    content.categoryIdentifier = chosen
  }

  private func commit(_ attachment: UNNotificationAttachment, to content: UNMutableNotificationContent) {
    contentLock.lock()
    defer { contentLock.unlock() }
    content.attachments = [attachment]
  }

  /// Takes the category back when nothing is left for the extension to show
  /// (the image did not download, time ran out before it did).
  private func dropCategoryIfEmpty(_ content: UNMutableNotificationContent) {
    // Under the lock the attachment is either committed or not yet: expiry cannot read it half-way.
    contentLock.lock()
    defer { contentLock.unlock() }
    guard let id = categoryId, content.categoryIdentifier == id else { return }
    let info = content.userInfo
    let keep = ExtensionCategory.needed(
      hasButtons: info[PushKitUserInfo.buttons] != nil, hasImage: !content.attachments.isEmpty,
      hasLive: info[PushKitUserInfo.liveURL] != nil, hasGrant: info[PushKitUserInfo.liveGrantPath] != nil,
      hasMedia: info[PushKitUserInfo.media] != nil, hasControls: info[PushKitUserInfo.controlsGrantPath] != nil,
      hasReview: info[PushKitUserInfo.reviewPath] != nil,
      hasContent: info[PushKitUserInfo.contentPath] != nil)
    if !keep {
      content.categoryIdentifier = ""
      log.info("category dropped: nothing for the extension to show")
    }
  }

  // MARK: content prefetch

  /// The content area of the delivery (`GET content/<dlv>`), kept for the expanded notification to draw at once. It is
  /// started as soon as the reference is known, runs beside everything below: what it does never changes the
  /// notification. iOS may suspend this process once the notification is delivered, so the delivery waits for the read
  /// inside `grace`; past it the read is dropped (`not-awaited`) and the opening asks the hub.
  private func startContentPrefetch(
    _ payload: PushPayload, config: PushKitConfig, slot: PushSlot, credentials: ApiCredentials?, started: Date,
    grace: DeliveryGrace
  ) {
    guard #available(iOS 16.0, *), let path = ContentHandOver.userInfoValue(for: payload) else { return }
    guard let cache = NotificationContentCache(appGroup: config.appGroup) else {
      log.info("content prefetch", ["outcome": "no-app-group"])
      return
    }
    let delivery = NotificationContentClient.segments(of: path)?[1] ?? ""
    NotificationContentPrefetch.start(
      path: path, slot: slot, credentials: credentials, elapsed: Date().timeIntervalSince(started),
      transport: URLSessionControlsTransport(), cache: cache, grace: grace
    ) { [log] report in
      log.info("content prefetch", ["delivery": delivery, "outcome": report.outcome, "bytes": report.bytes, "ms": report.ms])
      // A write that ends just past the grace reports after the delivery wrote the log: this line would wait for the next push.
      log.flush()
    }
  }

  // MARK: controls preview

  /// The linked-device chips of the delivery (`GET controls/<dlv>`, read-only: nothing is minted, nothing is kept in the
  /// keychain), stored for the expanded notification to draw at once. Started beside the still rather than after it: the
  /// call is small and bounded by `ControlsPreview.timeout`, and running it first in line would add to the banner's wait.
  /// The delivery then waits for it inside `grace`. A branch that does not run says why.
  private func startControlsPreview(
    _ payload: PushPayload, config: PushKitConfig, credentials: ApiCredentials?, started: Date, grace: DeliveryGrace
  ) {
    let decision = ControlsPreview.Budget.decide(
      controlsPath: payload.controlsGrantPath, hasCredentials: credentials != nil,
      elapsed: Date().timeIntervalSince(started))
    guard case .run = decision, let path = payload.controlsGrantPath, let credentials else {
      if case .skip(let reason) = decision, reason != "no-controls-reference" {
        log.info("controls preview skipped", ["reason": reason])
      }
      return
    }
    guard let cache = ControlsPreviewCache(appGroup: config.appGroup) else {
      log.info("controls preview skipped", ["reason": "no-app-group"])
      return
    }
    let log = self.log
    let finish = grace.begin { wait in log.info("controls preview not awaited", ["waitMs": Int(wait * 1000)]) }
    ControlsPreview.fetch(
      path: path, version: payload.controlsGrantVersion, deviceID: payload.deviceId, credentials: credentials, transport: URLSessionControlsTransport(),
      cache: cache
    ) { result in
      switch result {
      case .cached: log.info("controls preview cached", ["version": "known"])
      case .stored(let entries): log.info("controls preview stored", ["entries": entries])
      case .skipped(let reason): log.info("controls preview skipped", ["reason": reason])
      }
      finish()
    }
  }

  // MARK: media

  /// A LIVE attachment is a page, not bytes: nothing is downloaded. The URL
  /// travels to the content extension in `userInfo`; any image stays the attachment.
  private func handOverLive(_ payload: PushPayload, to content: UNMutableNotificationContent) {
    // The grant path is only handed over here: the content extension POSTs it when the live pane is shown.
    if let grant = LiveHandOver.grantUserInfoValue(for: payload) {
      content.userInfo[PushKitUserInfo.liveGrantPath] = grant
      if let cameras = LiveHandOver.camerasUserInfoValue(for: payload) { content.userInfo[PushKitUserInfo.liveCameras] = cameras }
      log.info("live grant handed over, not requested", ["cameras": payload.liveCameras.count])
    } else if payload.attachments.contains(where: { $0.mediaType == LiveGrant.mediaType }) {
      log.warning("live grant refused: not a live/<dlv> path")
    }
    if let choice = OpensOn.userInfoValue(for: payload) {
      content.userInfo[PushKitUserInfo.opensOn] = choice
      log.info("opening choice handed over", ["opensOn": choice])
    }
    // The controls reference travels the same way: handed over, never requested here, never a media download.
    if let controls = ControlsHandOver.userInfoValue(for: payload) {
      content.userInfo[PushKitUserInfo.controlsGrantPath] = controls
      log.info("controls grant handed over; the preview read is logged separately")
    } else if payload.attachments.contains(where: { $0.mediaType == ControlsGrant.mediaType }) {
      log.warning("controls grant refused: not a controls/<dlv> path")
    }
    // The review reference too: the content extension reads the set, the service extension never does.
    if let review = ReviewHandOver.userInfoValue(for: payload) {
      content.userInfo[PushKitUserInfo.reviewPath] = review
      log.info("review reference handed over")
    } else if payload.reviewIsMalformed {
      log.warning("review reference refused: not a review/<dlv> path")
    }
    // And the content reference: the area is drawn by the content extension, from the file of the prefetch or from the hub.
    if let reference = ContentHandOver.userInfoValue(for: payload) {
      content.userInfo[PushKitUserInfo.contentPath] = reference
      content.userInfo[PushKitUserInfo.bodyRepeatsContent] = ContentHandOver.bodyRepeats(in: payload)
      log.info("content reference handed over")
    } else if payload.contentIsMalformed {
      log.warning("content reference refused: not a content/<dlv> path")
    }
    let live = payload.attachments.filter { $0.mediaType == AttachmentPolicy.liveMediaType }
    guard !live.isEmpty else { return }
    guard let value = LiveHandOver.userInfoValue(for: payload) else {
      log.warning("live attachment refused: not an https URL", ["count": live.count])
      return
    }
    content.userInfo[PushKitUserInfo.liveURL] = value
    log.info("live attachment handed over, not downloaded", ["host": URL(string: value)?.host ?? ""])
  }

  /// The whole ordered media list goes to the content extension in the clear `userInfo` (the payload is sealed);
  /// it fetches the other items when the view opens. Only the first still is downloaded here, so the collapsed
  /// push stays fast.
  private func handOverMedia(_ payload: PushPayload, to content: UNMutableNotificationContent) {
    let parsed = MediaHandOver.parse(for: payload)
    MediaHandOver.log(parsed.drops, to: log)
    guard let value = MediaHandOver.userInfoValue(for: payload) else {
      if !parsed.drops.isEmpty { log.warning("media refused: no acceptable entry", ["dropped": parsed.drops.count]) }
      return
    }
    content.userInfo[PushKitUserInfo.media] = value
    log.info("media list handed over", ["count": value.count, "kinds": value.compactMap { $0["kind"] }.joined(separator: ",")])
  }

  /// The collapsed picture: the stills only, each tried in turn until one attaches, within `AttachmentPlan.budget`.
  /// A GIF, a clip or audio is never fetched here; the expanded view loads it when it is selected.
  private func attachFirstMedia(
    _ payload: PushPayload, credentials: ApiCredentials?, onCredentialRefused: @escaping CredentialRefusedHandler,
    to content: UNMutableNotificationContent
  ) async {
    let candidates = AttachmentPlan.candidates(from: payload.attachments)
    guard !candidates.isEmpty else {
      log.info("no still to attach", ["deferred": payload.attachments.count])
      return
    }
    let outcome = await AttachmentPlan.firstAttachment(
      of: candidates,
      attempt: { candidate, timeout in
        try await self.fetchAttachment(
          candidate, credentials: credentials, onCredentialRefused: onCredentialRefused, timeout: timeout)
      },
      onFailure: { attempt, candidate, failure in
        log.warning(
          "attachment was not added",
          ["attempt": attempt, "of": candidates.count, "type": candidate.mediaType, "reason": failure.reason])
      })
    guard let outcome = outcome else { return }
    commit(outcome.value.attachment, to: content)
    log.info(
      "attachment added",
      ["attempt": outcome.attempt, "of": candidates.count, "type": outcome.candidate.mediaType,
        "ext": outcome.value.fileExtension])
  }

  private func fetchAttachment(
    _ candidate: AttachmentCandidate, credentials: ApiCredentials?, onCredentialRefused: @escaping CredentialRefusedHandler,
    timeout: TimeInterval
  ) async throws -> FetchedAttachment
  {
    guard let credentials = credentials else { throw AttachmentFailure.noCredentials }
    guard
      let request = HubRoute.artifactRequest(value: candidate.path, mediaType: candidate.mediaType, credentials: credentials, timeout: timeout)
    else {
      throw HubRoute.artifactUnavailableReason(value: candidate.path, credentials: credentials) == "insecure-endpoint"
        ? AttachmentFailure.insecureEndpoint : AttachmentFailure.invalidPath
    }
    let downloaded: Downloaded
    do {
      downloaded = try await Downloader(byteCap: candidate.byteCap, timeout: timeout).download(request)
    } catch let error as DownloadError {
      error.reportRefusal(token: credentials.token, to: onCredentialRefused)
      throw AttachmentFailure.download(error)
    }
    guard
      let fileExtension = AttachmentPolicy.fileExtension(
        mediaType: candidate.mediaType, urlPath: candidate.path, mimeType: downloaded.mimeType)
    else { throw AttachmentFailure.unsupportedType }
    let named = downloaded.fileURL.deletingLastPathComponent().appendingPathComponent("media.\(fileExtension)")
    do { try FileManager.default.moveItem(at: downloaded.fileURL, to: named) } catch {
      throw AttachmentFailure.fileMove("\(error)")
    }
    do {
      return FetchedAttachment(
        attachment: try UNNotificationAttachment(identifier: "media", url: named, options: nil),
        fileExtension: fileExtension)
    } catch { throw AttachmentFailure.attachmentInit("\(error)") }
  }
}

private struct FetchedAttachment {
  let attachment: UNNotificationAttachment
  let fileExtension: String
}

/// The handler may be called once. Expiry and completion race; the first wins.
final class SingleDelivery {
  private let lock = NSLock()
  private var used = false
  func claim() -> Bool {
    lock.lock()
    defer { lock.unlock() }
    if used { return false }
    used = true
    return true
  }
}

#if DEBUG && targetEnvironment(simulator)
  /// Simulator debug builds only: lets `simctl push` be tested without the app
  /// having registered. The file is written by the script in
  /// `modules/push-kit/scripts/`; this code is not compiled into a device or
  /// Release build.
  enum DebugFixtureKey {
    static func read(appGroup: String?, log: PushKitLog) -> String? {
      guard let appGroup = appGroup,
        let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup)
      else { return nil }
      let file = container.appendingPathComponent("pushkit-debug-private-key.json")
      guard let text = try? String(contentsOf: file, encoding: .utf8) else { return nil }
      log.warning("using the debug fixture key")
      return text
    }
  }
#endif
