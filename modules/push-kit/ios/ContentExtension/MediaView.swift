import AVFoundation
import ImageIO
import UIKit
import WebKit

/// The picture, GIF, video or audio the service extension saved with the
/// notification, or a live web page over it (`showLive`). Same look as the
/// original: a black stage, the media fitted inside it, system play/pause
/// overlay supplied by the extension context.
final class MediaView: UIView, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
  private static let speakerSide: CGFloat = 36
  /// The longest side of a still. An animated GIF is bounded by `GifDecodePlan` (frames, side, bytes).
  private static let maxPixels = 1024
  private static let gifQueue = DispatchQueue(label: "push-kit.gif-decode", qos: .userInitiated)
  /// Bumped on every `reset`: a GIF decoded for a previous pane is dropped, never shown.
  private var gifGeneration = StaleGuard()

  private let imageView = UIImageView()
  private let notice = UILabel()
  private let spinner = UIActivityIndicatorView(style: .large)
  private var controls: VideoControls?
  private var player: AVPlayer?
  private var playerLayer: AVPlayerLayer?
  private var endObserver: NSObjectProtocol?
  private var webView: WKWebView?
  /// The live view as low-latency HLS (planning#1359), instead of the page; never both, and never beside a clip's player.
  private var hlsPlayer: LiveHlsPlayer?
  /// The live pane is the platform player (planning#1359): while it is, a silent pane mixes instead of releasing.
  private var playerLive = false
  /// The category was moved for the player; the release that ends it puts the default back, so a page that follows
  /// starts from the session it has always started from.
  private var playerCategoryHeld = false
  private var hlsLog: ((LiveHls.LogLine) -> Void)?
  private var hlsDevice: Int?
  /// Every line about the audio session, with its level; the owner tags the camera. Set once, for every kind.
  var onAudioLine: ((MediaAudioSession.LogLine) -> Void)?
  /// The HLS live view's speaker, where the page draws its own: bottom left, shown from the first picture.
  private var speaker: UIButton?
  private var liveOrigin: URL?
  private var liveLog: ((String) -> Void)?
  /// The timeline of the live open in progress (expand or tap, to first picture) and where its lines go (planning#1314).
  private var timeline: LiveTimeline?
  private var timingSink: ((LiveTimeline.Line) -> Void)?
  /// What the live page asked of the session: sound on (`audible`), the voice going out (`talking`).
  private var audible = false
  private var talking = false
  private var appliedPlan: MediaAudioSession.Plan = .none
  /// An activation was attempted and no release took since: a failed activation may have left the session on.
  private var sessionMaybeActive = false
  private(set) var kind: AttachmentPolicy.MediaKind?

  /// Called when a failed live load left nothing to show and the stage was emptied.
  var onStageCollapsed: (() -> Void)?

  /// Asked when the live page did not load: true when the owner put something in its place, so the pane is left to it.
  var onLiveFailed: (() -> Bool)?

  /// Called when the pane's content changed in a way that can change its height (the animated GIF arrived).
  var onContentChange: (() -> Void)?

  /// Called with `true` when playback starts and `false` when it ends or pauses.
  var onPlaybackChange: ((Bool) -> Void)?

  var isPlayable: Bool { kind == .video || kind == .audio }
  /// A clip and an audio file both draw their own controls (play / pause, progress); no system overlay.
  var usesSystemOverlay: Bool { false }

  override init(frame: CGRect) {
    super.init(frame: frame)
    backgroundColor = .black
    clipsToBounds = true
    imageView.contentMode = .scaleAspectFit
    imageView.frame = bounds
    imageView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    addSubview(imageView)
    spinner.color = .white
    spinner.hidesWhenStopped = true
    notice.font = .systemFont(ofSize: 12, weight: .medium)
    notice.textColor = .white
    notice.backgroundColor = UIColor.black.withAlphaComponent(0.6)
    notice.layer.cornerRadius = 4
    notice.clipsToBounds = true
  }

  required init?(coder: NSCoder) { fatalError("not used") }

  deinit { reset() }

  /// Height for the media at the given width: the picture's own ratio, never
  /// taller than the content a notification can reasonably show.
  func preferredHeight(forWidth width: CGFloat) -> CGFloat {
    let size = imageView.image?.size
    return CGFloat(
      ContentSizing.mediaHeight(
        kind: kind, width: Double(width), imageSize: size.map { (Double($0.width), Double($0.height)) }))
  }

  func show(fileURL: URL, kind: AttachmentPolicy.MediaKind) {
    reset()
    self.kind = kind
    switch kind {
    case .image:
      imageView.image = MediaView.downsampled(fileURL)
    case .gif:
      // The still first (one thumbnail), so the pane has a picture and a height at once; the frames are
      // decoded off the main thread and swapped in when ready.
      imageView.image = MediaView.downsampled(fileURL, maxPixels: GifDecodePlan.maxSide)
      let generation = gifGeneration.current
      MediaView.gifQueue.async { [weak self] in
        let animated = MediaView.animated(fileURL)
        DispatchQueue.main.async {
          guard let self = self, self.gifGeneration.isCurrent(generation), self.kind == .gif, let animated else { return }
          self.imageView.image = animated
          self.onContentChange?()
        }
      }
    case .video:
      attachPlayer(fileURL)
      let layer = AVPlayerLayer(player: player)
      layer.videoGravity = .resizeAspect
      layer.frame = bounds
      self.layer.addSublayer(layer)
      playerLayer = layer
      if let player {
        let bar = VideoControls(player: player)
        bar.onPlaybackChange = { [weak self] playing in self?.onPlaybackChange?(playing) }
        addSubview(bar)
        controls = bar
      }
    case .audio:
      attachPlayer(fileURL)
      imageView.image = UIImage(systemName: "waveform")?.withTintColor(.white, renderingMode: .alwaysOriginal)
      imageView.contentMode = .center
      if let player {
        let bar = VideoControls(player: player)
        bar.onPlaybackChange = { [weak self] playing in
          self?.setAudioSession(active: playing)
          self?.onPlaybackChange?(playing)
        }
        addSubview(bar)
        controls = bar
      }
    case .live:
      break  // a live view has no file; it goes through `showLive`
    }
  }

  /// The hub's watch-only live page, over the still image (when there is one)
  /// until the page has loaded. Non-persistent store: nothing the page keeps
  /// outlives the notification. A failed load leaves the still image visible.
  ///
  /// With `hls` the platform player opens that session in the same place instead (planning#1359), muted like the
  /// page; any failure, or `LiveHls.firstPictureTimeout` without a picture, ends it once. `onHlsFallBack` is told
  /// the reason and the intent that open carried, and answers what replaces the player: `.page` loads the page here,
  /// on the same timeline; anything else is the caller's to do (a fresh pass, or another open), and the still stays
  /// up meanwhile. Without `hls` nothing differs from the page alone.
  func showLive(
    url: URL, stillFileURL: URL?, timeline open: LiveTimeline, hls: LiveHls.Target? = nil,
    intent: LiveHls.Intent = .glance, onHlsFallBack: ((String, LiveHls.Intent) -> LiveHlsUse.Next)? = nil,
    hlsLog: ((LiveHls.LogLine) -> Void)? = nil, log: @escaping (String) -> Void,
    timing: @escaping (LiveTimeline.Line) -> Void
  ) {
    reset()
    kind = .live
    liveLog = log
    liveOrigin = url
    timingSink = timing
    timeline = open
    if hls != nil { open.transport = "hls" }
    mark("show-live", detail: hls == nil ? [:] : ["transport": "hls"])
    if let still = stillFileURL { imageView.image = MediaView.downsampled(still) }
    guard let hls else { return loadLivePage(url) }
    self.hlsLog = hlsLog
    hlsDevice = hls.deviceID
    // Before the player exists: it activates the session by playing, and the default category would stop the
    // user's music for a picture that is muted.
    playerLive = true
    applySession()
    let player = LiveHlsPlayer(
      target: hls, intent: intent, stage: self,
      mark: { [weak self] step, detail in self?.mark(step, detail: detail) },
      log: { line in hlsLog?(line) },
      onPicture: { [weak self] in self?.showSpeaker() },
      onFallBack: { [weak self] reason in
        // The player and its session are released already (`LiveHlsAttempt`); the audio session follows, then the page.
        guard let self, self.kind == .live else { return }
        self.hlsPlayer = nil
        self.removeSpeaker()
        self.playerLive = false
        self.setAudioSession(active: false)
        self.timeline?.transport = "webrtc"
        guard (onHlsFallBack?(reason, intent) ?? .page) == .page else { return }
        self.loadLivePage(url)
      })
    hlsPlayer = player
    player.start()
  }

  private func loadLivePage(_ url: URL) {
    let configuration = WKWebViewConfiguration()
    configuration.websiteDataStore = .nonPersistent()
    configuration.allowsInlineMediaPlayback = true
    configuration.mediaTypesRequiringUserActionForPlayback = []
    // The page is muted on purpose; its speaker button tells the extension, the only host a notification has.
    configuration.userContentController.add(WeakScriptHandler(self), name: LiveAudioMessage.handlerName)
    configuration.userContentController.add(WeakScriptHandler(self), name: LiveTalkMessage.handlerName)
    configuration.userContentController.add(WeakScriptHandler(self), name: LiveTimeline.handlerName)
    liveLog?("live audio and talk handlers registered before load")
    let web = WKWebView(frame: bounds, configuration: configuration)
    web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    web.navigationDelegate = self
    web.uiDelegate = self
    web.isOpaque = false
    web.backgroundColor = .clear
    web.scrollView.isScrollEnabled = false
    web.alpha = 0
    addSubview(web)
    webView = web
    web.load(URLRequest(url: url))
  }

  private func showSpeaker() {
    let button = UIButton(type: .system)
    button.tintColor = .white
    button.backgroundColor = UIColor.black.withAlphaComponent(0.55)
    button.layer.cornerRadius = MediaView.speakerSide / 2
    button.addTarget(self, action: #selector(toggleHlsSound), for: .touchUpInside)
    addSubview(button)
    speaker = button
    refreshSpeaker()
    setNeedsLayout()
  }

  private func removeSpeaker() {
    speaker?.removeFromSuperview()
    speaker = nil
  }

  private func refreshSpeaker() {
    let muted = hlsPlayer?.isMuted ?? true
    speaker?.setImage(UIImage(systemName: muted ? "speaker.slash.fill" : "speaker.wave.2.fill"), for: .normal)
    // The action the button performs, as the app's own controls name it.
    speaker?.accessibilityLabel = MediaText.text(muted ? .soundOn : .soundOff)
  }

  /// The same order as the page's speaker: the session is taken before the sound starts, and no route means no
  /// unmute. A mute goes back to the mixing category after the player went silent: the session is never
  /// deactivated under a running player, which would stop its picture. Should the system pause the player over
  /// either change, the player's own state observer starts it again (`LiveHlsAttempt`).
  @objc private func toggleHlsSound() {
    guard kind == .live, let player = hlsPlayer, let device = hlsDevice else { return }
    if player.isMuted {
      if setAudioSession(active: true) {
        player.setMuted(false)
      } else {
        // Back to the session the muted player runs on.
        applySession()
        hlsLog?(LiveHls.soundRefusedLine(deviceId: device))
      }
    } else {
      player.setMuted(true)
      setAudioSession(active: false)
    }
    hlsLog?(LiveHls.soundLine(muted: player.isMuted, deviceId: device))
    refreshSpeaker()
  }

  /// A black stage with a spinner, over `posterFileURL` when there is one: the file is on its way.
  func showLoading(posterFileURL: URL?) {
    reset()
    kind = .image
    if let poster = posterFileURL { imageView.image = MediaView.downsampled(poster) }
    spinner.frame = bounds
    spinner.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    addSubview(spinner)
    spinner.startAnimating()
  }

  /// A picture already decoded, or without one a plain pane that says a picture goes here.
  func show(picture: UIImage?) {
    reset()
    kind = .image
    if let picture {
      imageView.image = picture
    } else {
      imageView.image = CatalogIconImage.image(for: "image", side: 40)?.withTintColor(.lightGray, renderingMode: .alwaysOriginal)
      imageView.contentMode = .center
    }
  }

  /// A short text over the still image (a live grant that could not be opened). `ended`: nothing is on its way any more.
  func showNotice(_ text: String, ended: Bool = false) {
    if ended { spinner.stopAnimating() }
    notice.text = "  " + text + "  "
    notice.sizeToFit()
    addSubview(notice)
    setNeedsLayout()
  }

  /// Releases the player and the web view; called when the extension goes away.
  func tearDown() { reset() }

  /// One step of the open, from the extension's side. Every line is written; the summary and failures flush.
  private func mark(_ step: String, at date: Date = Date(), deviceId: Int? = nil, detail: [String: String] = [:]) {
    guard let timeline, let sink = timingSink else { return }
    for line in timeline.mark(step, at: date, deviceId: deviceId, detail: detail) { sink(line) }
  }

  func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
    mark("nav-start")
  }

  func webView(_ webView: WKWebView, didReceiveServerRedirectForProvisionalNavigation navigation: WKNavigation!) {
    mark("nav-redirect")
  }

  func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
    mark("nav-commit")
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    mark("failure", detail: ["step": "web-process", "reason": "terminated"])
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    mark("nav-finish")
    UIView.animate(withDuration: 0.2) { webView.alpha = 1 }
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    liveFailed(error)
  }

  func webView(
    _ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error
  ) {
    liveFailed(error)
  }

  func webView(
    _ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    guard let target = navigationAction.request.url, let origin = liveOrigin else { return decisionHandler(.cancel) }
    if target.absoluteString == "about:blank" || AttachmentPolicy.isSameOrigin(target, as: origin) {
      return decisionHandler(.allow)
    }
    liveLog?("live navigation refused: " + (target.host ?? "no host"))
    mark("failure", detail: ["step": "nav", "reason": "refused"])
    decisionHandler(.cancel)
  }

  /// Watch-only, except the microphone for the origin the extension loaded (talk-back, planning#1298): never a camera,
  /// never another origin. The session takes its recording route first, so the capture that follows has one.
  func webView(
    _ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
    initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
    decisionHandler: @escaping (WKPermissionDecision) -> Void
  ) {
    let captured: MediaCapturePolicy.Kind
    switch type {
    case .microphone: captured = .microphone
    case .camera: captured = .camera
    default: captured = .cameraAndMicrophone
    }
    var fromLive = false
    if let live = liveOrigin, frame.isMainFrame, let url = URL(string: "\(origin.protocol)://\(origin.host)\(origin.port > 0 ? ":\(origin.port)" : "")") {
      fromLive = AttachmentPolicy.isSameOrigin(url, as: live)
    }
    guard MediaCapturePolicy.decide(kind: captured, fromLiveOrigin: fromLive) == .grant else {
      liveLog?("live page capture request denied")
      return decisionHandler(.deny)
    }
    guard kind == .live, !talking else { return decisionHandler(talking ? .grant : .deny) }
    setTalking(true)
    liveLog?("live page microphone granted: \(talking ? "session ready" : "no recording route")")
    decisionHandler(talking ? .grant : .deny)
  }

  /// No pop-ups: a new window would leave the live origin.
  func webView(
    _ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
    for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures
  ) -> WKWebView? {
    liveLog?("live page new window refused")
    return nil
  }

  private func liveFailed(_ error: Error) {
    let code = (error as NSError).code
    mark("failure", detail: ["step": "nav", "reason": "code \(code)"])
    if onLiveFailed?() == true { return }
    guard imageView.image != nil else {
      liveLog?("live page failed to load and there is no still image, stage collapsed: \(code)")
      tearDown()
      onStageCollapsed?()
      return
    }
    liveLog?("live page failed to load, keeping the still image: \(code)")
    webView?.alpha = 0
  }

  func play() {
    setAudioSession(active: true)
    player?.play()
    onPlaybackChange?(true)
  }

  func pause() {
    player?.pause()
    setAudioSession(active: false)
    onPlaybackChange?(false)
  }

  /// Sound is only ever asked for by a tap (`MediaAudioSession` decides which kinds speak). `.playback` plays with the
  /// ring switch on and, unlike the default `.soloAmbient`, is routed for the web view's WebRTC audio; `.default` mode
  /// because nothing is captured then, so a voice-chat mode would only add echo processing. While the page TALKS the
  /// plan is `.playAndRecord` (voice-chat mode: echo cancellation, speaker by default). `.duckOthers` lowers the
  /// user's music instead of stopping it, and deactivating notifies the others so it returns.
  @discardableResult
  private func setAudioSession(active: Bool) -> Bool {
    audible = active
    let applied = applySession()
    if !applied { audible = false }
    return applied
  }

  @discardableResult
  private func applySession() -> Bool {
    let plan = MediaAudioSession.plan(kind: kind, audible: audible, talking: talking, player: playerLive)
    guard MediaAudioSession.needsApply(plan: plan, applied: appliedPlan, maybeActive: sessionMaybeActive) else {
      return true
    }
    let session = AVAudioSession.sharedInstance()
    do {
      switch plan {
      case .playback:
        sessionMaybeActive = true
        try session.setCategory(.playback, mode: .default, options: [.duckOthers])
        try session.setActive(true)
      case .playAndRecord:
        sessionMaybeActive = true
        try session.setCategory(
          .playAndRecord, mode: .voiceChat, options: [.defaultToSpeaker, .allowBluetooth, .duckOthers])
        try session.setActive(true)
      case .mixing:
        // The category alone, never a deactivation: the player is running, and it would be stopped by one.
        playerCategoryHeld = true
        try session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
        // The player activates the session by playing: the release that ends the pane must still deactivate it.
        sessionMaybeActive = true
      case .release, .none:
        // The category goes back whether or not the deactivation took: what follows a player (the live page)
        // starts from the default session either way.
        defer {
          if playerCategoryHeld {
            playerCategoryHeld = false
            try? session.setCategory(.soloAmbient, mode: .default, options: [])
          }
        }
        try session.setActive(false, options: .notifyOthersOnDeactivation)
        sessionMaybeActive = false
      }
      appliedPlan = plan
      onAudioLine?(MediaAudioSession.appliedLine(plan: plan))
      return true
    } catch {
      appliedPlan = .none
      onAudioLine?(MediaAudioSession.failedLine(plan: plan, code: (error as NSError).code))
      return false
    }
  }

  /// The page started or stopped sending the user's voice. Starting is also done before the capture is granted, so the
  /// microphone has its route when the page asks for it.
  private func setTalking(_ value: Bool) {
    talking = value
    if !applySession() { talking = false }
  }

  /// The live page's speaker button. The session is taken BEFORE the page is told to unmute, so its first audio frame
  /// already has a route; a mute releases the session after the page went silent.
  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    if message.name == LiveTimeline.handlerName {
      guard kind == .live, message.frameInfo.isMainFrame, let step = LiveTimeline.parse(message.body) else { return }
      mark(step.step, at: step.at, deviceId: step.deviceId, detail: step.detail)
      return
    }
    guard kind == .live, message.name == LiveAudioMessage.handlerName || message.name == LiveTalkMessage.handlerName else {
      liveLog?("live audio message ignored: not a live view or a foreign handler")
      return
    }
    guard message.frameInfo.isMainFrame else {
      liveLog?("live audio message ignored: not from the main frame")
      return
    }
    if message.name == LiveTalkMessage.handlerName {
      guard let talk = LiveTalkMessage.parse(message.body) else {
        liveLog?("live talk message refused, shape: \(LiveAudioMessage.describe(message.body))")
        return
      }
      liveLog?("live talk message received: device \(talk.deviceId) \(talk.talking ? "talking" : "stopped")")
      setTalking(talk.talking)
      return
    }
    guard let request = LiveAudioMessage.parse(message.body) else {
      liveLog?("live audio message refused, shape: \(LiveAudioMessage.describe(message.body))")
      return
    }
    liveLog?("live audio message received: device \(request.deviceId) \(request.muted ? "muted" : "unmuted")")
    // No route, no unmute: the page stays muted rather than playing into a session that was refused.
    if !request.muted, !setAudioSession(active: true) { return }
    let script = LiveAudioMessage.setAudioOnScript(deviceId: request.deviceId, muted: request.muted)
    webView?.evaluateJavaScript(script) { [weak self] result, error in
      if let error = error {
        self?.liveLog?("live audio script failed: \((error as NSError).code)")
      } else {
        self?.liveLog?("live audio script evaluated, page API \(result == nil ? "absent or returned nothing" : "answered")")
      }
    }
    if request.muted { setAudioSession(active: false) }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    playerLayer?.frame = bounds
    hlsPlayer?.layout(bounds)
    let side = MediaView.speakerSide
    speaker?.frame = CGRect(x: 8, y: bounds.height - side - 8, width: side, height: side)
    controls?.frame = CGRect(x: 0, y: bounds.height - 44, width: bounds.width, height: 44)
    if notice.superview != nil {
      let size = notice.sizeThatFits(CGSize(width: bounds.width - 16, height: 24))
      notice.frame = CGRect(x: 8, y: bounds.height - size.height - 8, width: min(size.width, bounds.width - 16), height: size.height)
    }
  }

  private func attachPlayer(_ url: URL) {
    let item = AVPlayerItem(url: url)
    let player = AVPlayer(playerItem: item)
    self.player = player
    endObserver = NotificationCenter.default.addObserver(
      forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main
    ) { [weak self] _ in
      self?.player?.seek(to: .zero)
      self?.setAudioSession(active: false)
      self?.onPlaybackChange?(false)
    }
  }

  private func reset() {
    gifGeneration.advance()
    notice.removeFromSuperview()
    spinner.stopAnimating()
    spinner.removeFromSuperview()
    controls?.detach()
    controls?.removeFromSuperview()
    controls = nil
    // Before the timeline is let go: closing writes no line, and the session is closed whatever the open reached.
    hlsPlayer?.stop()
    hlsPlayer = nil
    playerLive = false
    hlsLog = nil
    hlsDevice = nil
    removeSpeaker()
    if let open = timeline, let sink = timingSink, let line = open.abandon(at: Date()) { sink(line) }
    timeline = nil
    timingSink = nil
    webView?.stopLoading()
    webView?.configuration.userContentController.removeScriptMessageHandler(forName: LiveTimeline.handlerName)
    webView?.configuration.userContentController.removeScriptMessageHandler(forName: LiveAudioMessage.handlerName)
    webView?.configuration.userContentController.removeScriptMessageHandler(forName: LiveTalkMessage.handlerName)
    webView?.navigationDelegate = nil
    webView?.uiDelegate = nil
    webView?.removeFromSuperview()
    webView = nil
    liveOrigin = nil
    liveLog = nil
    player?.pause()
    talking = false
    setAudioSession(active: false)
    player = nil
    playerLayer?.removeFromSuperlayer()
    playerLayer = nil
    if let observer = endObserver { NotificationCenter.default.removeObserver(observer) }
    endObserver = nil
    imageView.image = nil
    imageView.contentMode = .scaleAspectFit
    kind = nil
  }

  // MARK: decoding — thumbnails, never the full bitmap (the extension has little memory)

  static func downsampled(_ url: URL, maxPixels: Int = MediaView.maxPixels) -> UIImage? {
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
    return thumbnail(source, index: 0, maxPixels: maxPixels).map { UIImage(cgImage: $0) }
  }

  /// Decodes a bounded set of frames (`GifDecodePlan`); the duration is the whole clip's, so the speed is kept.
  private static func animated(_ url: URL) -> UIImage? {
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
    let total = CGImageSourceGetCount(source)
    guard total > 1 else { return downsampled(url, maxPixels: GifDecodePlan.maxSide) }
    let first = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
    let plan = GifDecodePlan(
      sourceFrameCount: total, width: (first?[kCGImagePropertyPixelWidth] as? Int) ?? GifDecodePlan.maxSide,
      height: (first?[kCGImagePropertyPixelHeight] as? Int) ?? GifDecodePlan.maxSide)
    var duration: TimeInterval = 0
    for index in 0..<total {
      let properties = CGImageSourceCopyPropertiesAtIndex(source, index, nil) as? [CFString: Any]
      let gif = properties?[kCGImagePropertyGIFDictionary] as? [CFString: Any]
      let delay = (gif?[kCGImagePropertyGIFUnclampedDelayTime] as? Double) ?? (gif?[kCGImagePropertyGIFDelayTime] as? Double)
      duration += max(delay ?? 0.1, 0.02)
    }
    var frames: [UIImage] = []
    for index in plan.frameIndices {
      guard let frame = thumbnail(source, index: index, maxPixels: plan.maxPixelSize) else { continue }
      frames.append(UIImage(cgImage: frame))
    }
    guard frames.count > 1 else { return frames.first }
    return UIImage.animatedImage(with: frames, duration: duration)
  }

  private static func thumbnail(_ source: CGImageSource, index: Int, maxPixels: Int = MediaView.maxPixels) -> CGImage? {
    CGImageSourceCreateThumbnailAtIndex(
      source, index,
      [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: maxPixels,
      ] as CFDictionary)
  }
}

/// `WKUserContentController` retains its handler: a weak hop keeps the view releasable.
private final class WeakScriptHandler: NSObject, WKScriptMessageHandler {
  private weak var target: WKScriptMessageHandler?
  init(_ target: WKScriptMessageHandler) { self.target = target }
  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    target?.userContentController(controller, didReceive: message)
  }
}
