import Foundation
import Security

#if canImport(LiveCallCore)
  import LiveCallCore
#endif

/// A WebSocket over TLS, for an https address. The one-shot ticket is in its URL, as the hub wants it, so the URL never
/// leaves this file: no event, no error and no log has it, and a redirect that would carry it elsewhere ends the dial.
public final class SocketCarrier: NSObject, Carrier {
  static let openMaxMs = 3000

  private let queue: DispatchQueue
  private let request: URLRequest
  private let openMaxMs: Int
  private let anchor: SecCertificate?
  private var session: URLSession?
  private var task: URLSessionWebSocketTask?
  private var events: ((CarrierEvent) -> Void)?
  private var isOpen = false
  private var isOver = false
  private var isClosing = false
  private var isRefused = false
  private var before: [URLSessionWebSocketTask.Message] = []
  public private(set) var waitingBytes = 0

  /// `nil`: not an https address.
  public convenience init?(address: URL, ticket: Secret, queue: DispatchQueue) {
    self.init(address: address, ticket: ticket, queue: queue, openMaxMs: Self.openMaxMs, anchor: nil)
  }

  /// `anchor`: the authority of a test's own server.
  init?(address: URL, ticket: Secret, queue: DispatchQueue, openMaxMs: Int, anchor: SecCertificate?) {
    guard let url = Self.url(address: address, ticket: ticket) else { return nil }
    self.queue = queue
    self.openMaxMs = openMaxMs
    self.anchor = anchor
    var request = URLRequest(url: url)
    request.setValue(LiveProtocol.subprotocol, forHTTPHeaderField: "Sec-WebSocket-Protocol")
    // In place of the system's offer to have messages compressed: the limit of a message is then one of what arrives.
    // A name no server knows is ignored.
    request.setValue("x-uncompressed", forHTTPHeaderField: "Sec-WebSocket-Extensions")
    self.request = request
  }

  static func url(address: URL, ticket: Secret) -> URL? {
    guard CarrierRoute.of(address) == .socket, var parts = URLComponents(url: address, resolvingAgainstBaseURL: false),
      let value = ticket.exposed.addingPercentEncoding(withAllowedCharacters: unreserved)
    else { return nil }
    parts.scheme = "wss"
    parts.path = (parts.path.hasSuffix("/") ? String(parts.path.dropLast()) : parts.path) + LiveProtocol.route
    parts.percentEncodedQuery = "ticket=\(value)"
    parts.fragment = nil
    return parts.url
  }

  private static let unreserved = CharacterSet(
    charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")

  public func open(_ events: @escaping (CarrierEvent) -> Void) {
    guard task == nil, !isOver else { return }
    self.events = events
    // Nothing of it stays on the phone: no cookie, no cache, no login.
    let settings = URLSessionConfiguration.ephemeral
    settings.httpCookieStorage = nil
    settings.urlCache = nil
    settings.urlCredentialStorage = nil
    let callbacks = OperationQueue()
    callbacks.maxConcurrentOperationCount = 1
    callbacks.underlyingQueue = queue
    let session = URLSession(configuration: settings, delegate: self, delegateQueue: callbacks)
    let task = session.webSocketTask(with: request)
    task.maximumMessageSize = LiveProtocol.messageMaxBytes
    self.session = session
    self.task = task
    task.resume()
    queue.asyncAfter(deadline: .now() + .milliseconds(openMaxMs)) { [weak self] in
      guard let self, !self.isOpen else { return }
      self.end(.late)
    }
  }

  public func send(_ message: PageMessage) { give(.string(message.text)) }
  public func send(_ message: Data) { give(.data(message)) }

  public func close(code: Int) {
    guard !isOver, !isClosing else { return }
    guard isOpen, let task else { return end(.closed(code: code)) }
    isClosing = true
    task.cancel(with: URLSessionWebSocketTask.CloseCode(rawValue: code) ?? .normalClosure, reason: nil)
    // The system may not tell of the end of a socket this side closed.
    end(.closed(code: code), cancels: false)
  }

  private func give(_ message: URLSessionWebSocketTask.Message) {
    guard !isOver, !isClosing else { return }
    guard isOpen, let task else {
      before.append(message)
      return
    }
    let size = message.size
    waitingBytes += size
    task.send(message) { [weak self] error in
      guard let self else { return }
      self.queue.async {
        self.waitingBytes -= size
        if error != nil { self.end(.failed) }
      }
    }
  }

  private func listen() {
    task?.receive { [weak self] result in
      guard let self else { return }
      self.queue.async {
        guard !self.isOver else { return }
        // The delegate tells why it is over.
        guard case .success(let message) = result else { return self.failed() }
        switch message {
        case .string(let text): self.events?(.text(text))
        case .data(let data): self.events?(.bytes(data))
        @unknown default: break
        }
        self.listen()
      }
    }
  }

  private func failed() {
    let code = task?.closeCode ?? .invalid
    end(code == .invalid ? .failed : .closed(code: code.rawValue))
  }

  private func end(_ reason: CarrierEnd, cancels: Bool = true) {
    guard !isOver else { return }
    isOver = true
    before = []
    if cancels { session?.invalidateAndCancel() } else { session?.finishTasksAndInvalidate() }
    let events = events
    self.events = nil
    // Who closed it has finished before it hears of the end.
    queue.async { events?(.ended(reason)) }
  }
}

extension SocketCarrier: URLSessionWebSocketDelegate {
  public func urlSession(
    _ session: URLSession, webSocketTask: URLSessionWebSocketTask, didOpenWithProtocol chosen: String?
  ) {
    guard !isOver else { return }
    let extensions = (webSocketTask.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Sec-WebSocket-Extensions")
    guard chosen == LiveProtocol.subprotocol, extensions == nil else { return end(.refused) }
    isOpen = true
    events?(.opened)
    let first = before
    before = []
    first.forEach(give)
    listen()
  }

  public func urlSession(
    _ session: URLSession, webSocketTask: URLSessionWebSocketTask,
    didCloseWith closeCode: URLSessionWebSocketTask.CloseCode, reason: Data?
  ) {
    end(.closed(code: closeCode.rawValue))
  }

  public func urlSession(
    _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
  ) {
    completionHandler(nil)
    end(.refused)
  }

  public func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    guard !isOpen else { return failed() }
    let status = (task.response as? HTTPURLResponse)?.statusCode
    end(status == nil ? .failed : .refused)
  }

  public func urlSession(
    _ session: URLSession, didReceive challenge: URLAuthenticationChallenge,
    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
  ) {
    guard let anchor, let trust = challenge.protectionSpace.serverTrust,
      SecTrustSetAnchorCertificates(trust, [anchor] as CFArray) == errSecSuccess,
      SecTrustEvaluateWithError(trust, nil)
    else { return completionHandler(.performDefaultHandling, nil) }
    completionHandler(.useCredential, URLCredential(trust: trust))
  }
}

extension URLSessionWebSocketTask.Message {
  fileprivate var size: Int {
    switch self {
    case .string(let text): return text.utf8.count
    case .data(let data): return data.count
    @unknown default: return 0
    }
  }
}
