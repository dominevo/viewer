import Foundation

#if canImport(LiveCallCore)
  import LiveCallCore
#elseif canImport(DominevoLiveCall)
  import DominevoLiveCall
#endif
#if canImport(LiveCallCarriers)
  import LiveCallCarriers
#endif
#if canImport(LivePictureCore)
  import LivePictureCore
#endif
#if canImport(LivePictureRender)
  import LivePictureRender
#endif

/// What one trial measured. Times in ms.
public struct TrialResult: Sendable {
  public var codec = ""
  /// From `start` to the first picture due on the screen, as the line counts it.
  public var firstPictureMs: Int?
  /// From `start` to the layer saying it has a picture to show, asked every 10 ms; `nil` where the system does not say
  /// (before iOS 17.4) or the layer is on no screen.
  public var layerReadyMs: Int?
  public var presentedEvents = 0
  /// Different pictures told as presented, and the longest time between two of them.
  public var presentedPictures = 0
  public var longestGapMs = 0
  public var sentPictures = 0
  public var enqueued = 0
  public var acks = 0
  public var keyframeAsks = 0
  public var clockMoves = 0
  /// The speed the timeline was told last, and how fast it really ran over the whole view, against this device's clock.
  public var clockRate = 1.0
  public var timelineSpeed = 1.0
  public var isLayerLost = false
  public var sentSounds = 0
  public var enqueuedSounds = 0
  public var aspect = ""
  /// Every event of the view by its kind, in order; the `presented` ones only once in a row.
  public var states: [String] = [] { didSet { if states.count > 1, states.last == "presented", states[states.count - 2] == "presented" { states.removeLast() } } }
  public var memoryBeforeMb = 0.0
  public var memoryPeakMb = 0.0

  public var line: String {
    let first = firstPictureMs.map(String.init) ?? "none"
    let ready = layerReadyMs.map(String.init) ?? "not-said"
    return "live-picture trial codec=\(codec) aspect=\(aspect) firstPictureMs=\(first) layerReadyMs=\(ready) sent=\(sentPictures) "
      + "enqueued=\(enqueued) presentedPictures=\(presentedPictures) presentedEvents=\(presentedEvents) longestGapMs=\(longestGapMs) "
      + "acks=\(acks) keyframeAsks=\(keyframeAsks) clockMoves=\(clockMoves) clockRate=\(String(format: "%.4f", clockRate)) timelineSpeed=\(String(format: "%.4f", timelineSpeed)) layerLost=\(isLayerLost) sentSounds=\(sentSounds) enqueuedSounds=\(enqueuedSounds) "
      + String(format: "memoryBeforeMb=%.1f memoryPeakMb=%.1f", memoryBeforeMb, memoryPeakMb)
  }
}

/// One view of the generated camera for `seconds`, through the real owner, line and surface.
public final class TrialRun {
  public let surface = PictureSurface()
  private let queue = DispatchQueue(label: "live-picture.trial")
  private var picture: LivePicture?
  private var hub: TrialHub?
  private var result = TrialResult()
  private var startedAt = DispatchTime.now()
  private var timelineStartedMs = 0
  private var lastPresentedAt: DispatchTime?
  private var lastStreamMs: Int?

  public init() {}

  /// How long the pictures of the view wait now.
  public var waitedMs: Int { queue.sync { picture?.waitedMs ?? 0 } }

