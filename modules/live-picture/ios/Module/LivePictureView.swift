import AVFoundation
import DominevoLiveCall
import ExpoModulesCore
import UIKit
import VideoToolbox

/// The native live picture of one camera. The view is the layer and nothing else: no control, no overlay and no touch
/// handling, which stay with the page drawn over it. Props and functions come on the main thread; everything of the
/// protocol runs on the view's own serial queue.
final class LivePictureView: ExpoView {
  let onPictureState = EventDispatcher()
  let onPictureAspect = EventDispatcher()
  let onPictureQuality = EventDispatcher()
  let onPictureSound = EventDispatcher()
  let onPictureHeard = EventDispatcher()
  let onPicturePresented = EventDispatcher()
  let onPictureInPicture = EventDispatcher()
  let onTicketNeeded = EventDispatcher()
  let onChannelOfferNeeded = EventDispatcher()

  private static let ticketMaxMs = 5000
  private let queue = DispatchQueue(label: "dominevo.live-picture")
  private let surface = PictureSurface()
  /// What makes the carrier of each dial: the call's socket for an https address, its data channel for an http one.
  /// The app leaves it as it is; a trial build puts a generated camera here before the first view is made.
  static var carriers = PictureCarriers.system(peer: { RtcChannelPeer() })
  private lazy var picture = LivePicture(queue: queue, surface: surface, carriers: Self.carriers) { [weak self] news in self?.heard(news) }
  private lazy var pip = PicturePip(layer: surface.layer) { [weak self] news in self?.heard(news) }
  private var source: LivePictureSource?
  /// The camera of what the view's queue says now.
  private var saidCamera = 0
  private var isMuted = true
  private var quality = PictureQuality.auto
  private var asks: [Int: (Secret?) -> Void] = [:]
  private var lastAsk = 0

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isUserInteractionEnabled = false
    layer.addSublayer(surface.layer)
    // Made with the view: the system needs a moment before its window is possible, and a person asks only once.
    _ = pip
  }

  deinit {
    let picture = self.picture
    queue.async { picture.stop() }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    // Without the implicit animation: the layer follows the box in the same frame, also under a rotation.
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    surface.layer.frame = bounds
    CATransaction.commit()
  }

  func setSource(_ next: LivePictureSource?) {
    guard next != source else { return }
    source = next
    guard let next, let address = URL(string: next.address), CarrierRoute.of(address) != nil, next.camera > 0 else {
      queue.async { self.picture.stop() }
      if let next { onPictureState(["state": "ended", "reason": "no-way", "camera": next.camera]) }
      return
    }
    let access = PictureAccess(
      address: address, ticket: { [weak self] answered in self?.ask(self?.onTicketNeeded, [:], maxMs: Self.ticketMaxMs, answered) },
      channel: { [weak self] offer, answered in
        self?.ask(self?.onChannelOfferNeeded, ["offer": offer.exposed], maxMs: LiveProtocol.channelOpenMaxMs, answered)
      })
    let ask = PictureAsk(
      camera: next.camera, quality: quality, wantsSound: !isMuted, rule: CodecRule(decodesH265: VTIsHardwareDecodeSupported(kCMVideoCodecType_HEVC)),
      intent: .named(next.intent))
    queue.async {
      self.saidCamera = next.camera
      self.picture.start(access: access, ask: ask)
    }
  }

  /// The camera of the source once more, after an end. Without a source there is nothing to ask again.
  func reopen(_ intent: String?) {
    guard source != nil else { return }
    queue.async { self.picture.reopen(intent: .named(intent)) }
  }

  func setMuted(_ muted: Bool) {
    isMuted = muted
    queue.async { self.picture.setSound(!muted) }
  }

  func setQuality(_ word: String) {
    guard let next = PictureQuality(rawValue: word) else { return }
    quality = next
    queue.async { self.picture.setQuality(next) }
  }

  /// The answer to `onTicketNeeded` or to `onChannelOfferNeeded`. One that comes twice, or late, is nobody's.
  func hand(_ id: Int, _ answer: String?) {
    guard let answered = asks.removeValue(forKey: id) else { return }
    answered(answer.map(Secret.init))
  }

  func setStartsPictureInPictureByItself(_ isOn: Bool) { pip.startsByItself = isOn }

  func startPictureInPicture() { pip.start() }

  func stopPictureInPicture() { pip.stop() }

  func pictureInPictureRestored(_ isShown: Bool) { pip.restored(isShown) }

  func stop() { queue.async { self.picture.stop() } }

  /// Called on any thread. An answer that does not come in time is none. Neither a ticket, an offer nor an answer is
  /// ever logged here.
  private func ask(_ event: EventDispatcher?, _ payload: [String: Any], maxMs: Int, _ answered: @escaping (Secret?) -> Void) {
    DispatchQueue.main.async {
      self.lastAsk += 1
      let id = self.lastAsk
      self.asks[id] = answered
      event?(payload.merging(["id": id]) { old, _ in old })
      DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(maxMs)) { [weak self] in self?.hand(id, nil) }
    }
  }

  private func heard(_ news: PipNews) {
    switch news {
    case .started: onPictureInPicture(["state": "started"])
    case .stopped: onPictureInPicture(["state": "stopped"])
    case .failed: onPictureInPicture(["state": "failed"])
    case .restore: onPictureInPicture(["state": "restore", "camera": source?.camera as Any])
    }
  }

  /// On the view's queue.
  private func heard(_ news: LivePictureNews) {
    let wallMs = Int(Date().timeIntervalSince1970 * 1000)
    // Taken here, not on the main thread: by then the view may show another camera.
    let camera = saidCamera
    DispatchQueue.main.async {
      let event: EventDispatcher
      var payload: [String: Any]
      switch news {
      case .reconnecting: (event, payload) = (self.onPictureState, ["state": "reconnecting"])
      case .picture(.state(let state)): (event, payload) = (self.onPictureState, Self.words(state))
      case .picture(.aspect(let width, let height)): (event, payload) = (self.onPictureAspect, ["width": width, "height": height])
      case .picture(.quality(let served)):
        (event, payload) = (
          self.onPictureQuality,
          [
            "served": served.served as Any, "codecPath": served.codecPath, "reduced": served.reduced as Any, "profiles": served.profiles,
            "autoStep": served.autoStep as Any,
          ])
      case .picture(.sound(let isOn, let reason)): (event, payload) = (self.onPictureSound, ["on": isOn, "reason": reason as Any])
      case .picture(.heard(let report)): (event, payload) = (self.onPictureHeard, Self.words(report))
      case .picture(.presented(let presented)):
        (event, payload) = (
          self.onPicturePresented, ["momentMs": presented.momentMs as Any, "streamMs": presented.streamMs, "sentAtMs": wallMs])
      case .picture(.dropped): return
      }
      payload["camera"] = camera
      event(payload)
    }
  }

  private static func words(_ report: SoundReport) -> [String: Any] {
    var said: [String: Any] = ["afterMs": report.afterMs, "frames": report.frames, "late": report.late, "lateByMs": report.lateByMs, "refused": report.refused]
    switch report.word {
    case .heard: said["word"] = "heard"
    case .noFrames: said["word"] = "no-frames"
    case .late: said["word"] = "late"
    case .timelineStopped: said["word"] = "timeline-stopped"
    case .rendererFailed(let code):
      said["word"] = "renderer-failed"
      said["code"] = code
    }
    return said
  }

  private static func words(_ state: PictureState) -> [String: Any] {
    switch state {
    case .connecting: return ["state": "connecting"]
    case .waking: return ["state": "waking"]
    case .loading: return ["state": "loading"]
    case .converting: return ["state": "converting"]
    case .playing: return ["state": "playing"]
    case .stalled: return ["state": "stalled"]
    case .ended(.stopped): return ["state": "ended", "reason": "stopped"]
    case .ended(.connectionLost): return ["state": "ended", "reason": "connection-lost"]
    case .ended(.late): return ["state": "ended", "reason": "late"]
    case .ended(.noWay): return ["state": "ended", "reason": "no-way"]
    case .ended(.hub(let word)): return ["state": "ended", "reason": word]
    }
  }
}

struct LivePictureSource: Record, Equatable {
  /// The address of the hub the app is signed in to: https (a socket) or http (a data channel).
  @Field var address: String = ""
  /// The numeric device id.
  @Field var camera: Int = 0
  /// `play`: a person asked, and a sleeping camera may be woken. Anything else, and nothing: `glance`. Read when the
  /// source starts; it is no part of what makes two sources the same one.
  @Field var intent: String? = nil

  static func == (a: LivePictureSource, b: LivePictureSource) -> Bool { a.address == b.address && a.camera == b.camera }
}
