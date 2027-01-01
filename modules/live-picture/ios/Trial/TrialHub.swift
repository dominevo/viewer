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

    public init() {}
  }

  private let queue: DispatchQueue
  private let footage: TrialFootage
  private let way: Way
  private var events: ((CarrierEvent) -> Void)?
  private var stream = 0
  private var seq = 0
  private var index = 0
  private var isOver = false
  private var paceStartedAt: DispatchTime?
  private var paced = 0
  public private(set) var acks = 0
  public private(set) var keyframeAsks = 0
  public private(set) var sentPictures = 0
  public private(set) var opens = 0
  public let waitingBytes = 0

  public init(queue: DispatchQueue, footage: TrialFootage, way: Way = Way()) {
    self.queue = queue
    self.footage = footage
    self.way = way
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
      say(#"{"t":"opened","stream":\#(stream),"profiles":["high","low"],"served":"high","codecPath":"as-is","reduced":null,"audio":false,"talk":false,"recorded":false}"#)
      let nowMs = Int(Date().timeIntervalSince1970 * 1000)
      say(#"{"t":"run","stream":\#(stream),"run":1,"source":"live","atMs":\#(nowMs),"rate":1,"ptsBase":0}"#)
      say(#"{"t":"state","stream":\#(stream),"state":"live"}"#)
      give(TrialWire.Head(kind: .videoConfig, seq: next(), timeMs: 0, stream: stream), TrialWire.config(footage.config))
      for _ in 0..<way.burstPictures { picture(isBurst: true) }
      pace()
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
    // In the order of the texts: a carrier keeps the order of what the hub wrote.
    let messages = TrialWire.messages(head, payload, pieceBytes: way.pieceBytes)
    queue.async { [weak self] in
      guard let self, !self.isOver else { return }
      for message in messages { self.events?(.bytes(message)) }
    }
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