  public func run(
    codec: PictureCodec, seconds: Double, way: TrialHub.Way = TrialHub.Way(), overChannel: Bool = false, soundAfter: Double? = nil, muteAt: Double? = nil, unmuteAt: Double? = nil, toneLevel: Float = 0.3, done: @escaping (TrialResult?) -> Void
  ) {
    queue.async {
      guard let footage = TrialFootage.make(codec: codec) else { return done(nil) }
      self.result.codec = footage.config.codecString
      self.result.memoryBeforeMb = PictureMemory.footprintMb
      let hub = TrialHub(queue: self.queue, footage: footage, sound: soundAfter == nil ? nil : TrialSound.make(level: toneLevel), way: way)
      self.hub = hub
      let carriers = PictureCarriers(socket: { _, _, _ in hub }, channel: { ask, queue in ChannelCarrier(peer: TrialPeer(hub: hub), queue: queue, ask: ask) })
      let picture = LivePicture(queue: self.queue, surface: self.surface, carriers: carriers) { [weak self] news in self?.heard(news) }
      self.picture = picture
      self.startedAt = .now()
      self.timelineStartedMs = self.surface.nowMs
      // The address is never dialled: the carrier is the hub above, behind a socket or behind a data channel.
      let address = URL(string: overChannel ? "http://trial.invalid" : "https://trial.invalid")!
      let access = PictureAccess(address: address, ticket: { $0(Secret("trial")) }, channel: { _, answered in answered(TrialPeer.description) })
      picture.start(access: access, ask: PictureAsk(camera: 1, quality: .high, wantsSound: soundAfter == 0, rule: CodecRule(decodesH265: true), intent: .play))
      if let soundAfter, soundAfter > 0 { self.queue.asyncAfter(deadline: .now() + soundAfter) { [weak self] in self?.picture?.setSound(true) } }
      if let muteAt { self.queue.asyncAfter(deadline: .now() + muteAt) { [weak self] in self?.picture?.setSound(false) } }
      if let unmuteAt { self.queue.asyncAfter(deadline: .now() + unmuteAt) { [weak self] in self?.picture?.setSound(true) } }
      self.sample(until: .now() + seconds, done: done)
    }
  }

  private func sample(until end: DispatchTime, done: @escaping (TrialResult?) -> Void) {
    result.memoryPeakMb = max(result.memoryPeakMb, PictureMemory.footprintMb)
    if #available(iOS 17.4, macOS 14.4, *), result.layerReadyMs == nil, surface.layer.isReadyForDisplay { result.layerReadyMs = since(.now()) }
    guard DispatchTime.now() < end else {
      result.sentPictures = hub?.sentPictures ?? 0
      result.acks = hub?.acks ?? 0
      result.keyframeAsks = hub?.keyframeAsks ?? 0
      result.enqueued = surface.enqueued
      result.sentSounds = hub?.sentSounds ?? 0
      result.enqueuedSounds = surface.enqueuedSounds
      result.clockMoves = picture?.clockMoves ?? 0
      result.clockRate = surface.rate
      result.timelineSpeed = Double(surface.nowMs - timelineStartedMs) / Double(max(1, since(.now())))
      result.isLayerLost = surface.isLost
      picture?.stop()
      return done(result)
    }
    queue.asyncAfter(deadline: .now() + .milliseconds(10)) { [weak self] in self?.sample(until: end, done: done) }
  }

  private func heard(_ news: LivePictureNews) {
    guard case .picture(let event) = news else { return }
    result.states.append(Self.word(event))
    switch event {
    case .state(.playing): if result.firstPictureMs == nil { result.firstPictureMs = since(.now()) }
    case .aspect(let width, let height): result.aspect = "\(width)x\(height)"
    case .presented(let presented):
      result.presentedEvents += 1
      guard presented.streamMs != lastStreamMs else { return }
      lastStreamMs = presented.streamMs
      result.presentedPictures += 1
      let now = DispatchTime.now()
      if let lastPresentedAt { result.longestGapMs = max(result.longestGapMs, Int((now.uptimeNanoseconds - lastPresentedAt.uptimeNanoseconds) / 1_000_000)) }
      lastPresentedAt = now
    case .heard(let report): print("sound \(report)")
    default: break
    }
  }

  /// The kind of an event and, of a state, which: what a view over another carrier must tell in the same order.
  private static func word(_ event: PictureEvent) -> String {
    switch event {
    case .state(let state): return "state \(state)"
    case .aspect: return "aspect"
    case .quality: return "quality"
    case .sound: return "sound"
    case .heard(let report): return "heard \(report)"
    case .presented: return "presented"
    case .dropped: return "dropped"
    }
  }

  private func since(_ at: DispatchTime) -> Int { Int((at.uptimeNanoseconds - startedAt.uptimeNanoseconds) / 1_000_000) }
}
