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

/// A hub in the same process, behind the carrier's own interface: it greets, opens, names the run and then sends the
/// footage in the hub's bytes at the camera's pace, round and round. It knows no address and takes no ticket.
public final class TrialHub: Carrier {
  public struct Way: Sendable {
    /// Each picture is held back by up to this, to try an uneven way.
    public var jitterMs = 0
    /// The pictures before the newest keyframe are sent at once, to be decoded unseen.
    public var burstPictures = 0
    public var pieceBytes = LiveProtocol.messageMaxBytes
    /// The camera's clock against this device's: 0.004 counts 1004 ms in a second.
    public var drift = 0.0
    /// A frame of sound leaves so long after the picture of its moment: what a camera and a hub take to code it.
    public var soundLagMs = 100
    /// Nothing at all comes for so long, every `stallEveryMs`; then all that waited comes at once.
    public var stallMs = 0
    public var stallEveryMs = 4000
    /// After so many stands the line is steady. 0: it stands for ever.
    public var stalls = 0
    /// With the first frame of sound comes at once what was before it for so long, as a hub gives what it has kept.
    public var soundBurstMs = 0
    /// That older sound comes spread over so long, and not at once.
    public var soundBurstOverMs = 0

    public init() {}
  }

  private let queue: DispatchQueue
  private let footage: TrialFootage
  private let way: Way
  private let sound: TrialSound?
  private var soundIndex = 0
  private var isSounding = false
  /// While the older sound is still on its way, what is made meanwhile waits behind it: a hub sends in the order of time.
  private var isKeptOnItsWay = false
  private var madeMeanwhile: [Int] = []
  private var events: ((CarrierEvent) -> Void)?
  private var stream = 0
  private var seq = 0
  private var held: [Data] = []
  private var index = 0
  private var isOver = false
  private var paceStartedAt: DispatchTime?
  private var paced = 0
  public private(set) var acks = 0
  public private(set) var keyframeAsks = 0
  public private(set) var sentPictures = 0
  public private(set) var opens = 0
  public private(set) var sentSounds = 0
  public let waitingBytes = 0

  public init(queue: DispatchQueue, footage: TrialFootage, sound: TrialSound? = nil, way: Way = Way()) {
    self.queue = queue
    self.footage = footage
    self.way = way
    self.sound = sound
  }

  public func open(_ events: @escaping (CarrierEvent) -> Void) {
    self.events = events
    queue.async { events(.opened) }
  }

  public func send(_ message: PageMessage) { said(message.text) }

