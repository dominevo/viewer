import Foundation

#if canImport(LiveCallCore)
  import LiveCallCore
#elseif canImport(DominevoLiveCall)
  import DominevoLiveCall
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
  /// From `start` to the layer saying it has a picture to show; `nil` where the system does not say (before iOS 17.4).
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
  public var isLayerLost = false
  public var aspect = ""
  public var memoryBeforeMb = 0.0
  public var memoryPeakMb = 0.0

  public var line: String {
    let first = firstPictureMs.map(String.init) ?? "none"
    let ready = layerReadyMs.map(String.init) ?? "not-said"
    return "live-picture trial codec=\(codec) aspect=\(aspect) firstPictureMs=\(first) layerReadyMs=\(ready) sent=\(sentPictures) "
      + "enqueued=\(enqueued) presentedPictures=\(presentedPictures) presentedEvents=\(presentedEvents) longestGapMs=\(longestGapMs) "
      + "acks=\(acks) keyframeAsks=\(keyframeAsks) clockMoves=\(clockMoves) layerLost=\(isLayerLost) "
      + String(format: "memoryBeforeMb=%.1f memoryPeakMb=%.1f", memoryBeforeMb, memoryPeakMb)
  }
}

public enum TrialMemory {
  /// What the system counts against the process, the number an extension's limit is about.
  public static var footprintMb: Double {
    var info = task_vm_info_data_t()
    var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
    let status = withUnsafeMutablePointer(to: &info) {
      $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) }
    }
    return status == KERN_SUCCESS ? Double(info.phys_footprint) / 1_048_576 : 0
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
  private var lastPresentedAt: DispatchTime?
  private var lastStreamMs: Int?
  private var readiness: NSKeyValueObservation?

  public init() {}

  public func run(codec: PictureCodec, seconds: Double, way: TrialHub.Way = TrialHub.Way(), done: @escaping (TrialResult?) -> Void) {
    queue.async {
      guard let footage = TrialFootage.make(codec: codec) else { return done(nil) }
      self.result.codec = footage.config.codecString
      self.result.memoryBeforeMb = TrialMemory.footprintMb
      let hub = TrialHub(queue: self.queue, footage: footage, way: way)
      self.hub = hub
      let picture = LivePicture(queue: self.queue, surface: self.surface, makeCarrier: { _, _, _ in hub }) { [weak self] news in self?.heard(news) }
      self.picture = picture
      if #available(iOS 17.4, macOS 14.4, *) {
        self.readiness = self.surface.layer.observe(\.isReadyForDisplay, options: [.new]) { [weak self] _, change in
          guard change.newValue == true else { return }
          let at = DispatchTime.now()
          self?.queue.async { if self?.result.layerReadyMs == nil { self?.result.layerReadyMs = self?.since(at) } }
        }
      }
      self.startedAt = .now()
      // The address is never dialled: the carrier is the hub above.
      let access = PictureAccess(address: URL(string: "https://trial.invalid")!) { $0(Secret("trial")) }
      picture.start(access: access, ask: PictureAsk(camera: 1, quality: .high, wantsSound: false, rule: CodecRule(decodesH265: true)))
      self.sample(until: .now() + seconds, done: done)
    }
  }

  private func sample(until end: DispatchTime, done: @escaping (TrialResult?) -> Void) {
    result.memoryPeakMb = max(result.memoryPeakMb, TrialMemory.footprintMb)
    guard DispatchTime.now() < end else {
      result.sentPictures = hub?.sentPictures ?? 0
      result.acks = hub?.acks ?? 0
      result.keyframeAsks = hub?.keyframeAsks ?? 0
      result.enqueued = surface.enqueued
      result.clockMoves = picture?.clockMoves ?? 0
      result.isLayerLost = surface.isLost
      picture?.stop()
      return done(result)
    }
    queue.asyncAfter(deadline: .now() + .milliseconds(50)) { [weak self] in self?.sample(until: end, done: done) }
  }

  private func heard(_ news: LivePictureNews) {
    guard case .picture(let event) = news else { return }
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
    default: break
    }
  }

  private func since(_ at: DispatchTime) -> Int { Int((at.uptimeNanoseconds - startedAt.uptimeNanoseconds) / 1_000_000) }
}
