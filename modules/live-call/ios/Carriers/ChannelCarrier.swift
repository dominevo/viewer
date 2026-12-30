import Foundation

#if canImport(LiveCallCore)
  import LiveCallCore
#endif

public enum ChannelPeerEvent: Equatable, Sendable {
  case opened
  case text(String)
  case bytes(Data)
  /// The channel closed, or the way there failed.
  case ended
}

/// One data channel of a WebRTC stack, as far as the carrier needs it. `WebRTC/RtcChannelPeer.swift` is the real one.
/// Its events may come on any thread.
public protocol ChannelPeer: AnyObject {
  /// Makes the channel and the offer. `nil`: it could not.
  func offer(_ events: @escaping (ChannelPeerEvent) -> Void, _ made: @escaping (Secret?) -> Void)
  func accept(answer: Secret, _ taken: @escaping (Bool) -> Void)
  func send(text: String) -> Bool
  func send(bytes: Data) -> Bool
  var waitingBytes: Int { get }
  /// Closes the channel: what was sent still leaves.
  func closeChannel()
  /// Lets go of everything.
  func close()
}

/// The protocol over one WebRTC data channel, for an http address: a pipe with the encryption a plain socket lacks. No
/// media, no server that would find an address. The hub's answer has its addresses and it reads none of ours, so the
/// offer goes as it is made and no candidate follows.
public final class ChannelCarrier: Carrier {
  /// Gives the offer to the hub, over HTTP and with the login of the caller. `nil`: refused, or no answer.
  public typealias Ask = (_ offer: Secret, _ answered: @escaping (Secret?) -> Void) -> Void

  /// For the last message to leave, and the hub to close its side.
  static let closeGraceMs = 3000

  private let queue: DispatchQueue
  private let peer: ChannelPeer
  private let ask: Ask
  private let openMaxMs: Int
  private let closeGraceMs: Int
  private var events: ((CarrierEvent) -> Void)?
  private var before: [Message] = []
  private var phase = Phase.new

  private enum Phase { case new, connecting, open, closing, over }
  private enum Message {
    case text(String)
    case bytes(Data)
  }

  public convenience init(peer: ChannelPeer, queue: DispatchQueue, ask: @escaping Ask) {
    self.init(
      peer: peer, queue: queue, openMaxMs: LiveProtocol.channelOpenMaxMs, closeGraceMs: Self.closeGraceMs, ask: ask)
  }

  init(peer: ChannelPeer, queue: DispatchQueue, openMaxMs: Int, closeGraceMs: Int, ask: @escaping Ask) {
    self.peer = peer
    self.queue = queue
    self.openMaxMs = openMaxMs
    self.closeGraceMs = closeGraceMs
    self.ask = ask
  }

  public var waitingBytes: Int { phase == .open || phase == .closing ? peer.waitingBytes : 0 }

  public func open(_ events: @escaping (CarrierEvent) -> Void) {
    guard phase == .new else { return }
    phase = .connecting
    self.events = events
    after(openMaxMs) { [weak self] in
      guard let self, self.phase == .connecting else { return }
      self.end(.late)
    }
    peer.offer({ [weak self] event in self?.onQueue { $0.heard(event) } }) { [weak self] offer in
      self?.onQueue { $0.offered(offer) }
    }
  }

  public func send(_ message: PageMessage) { give(.text(message.text)) }
  public func send(_ message: Data) { give(.bytes(message)) }

  public func close(code: Int) {
    guard phase != .over, phase != .closing else { return }
    guard phase == .open else { return end(.closed(code: nil)) }
    phase = .closing
    peer.closeChannel()
    // Held until then: the owner may let go now, and the end and `peer.close` are still due.
    after(closeGraceMs) { self.end(.closed(code: nil)) }
  }

  /// One section, and it is a data channel. Anything else would be media.
  static func isOneChannel(_ description: Secret) -> Bool {
    let media = description.exposed.split(whereSeparator: \.isNewline).filter { $0.hasPrefix("m=") }
    return media.count == 1 && media[0].hasPrefix("m=application ") && media[0].hasSuffix(" webrtc-datachannel")
  }

  private func offered(_ offer: Secret?) {
    guard phase == .connecting else { return }
    guard let offer else { return end(.failed) }
    guard offer.exposed.utf16.count <= LiveProtocol.offerMaxChars, Self.isOneChannel(offer) else { return end(.refused) }
    ask(offer) { [weak self] answer in self?.onQueue { $0.answered(answer) } }
  }

  private func answered(_ answer: Secret?) {
    guard phase == .connecting else { return }
    guard let answer, answer.exposed.utf16.count <= LiveProtocol.textMaxChars, Self.isOneChannel(answer) else {
      return end(.refused)
    }
    peer.accept(answer: answer) { [weak self] isTaken in
      self?.onQueue { if !isTaken { $0.end(.refused) } }
    }
  }

  private func heard(_ event: ChannelPeerEvent) {
    switch event {
    case .opened:
      guard phase == .connecting else { return }
      phase = .open
      events?(.opened)
      let first = before
      before = []
      first.forEach(give)
    // After `close` nothing is heard any more, as on a socket.
    case .text(let text): if phase == .open { events?(.text(text)) }
    case .bytes(let bytes): if phase == .open { events?(.bytes(bytes)) }
    case .ended: end(phase == .connecting ? .failed : .closed(code: nil))
    }
  }

  private func give(_ message: Message) {
    switch phase {
    case .new, .connecting: before.append(message)
    case .open:
      let isGiven: Bool
      switch message {
      case .text(let text): isGiven = peer.send(text: text)
      case .bytes(let bytes): isGiven = peer.send(bytes: bytes)
      }
      // Its buffer is full. What is lost cannot be made good on it.
      if !isGiven { end(.failed) }
    case .closing, .over: break
    }
  }

  private func end(_ reason: CarrierEnd) {
    guard phase != .over else { return }
    phase = .over
    before = []
    peer.close()
    let events = events
    self.events = nil
    queue.async { events?(.ended(reason)) }
  }

  private func after(_ ms: Int, _ run: @escaping () -> Void) {
    queue.asyncAfter(deadline: .now() + .milliseconds(ms), execute: run)
  }

  private func onQueue(_ run: @escaping (ChannelCarrier) -> Void) {
    queue.async { [weak self] in if let self { run(self) } }
  }
}