  /// What a page says, as the text it travels as: so does a hub read it, over any carrier.
  public func said(_ text: String) {
    guard let fields = (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any], let name = fields["t"] as? String else { return }
    switch name {
    case "hello": say(#"{"t":"welcome","limits":{"streams":4},"features":["auto","sound"]}"#)
    case "open":
      stream = fields["stream"] as? Int ?? 0
      opens += 1
      say(#"{"t":"opened","stream":\#(stream),"profiles":["high","low"],"served":"high","codecPath":"as-is","reduced":null,"audio":\#(sound != nil),"talk":false,"recorded":false}"#)
      let nowMs = Int(Date().timeIntervalSince1970 * 1000)
      say(#"{"t":"run","stream":\#(stream),"run":1,"source":"live","atMs":\#(nowMs),"rate":1,"ptsBase":0}"#)
      say(#"{"t":"state","stream":\#(stream),"state":"live"}"#)
      give(TrialWire.Head(kind: .videoConfig, seq: next(), timeMs: 0, stream: stream), TrialWire.config(footage.config))
      for _ in 0..<way.burstPictures { picture(isBurst: true) }
      if let sound { give(TrialWire.Head(kind: .audioConfig, seq: next(), timeMs: 0, stream: stream), sound.config) }
      isSounding = fields["audio"] as? Bool ?? false
      pace()
      if isSounding { burstSound() }
      paceSound()
    case "setAudio":
      isSounding = fields["on"] as? Bool ?? false
      if isSounding { burstSound() }
      say(#"{"t":"audio","stream":\#(stream),"on":\#(isSounding),"reason":null}"#)
    case "ack": acks += 1
    case "keyframe": keyframeAsks += 1
    default: break
    }
  }

  public func send(_ message: Data) {}

  public func close(code: Int) {
    guard !isOver else { return }
    isOver = true
    queue.async { [events] in events?(.ended(.closed(code: code))) }
  }

  private func pace() {
    // By the camera's own clock, not by when the last one left: a pace that drifts would be a camera whose clock is wrong.
    let startedAt = paceStartedAt ?? DispatchTime.now()
    paceStartedAt = startedAt
    paced += 1
    queue.asyncAfter(deadline: startedAt + .microseconds(Int(Double(paced) * 1_000_000 / Double(footage.framesPerSecond) / (1 + way.drift)))) { [weak self] in
      guard let self, !self.isOver else { return }
      let holdMs = self.way.jitterMs > 0 ? Int.random(in: 0...self.way.jitterMs) : 0
      if holdMs == 0 { self.picture(isBurst: false) } else {
        self.queue.asyncAfter(deadline: .now() + .milliseconds(holdMs)) { [weak self] in self?.picture(isBurst: false) }
      }
      self.pace()
    }
  }

  /// On the same clock as the pictures: the frame of a moment leaves `soundLagMs` after its picture would.
  private func paceSound() {
    guard let sound, let startedAt = paceStartedAt else { return }
    let index = soundIndex
    soundIndex += 1
    let firstMs = way.burstPictures * 1000 / footage.framesPerSecond
    let atMs = Double(sound.timeMs(index) + way.soundLagMs) / (1 + way.drift) + 50
    queue.asyncAfter(deadline: startedAt + .microseconds(Int(atMs * 1000))) { [weak self] in
      guard let self, !self.isOver else { return }
      if self.isSounding { if self.isKeptOnItsWay { self.madeMeanwhile.append(index) } else { self.sound(index, firstMs) } }
      self.paceSound()
    }
  }

  private func burstSound() {
    guard let sound, way.soundBurstMs > 0 else { return }
    let firstMs = way.burstPictures * 1000 / footage.framesPerSecond
    let kept = Array((soundIndex - way.soundBurstMs / max(1, sound.timeMs(1)))..<soundIndex).filter { firstMs + sound.timeMs($0) >= 0 }
    guard way.soundBurstOverMs > 0 else { return kept.forEach { self.sound($0, firstMs) } }
    isKeptOnItsWay = true
    for (at, index) in kept.enumerated() {
      queue.asyncAfter(deadline: .now() + .milliseconds(way.soundBurstOverMs * (at + 1) / kept.count)) { [weak self] in
        guard let self else { return }
        self.sound(index, firstMs)
        guard at == kept.count - 1 else { return }
        self.isKeptOnItsWay = false
        self.madeMeanwhile.forEach { self.sound($0, firstMs) }
        self.madeMeanwhile = []
      }
    }
  }

  private func sound(_ index: Int, _ firstMs: Int) {
    guard let sound, !isOver, isSounding else { return }
    sentSounds += 1
    let frame = sound.frames[(index % sound.frames.count + sound.frames.count) % sound.frames.count]
    give(TrialWire.Head(kind: .audioFrame, seq: next(), timeMs: firstMs + sound.timeMs(index), stream: stream), frame)
  }

  private func picture(isBurst: Bool) {
    guard !isOver else { return }
    let picture = footage.pictures[index % footage.pictures.count]
    let timeMs = index * 1000 / footage.framesPerSecond
    index += 1
    sentPictures += 1
    let flags = (picture.isKeyframe ? TrialWire.keyframe : 0) | (isBurst ? TrialWire.burst : 0)
    give(TrialWire.Head(kind: .videoUnit, flags: flags, seq: next(), timeMs: timeMs, stream: stream), picture.payload)
  }

  private func give(_ head: TrialWire.Head, _ payload: Data) {
    held += TrialWire.messages(head, payload, pieceBytes: way.pieceBytes)
    // One queue for all of it, so that what waited comes in the order it was written: a carrier keeps that order, and
    // a sound renderer that is given an older frame after a newer one is silent.
    queue.asyncAfter(deadline: .now() + .milliseconds(stillMs)) { [weak self] in self?.letGo() }
  }

  private func letGo() {
    guard !isOver, stillMs == 0 else { return }
    let messages = held
    held = []
    for message in messages { events?(.bytes(message)) }
  }

  /// How long the line still stands.
  private var stillMs: Int {
    guard way.stallMs > 0, let paceStartedAt else { return 0 }
    let sinceMs = Int((DispatchTime.now().uptimeNanoseconds - paceStartedAt.uptimeNanoseconds) / 1_000_000)
    guard way.stalls == 0 || sinceMs / way.stallEveryMs < way.stalls else { return 0 }
    return max(0, way.stallMs - sinceMs % way.stallEveryMs)
  }

  private func say(_ text: String) { queue.async { [weak self] in self?.events?(.text(text)) } }

  private func next() -> Int {
    seq += 1
    return seq
  }
}

/// The hub above behind a data channel: what the call's carrier over a channel needs of a WebRTC stack, and no more.
/// The offer and the answer name one data channel and nothing else, as the real ones do.
public final class TrialPeer: ChannelPeer {
  public static let description = Secret("v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n")

  private let hub: TrialHub
  private var events: ((ChannelPeerEvent) -> Void)?
  public let waitingBytes = 0

  public init(hub: TrialHub) { self.hub = hub }

  public func offer(_ events: @escaping (ChannelPeerEvent) -> Void, _ made: @escaping (Secret?) -> Void) {
    self.events = events
    made(Self.description)
  }

  public func accept(answer: Secret, _ taken: @escaping (Bool) -> Void) {
    taken(true)
    hub.open { [weak self] event in
      switch event {
      case .opened: self?.events?(.opened)
      case .text(let text): self?.events?(.text(text))
      case .bytes(let bytes): self?.events?(.bytes(bytes))
      case .ended: self?.events?(.ended)
      }
    }
  }

  public func send(text: String) -> Bool {
    hub.said(text)
    return true
  }

  public func send(bytes: Data) -> Bool { true }

  public func closeChannel() { hub.close(code: LiveProtocol.CloseCode.normal) }

  public func close() { events = nil }
}
