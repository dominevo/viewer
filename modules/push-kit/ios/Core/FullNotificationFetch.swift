import Foundation

/// The slim push (planning#1233, S6): a notification that does not fit the relay's size limit travels as a short
/// sealed envelope carrying `fx = { u: [https addresses], k: ticket }`. The extension POSTs the ticket to the hub and
/// gets the full sealed notification back, which it opens with the same key as any push.
public struct FetchTicket: Equatable {
  public static let maxAddresses = 4
  public static let ticketLength = 16...512

  /// The hub's reachable addresses at send time, in the order to try (https only: the ticket is a credential).
  public let urls: [URL]
  public let ticket: String

  public init(urls: [URL], ticket: String) {
    self.urls = urls
    self.ticket = ticket
  }

  /// The ticket in the sealed plaintext; nil when absent or malformed (the push is then shown as it is).
  public static func parse(sealedPlaintext: Data) -> FetchTicket? {
    guard let root = try? JSONSerialization.jsonObject(with: sealedPlaintext) as? [String: Any],
      let fx = root["fx"] as? [String: Any], let ticket = fx["k"] as? String,
      ticketLength.contains(ticket.count), ticket.utf8.allSatisfy(isTicketByte),
      let raw = fx["u"] as? [String]
    else { return nil }
    let urls = raw.prefix(maxAddresses).compactMap { AttachmentPolicy.liveURL($0) }
    guard !urls.isEmpty else { return nil }
    return FetchTicket(urls: urls, ticket: ticket)
  }

  private static func isTicketByte(_ byte: UInt8) -> Bool {
    (byte >= 0x30 && byte <= 0x39) || (byte >= 0x41 && byte <= 0x5A) || (byte >= 0x61 && byte <= 0x7A)
      || byte == 0x2D || byte == 0x5F || byte == 0x2E
  }
}

public enum FullFetchFailure: Error, Equatable {
  /// The hub answered that the ticket is not good (used, expired, not this device's): no other address is tried.
  case refused(Int)
  /// Every address failed below that: the last reason.
  case unreachable(String)
  case badBody
  case outOfTime

  /// The precise cause, written to the log as `reason`.
  public var reason: String {
    switch self {
    case .refused(let status): return "ticket-refused-http-\(status)"
    case .unreachable(let detail): return "unreachable: \(detail)"
    case .badBody: return "bad-response-body"
    case .outOfTime: return "out-of-time"
    }
  }
}

/// Fetches the full sealed notification a slim push stands for, inside a time budget.
public struct FullNotificationFetcher {
  /// Body and status of one request.
  public typealias Send = (URLRequest) async throws -> (Data, Int)

  /// A ticket answer is one sealed envelope; anything bigger is not one.
  public static let maxResponseBytes = 96 * 1024
  /// A refused ticket (single-use, expired, another device's) will not be better at another address.
  static let finalStatuses: Set<Int> = [401, 403, 404, 409, 410]

  private let budget: TimeInterval
  private let perAttempt: TimeInterval
  private let send: Send
  private let now: () -> Date

  public init(
    budget: TimeInterval = 10, perAttempt: TimeInterval = 5, send: @escaping Send, now: @escaping () -> Date = Date.init
  ) {
    self.budget = budget
    self.perAttempt = perAttempt
    self.send = send
    self.now = now
  }

  public static func live(budget: TimeInterval = 10) -> FullNotificationFetcher {
    FullNotificationFetcher(budget: budget) { request in
      let configuration = URLSessionConfiguration.ephemeral
      configuration.timeoutIntervalForRequest = request.timeoutInterval
      configuration.timeoutIntervalForResource = request.timeoutInterval
      let session = URLSession(configuration: configuration)
      defer { session.finishTasksAndInvalidate() }
      let (data, response) = try await session.data(for: request)
      return (data, (response as? HTTPURLResponse)?.statusCode ?? 0)
    }
  }

  /// POST `{ k: ticket }`, with the device's access token when it has one (the hub binds the ticket to the device).
  public static func request(url: URL, ticket: String, token: String?, timeout: TimeInterval) -> URLRequest {
    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    if let token = token, !token.isEmpty { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
    request.httpBody = try? JSONSerialization.data(withJSONObject: ["k": ticket])
    return request
  }

  /// The sealed envelope of the full notification, from the first address that answers.
  public func fetch(_ ticket: FetchTicket, token: String?) async -> Result<String, FullFetchFailure> {
    let deadline = now().addingTimeInterval(budget)
    var last = FullFetchFailure.outOfTime
    for url in ticket.urls {
      let remaining = deadline.timeIntervalSince(now())
      guard remaining >= 1 else { return .failure(last) }
      let request = Self.request(
        url: url, ticket: ticket.ticket, token: token, timeout: min(perAttempt, remaining))
      do {
        let (body, status) = try await send(request)
        if Self.finalStatuses.contains(status) { return .failure(.refused(status)) }
        guard (200..<300).contains(status) else {
          last = .unreachable("http-\(status) at \(url.host ?? "?")")
          continue
        }
        guard let sealed = Self.sealed(from: body) else { return .failure(.badBody) }
        return .success(sealed)
      } catch {
        if Task.isCancelled { return .failure(.outOfTime) }
        let code = (error as? URLError)?.code.rawValue ?? 0
        last = .unreachable("network-\(code) at \(url.host ?? "?")")
      }
    }
    return .failure(last)
  }

  /// `{ "e": "<sealed envelope>" }`; nothing else is read.
  static func sealed(from body: Data) -> String? {
    guard body.count <= maxResponseBytes,
      let object = try? JSONSerialization.jsonObject(with: body) as? [String: Any],
      let sealed = object["e"] as? String, !sealed.isEmpty
    else { return nil }
    return sealed
  }
}
