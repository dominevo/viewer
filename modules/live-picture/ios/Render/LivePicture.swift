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

/// How one view reaches its hub. The ticket is good for one dial, so it is asked again for each.
public struct PictureAccess {
  public typealias Ticket = (_ answered: @escaping (Secret?) -> Void) -> Void

  public let address: URL
  /// Answers on any thread.
  public let ticket: Ticket

  public init(address: URL, ticket: @escaping Ticket) {
    self.address = address
    self.ticket = ticket
  }
}

/// Makes the carrier of a dial. `nil`: no carrier for that address here.
public typealias PictureCarrierMaker = (_ address: URL, _ ticket: Secret, _ queue: DispatchQueue) -> Carrier?

public enum PictureCarriers {
  /// The socket of the call, with its check of the hub's certificate. An http address has no carrier here yet.
  public static let system: PictureCarrierMaker = { address, ticket, queue in
    CarrierRoute.of(address) == .socket ? SocketCarrier(address: address, ticket: ticket, queue: queue) : nil
  }
}

/// What the outside hears of a view, beside the line's own events.
public enum LivePictureNews: Equatable, Sendable {
  case picture(PictureEvent)
  /// The carrier was lost and another dial follows.
  case reconnecting
}

/// The one owner of a live view: dials, feeds the surface, dials again after a lost carrier, and ends. Made and called
/// on its queue, a serial one that is not the main queue; `news` comes on it too.
public final class LivePicture {
  private let queue: DispatchQueue
  private let surface: PictureSurface
  private let makeCarrier: PictureCarrierMaker
  private let news: (LivePictureNews) -> Void
  private var access: PictureAccess?
  private var ask: PictureAsk?
  private var line: PictureLine?
  private var carrier: Carrier?
  /// Which dial the callbacks of a carrier and a timer belong to: those of an older one do nothing.
  private var dial = 0
  private var attempt = 0
  private var isStopped = true
  private var tickAtMs: Int?

  public init(queue: DispatchQueue, surface: PictureSurface, makeCarrier: @escaping PictureCarrierMaker = PictureCarriers.system, news: @escaping (LivePictureNews) -> Void) {
    self.queue = queue
    self.surface = surface
    self.makeCarrier = makeCarrier
    self.news = news
  }

  deinit { carrier?.close(code: LiveProtocol.CloseCode.normal) }

  public var clockMoves: Int { line?.clockMoves ?? 0 }

  public func start(access: PictureAccess, ask: PictureAsk) {
    stop()
    self.access = access
    self.ask = ask
    isStopped = false
    attempt = 0
    news(.picture(.state(.connecting)))
    open()
  }

  public func setQuality(_ quality: PictureQuality) {
    ask?.quality = quality
    apply(line?.setQuality(quality) ?? [])
  }

  public func setSound(_ isOn: Bool) {
    ask?.wantsSound = isOn
    apply(line?.setSound(isOn) ?? [])
  }

  public func stop() {
    guard !isStopped else { return }
    isStopped = true
    apply(line?.stop(now: surface.nowMs) ?? [])
    dial += 1
    carrier = nil
    line = nil
    surface.flushSound()
    surface.flushPictures()
  }

  private func open() {
    guard let access, let ask else { return }
    dial += 1
    let number = dial
    access.ticket { [weak self] ticket in
      self?.queue.async {
        guard let self, self.dial == number, !self.isStopped else { return }
        guard let ticket, let carrier = self.makeCarrier(access.address, ticket, self.queue) else { return self.lost() }
        let again = PictureAsk(
          camera: ask.camera, quality: ask.quality, wantsSound: ask.wantsSound, rule: ask.rule, intent: self.attempt == 0 ? ask.intent : .glance)
        self.line = PictureLine(ask: again)
        self.carrier = carrier
        carrier.open { [weak self] event in self?.heard(event, dial: number) }
      }
    }
  }

  private func heard(_ event: CarrierEvent, dial number: Int) {
    guard number == dial, !isStopped else { return }
    let now = surface.nowMs
    switch event {
    case .opened: apply(line?.carrierOpened(now: now) ?? [])
    case .text(let text): apply(line?.text(text, now: now) ?? [])
    case .bytes(let bytes): apply(line?.bytes(bytes, now: now) ?? [])
    case .ended: apply(line?.carrierEnded(now: now) ?? [])
    }
  }

  private func apply(_ effects: [PictureEffect]) {
    for effect in effects {
      switch effect {
      case .send(let message): carrier?.send(message)
      case .configure(let config):
        surface.flushPictures()
        if !surface.configure(config) { news(.picture(.state(.ended(.hub("codec-unsupported"))))) }
      case .picture(let unit, let showAtMs):
        if !surface.picture(unit, showAtMs: showAtMs) || surface.isLost { decoderLost() }
      case .soundConfig(let config): surface.soundConfig(config)
      case .sound(let frame, let atMs): surface.sound(frame, atMs: atMs)
      case .flushSound: surface.flushSound()
      case .close(let code):
        carrier?.close(code: code)
        carrier = nil
      case .event(let event): tell(event)
      }
    }
    surface.drain()
    schedule()
  }

  private func tell(_ event: PictureEvent) {
    switch event {
    case .state(.playing):
      attempt = 0
      news(.picture(event))
    case .state(.ended(.connectionLost)): lost()
    default: news(.picture(event))
    }
  }

  /// The carrier is gone, or there was none to make. The last picture stays on the layer meanwhile.
  private func lost() {
    carrier = nil
    line = nil
    guard !isStopped, let waitMs = RetryPace.waitMs(attempt: attempt) else {
      isStopped = true
      return news(.picture(.state(.ended(.connectionLost))))
    }
    attempt += 1
    news(.reconnecting)
    dial += 1
    let number = dial
    queue.asyncAfter(deadline: .now() + .milliseconds(waitMs)) { [weak self] in
      guard let self, self.dial == number, !self.isStopped else { return }
      self.open()
    }
  }

  private func decoderLost() {
    surface.flushPictures()
    guard var line else { return }
    let effects = line.decoderLost(now: surface.nowMs)
    self.line = line
    for case .send(let message) in effects { carrier?.send(message) }
  }

  private func schedule() {
    guard let nextMs = line?.nextMs, tickAtMs.map({ nextMs < $0 }) ?? true else { return }
    tickAtMs = nextMs
    let number = dial
    queue.asyncAfter(deadline: .now() + .milliseconds(max(0, nextMs - surface.nowMs))) { [weak self] in
      guard let self else { return }
      self.tickAtMs = nil
      guard self.dial == number, !self.isStopped else { return }
      self.apply(self.line?.tick(now: self.surface.nowMs) ?? [])
    }
  }
}
