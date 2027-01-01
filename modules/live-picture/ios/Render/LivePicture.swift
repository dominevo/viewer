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
  /// For an https address. Answers on any thread.
  public let ticket: Ticket
  /// For an http address: gives the offer of a data channel to the hub, with the person's login, and answers with the
  /// hub's answer, on any thread. `nil`: refused, or no answer.
  public let channel: ChannelCarrier.Ask

  public init(address: URL, ticket: @escaping Ticket, channel: @escaping ChannelCarrier.Ask = { _, answered in answered(nil) }) {
    self.address = address
    self.ticket = ticket
    self.channel = channel
  }
}

/// How the carrier of a dial is made, for each of the two ways to a hub. `nil`: there is none here.
public struct PictureCarriers {
  public let socket: (_ address: URL, _ ticket: Secret, _ queue: DispatchQueue) -> Carrier?
  public let channel: (_ ask: @escaping ChannelCarrier.Ask, _ queue: DispatchQueue) -> Carrier?

  public init(
    socket: @escaping (URL, Secret, DispatchQueue) -> Carrier?, channel: @escaping (@escaping ChannelCarrier.Ask, DispatchQueue) -> Carrier?
  ) {
    self.socket = socket
    self.channel = channel
  }

  /// The socket of the call, with its check of the hub's certificate, and the call's carrier over one data channel.
  /// `peer`: a data channel of the WebRTC stack, `nil` when there is none.
  public static func system(peer: @escaping () -> ChannelPeer? = { nil }) -> PictureCarriers {
    PictureCarriers(
      socket: { address, ticket, queue in SocketCarrier(address: address, ticket: ticket, queue: queue) },
      channel: { ask, queue in peer().map { ChannelCarrier(peer: $0, queue: queue, ask: ask) } })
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
  private let carriers: PictureCarriers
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
  private var saidTrouble: SoundReport.Word?
  private var saidRefused = 0
  private var hold: SoundHold?

  public init(queue: DispatchQueue, surface: PictureSurface, carriers: PictureCarriers = .system(), news: @escaping (LivePictureNews) -> Void) {
    self.queue = queue
    self.surface = surface
    self.carriers = carriers
    self.news = news
    hold = SoundHold { [weak self] isOn in
      queue.async {
        guard let self else { return }
        self.surface.held(isOn)
        self.apply([])
      }
    }
  }

  deinit { carrier?.close(code: LiveProtocol.CloseCode.normal) }

  public var clockMoves: Int { line?.clockMoves ?? 0 }
  public var clockRate: Double { line?.clockRate ?? 1 }
  public var waitedMs: Int { line?.waitedMs ?? 0 }

  public func start(access: PictureAccess, ask: PictureAsk) {
    halt()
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
    apply(line?.setSound(isOn, now: surface.nowMs) ?? [])
  }

  /// The camera that was started last, over the same way, once more: after an end, when a person asks again (`play`)
  /// or the app comes back (`glance`). After `stop` there is nothing to ask again, and nothing happens.
  public func reopen(intent: WatchIntent) {
    guard let access, let ask else { return }
    start(access: access, ask: PictureAsk(camera: ask.camera, quality: ask.quality, wantsSound: ask.wantsSound, rule: ask.rule, intent: intent))
  }

  /// Ends the view and forgets its camera.
  public func stop() {
    halt()
    access = nil
    ask = nil
  }

  private func halt() {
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
    switch CarrierRoute.of(access.address) {
    case .socket:
      access.ticket { [weak self] ticket in
        self?.queue.async {
          guard let self, self.dial == number, !self.isStopped else { return }
          guard let ticket, let carrier = self.carriers.socket(access.address, ticket, self.queue) else { return self.lost() }
          self.begin(carrier, ask, dial: number)
        }
      }
    case .channel:
      // The carrier asks for the hub's answer itself, once its offer is made.
      guard let carrier = carriers.channel(access.channel, queue) else { return noWay() }
      begin(carrier, ask, dial: number)
    case nil: noWay()
    }
  }

  private func begin(_ carrier: Carrier, _ ask: PictureAsk, dial number: Int) {
    // Nobody asked for the dial that follows a lost one: it wakes no camera.
    let again = PictureAsk(camera: ask.camera, quality: ask.quality, wantsSound: ask.wantsSound, rule: ask.rule, intent: attempt == 0 ? ask.intent : .glance)
    line = PictureLine(ask: again)
    // A new line has learned nothing of the camera's clock yet.
    surface.setRate(1)
    self.carrier = carrier
    carrier.open { [weak self] event in self?.heard(event, dial: number) }
  }

  /// No carrier leads to that address from here, and none will: nothing is tried again.
  private func noWay() {
    isStopped = true
    news(.picture(.state(.ended(.noWay))))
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
      case .skip(let ms): surface.skip(ms: ms)
      case .rate(let rate): surface.setRate(rate)
      case .close(let code):
        carrier?.close(code: code)
        carrier = nil
      case .event(let event): tell(event)
      }
    }
    surface.drain()
    surface.mend()
    // Also long after the unmute: what takes the sound away is said when it does, and the line is told, so that the
    // pictures do not wait for a sound that is gone. Back on the timeline, the line says the first frame that is heard.
    if surface.trouble != saidTrouble {
      saidTrouble = surface.trouble
      line?.soundTaken(surface.trouble != nil, now: surface.nowMs)
      if let trouble = surface.trouble { tell(.heard(SoundReport(word: trouble, afterMs: 0, frames: 0, late: 0, lateByMs: 0))) }
    }
    schedule()
  }

  private func tell(_ event: PictureEvent) {
    switch event {
    case .state(.playing):
      attempt = 0
      news(.picture(event))
    case .state(.ended(.connectionLost)): lost()
    case .heard(var report):
      // The line knows the frames; what stands or failed below them, only the surface does.
      if let trouble = surface.trouble { report.word = trouble }
      report.refused = surface.refusedSounds - saidRefused
      saidRefused = surface.refusedSounds
      news(.picture(.heard(report)))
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
