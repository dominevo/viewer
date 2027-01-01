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
  let onPicturePresented = EventDispatcher()
  let onPictureInPicture = EventDispatcher()
  let onTicketNeeded = EventDispatcher()

  private static let ticketMaxMs = 5000
  private let queue = DispatchQueue(label: "dominevo.live-picture")
  private let surface = PictureSurface()
  /// What makes the carrier of each dial. The app leaves it as it is; a trial build puts a generated camera here.
  static var carriers: PictureCarrierMaker = PictureCarriers.system
  private lazy var picture = LivePicture(queue: queue, surface: surface, makeCarrier: { LivePictureView.carriers($0, $1, $2) }) { [weak self] news in
    self?.heard(news)
  }
  private lazy var pip = PicturePip(layer: surface.layer) { [weak self] news in self?.heard(news) }
  private var source: LivePictureSource?
  private var isMuted = true
  private var quality = PictureQuality.auto
  private var asks: [Int: (Secret?) -> Void] = [:]
  private var lastAsk = 0

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isUserInteractionEnabled = false
    layer.addSublayer(surface.layer)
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
    guard let next, let address = URL(string: next.address), CarrierRoute.of(address) == .socket else {
      queue.async { self.picture.stop() }
      if next != nil { onPictureState(["state": "ended", "reason": "no-way"]) }
      return
    }
    let access = PictureAccess(address: address) { [weak self] answered in self?.askTicket(answered) }
    let ask = PictureAsk(
      camera: next.camera, quality: quality, wantsSound: !isMuted, rule: CodecRule(decodesH265: VTIsHardwareDecodeSupported(kCMVideoCodecType_HEVC)))
    queue.async { self.picture.start(access: access, ask: ask) }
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

  func handTicket(_ id: Int, _ ticket: String?) {
    guard let answered = asks.removeValue(forKey: id) else { return }
    answered(ticket.map(Secret.init))
  }

  func startPictureInPicture() { pip.start() }

  func stopPictureInPicture() { pip.stop() }

  func pictureInPictureRestored(_ isShown: Bool) { pip.restored(isShown) }

  func stop() { queue.async { self.picture.stop() } }

  /// Called on any thread. A ticket that does not come in time is none.
  private func askTicket(_ answered: @escaping (Secret?) -> Void) {
    DispatchQueue.main.async {
      self.lastAsk += 1
      let id = self.lastAsk
      self.asks[id] = answered
      self.onTicketNeeded(["id": id])
      DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(Self.ticketMaxMs)) { [weak self] in self?.handTicket(id, nil) }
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
    DispatchQueue.main.async {
      switch news {
      case .reconnecting: self.onPictureState(["state": "reconnecting"])
      case .picture(.state(let state)): self.onPictureState(Self.words(state))
      case .picture(.aspect(let width, let height)): self.onPictureAspect(["width": width, "height": height])
      case .picture(.quality(let served)):
        self.onPictureQuality([
          "served": served.served as Any, "codecPath": served.codecPath, "reduced": served.reduced as Any, "profiles": served.profiles,
          "autoStep": served.autoStep as Any,
        ])
      case .picture(.sound(let isOn, let reason)): self.onPictureSound(["on": isOn, "reason": reason as Any])
      case .picture(.presented(let presented)):
        self.onPicturePresented(["momentMs": presented.momentMs as Any, "streamMs": presented.streamMs, "sentAtMs": wallMs])
      case .picture(.dropped): break
      }
    }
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
    case .ended(.hub(let word)): return ["state": "ended", "reason": word]
    }
  }
}

struct LivePictureSource: Record, Equatable {
  /// The https address of the hub the app is signed in to.
  @Field var address: String = ""
  /// The numeric device id.
  @Field var camera: Int = 0

  static func == (a: LivePictureSource, b: LivePictureSource) -> Bool { a.address == b.address && a.camera == b.camera }
}
