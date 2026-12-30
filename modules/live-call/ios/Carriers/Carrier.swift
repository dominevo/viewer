import Foundation

#if canImport(LiveCallCore)
  import LiveCallCore
#endif

/// Why a carrier is over. A closed list and no text: an error of the system carries the address with its ticket.
public enum CarrierEnd: Equatable, Sendable {
  /// It was open, and one side closed it. A data channel has no code: the `bye` before it says why.
  case closed(code: Int?)
  /// The hub did not take the ticket or the offer, or answered with something that is no carrier.
  case refused
  /// It did not open in time.
  case late
  /// No way there, no trust in the certificate, or the way broke.
  case failed
}

public enum CarrierEvent: Equatable, Sendable {
  case opened
  case text(String)
  case bytes(Data)
  /// The last one, and there is always one, also after `close`.
  case ended(CarrierEnd)
}

/// The way to the hub for one call, whichever it is. Everything is called, and every event comes, on the queue it was
/// made with, a serial one that is not the main queue. What is sent before it opens waits; what is sent after its end is thrown away.
public protocol Carrier: AnyObject {
  func open(_ events: @escaping (CarrierEvent) -> Void)
  func send(_ message: PageMessage)
  func send(_ message: Data)
  /// Handed over and not on the network yet: `CallLine.voice` asks for it.
  var waitingBytes: Int { get }
  /// What was sent before still leaves.
  func close(code: Int)
}

/// Which carrier an address of the hub gets. There is no third: a socket without TLS is never dialled.
public enum CarrierRoute: Equatable, Sendable {
  case socket
  case channel

  public static func of(_ address: URL) -> CarrierRoute? {
    guard address.host?.isEmpty == false, address.user == nil, address.password == nil else { return nil }
    switch address.scheme?.lowercased() {
    case "https": return .socket
    case "http": return .channel
    default: return nil
    }
  }
}
