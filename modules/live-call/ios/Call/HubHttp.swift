import Foundation

#if canImport(LiveCallCore)
  import LiveCallCarriers
  import LiveCallCore
#endif

/// One request to a hub: the status (`nil` when there was no answer) and the body. It may answer on any thread.
public typealias HubSend = (_ request: URLRequest, _ answered: @escaping (Int?, Data) -> Void) -> Void

/// What a call may do its sound with: one camera, for a while. Given by the hub for one ring.
public struct CallPass: Equatable, Sendable {
  public let address: URL
  /// Another address of the same hub, tried when a line to `address` is lost before the hub greets it.
  public let other: URL?
  public let camera: Int
  public let token: Secret

  public init(address: URL, camera: Int, token: Secret, other: URL? = nil) {
    self.address = address
    self.other = other
    self.camera = camera
    self.token = token
  }
}

/// The token of the pass a call uses now: asked again during the call, it changes under the requests.
final class PassToken: @unchecked Sendable {
  private let lock = NSLock()
  private var token: Secret

  init(_ token: Secret) { self.token = token }

  var current: Secret {
    lock.lock()
    defer { lock.unlock() }
    return token
  }

  func replace(with next: Secret) {
    lock.lock()
    defer { lock.unlock() }
    token = next
  }
}

/// The hub's answer about the pass of a ring (`call-live/<callId>`).
enum PassOutcome: Equatable {
  case pass(CallPass)
  /// The hub does not know the call: it is over.
  case unknown
  /// The phone's credential may not ask.
  case scope
  /// The person may not view the camera any more.
  case noAccess
  case unreachable
  case malformed

  var word: String {
    switch self {
    case .pass: return "pass"
    case .unknown: return "unknown"
    case .scope: return "scope"
    case .noAccess: return "no-access"
    case .unreachable: return "unreachable"
    case .malformed: return "malformed"
    }
  }

  /// `asked`: the address the question went to, which has just answered: it is tried first, `hubBase` after it. Both
  /// only when https; a hub with no public endpoint names no `hubBase`.
  static func read(status: Int?, body: Data, camera: Int, asked: URL?) -> PassOutcome {
    let fields = body.count <= HubRequest.bodyMaxBytes ? HubRequest.object(body) : nil
    let reason = fields?["reason"] as? String
    switch status {
    case 200:
      guard let fields, fields["deviceId"] as? Int == camera, let token = fields["token"] as? String, !token.isEmpty
      else { return .malformed }
      // `hubBase` is absent from the answer of a hub with no public endpoint.
      let named = (fields["hubBase"] as? String).flatMap(URL.init(string:))
      let usable = [asked, named].compactMap({ $0 }).filter { CarrierRoute.of($0) == .socket }
      guard let address = usable.first else { return .malformed }
      let other = usable.dropFirst().first { $0 != address }
      return .pass(CallPass(address: address, camera: camera, token: Secret(token), other: other))
    case 401: return .scope
    case 403: return reason == "no-access" ? .noAccess : reason == "scope" ? .scope : .unreachable
    case 404: return reason == "unknown" ? .unknown : .unreachable
    default: return .unreachable
    }
  }
}

/// The requests of a call to its hub. A secret is in a header or in a body, never in an address.
enum HubRequest {
  static let bodyMaxBytes = 64 * 1024
  private static let timeout: TimeInterval = 8
  private static let livePlane = ["addonId": "stream-broker", "prefix": "live-ws"]

  /// The way into the hub with `pass`, at `address`. Once `isOver` says so, nothing more is asked. `token`: the one of
  /// the pass as it is when a request is made. `refused`: the hub said no to the token itself.
  static func access(
    _ pass: CallPass, at address: URL? = nil, token: PassToken? = nil, send: @escaping HubSend,
    isOver: @escaping () -> Bool, refused: @escaping () -> Void = {}
  ) -> HubAccess {
    let address = address ?? pass.address
    let token = token ?? PassToken(pass.token)
    let ask = { (request: URLRequest?, answered: @escaping (Int?, Data) -> Void) in
      guard !isOver(), let request else { return answered(nil, Data()) }
      send(request, answered)
    }
    let ticket: HubAccess.Ticket = { answered in
      ask(procedure(address, token.current, "auth.mintSocketTicket", livePlane)) { status, body in
        if status == 401 || status == 403 { refused() }
        answered(result("ticket", status: status, body: body))
      }
    }
    return HubAccess(
      address: address, ticket: ticket,
      channel: { offer, answered in
        ticket { minted in
          guard let minted else { return answered(nil) }
          var input = livePlane
          input["ticket"] = minted.exposed
          input["offer"] = offer.exposed
          ask(procedure(address, token.current, "auth.openMediaChannel", input)) { status, body in
            if status == 401 || status == 403 { refused() }
            answered(result("answer", status: status, body: body))
          }
        }
      },
      talkSession: { camera, renew, answered in
        ask(talk(address: address, camera: camera, token: token.current, renew: renew)) { status, body in
          // Not a 403: that can be a person who may not talk.
          if status == 401 { refused() }
          answered(talkReply(status: status, body: body))
        }
      })
  }

  /// The talk session of `camera`: a new one, or `renew` once more.
  static func talk(address: URL, camera: Int, token: Secret, renew: Secret?) -> URLRequest? {
    guard var request = post(address, "addon/stream-broker/talk/\(camera)/session", token: token) else { return nil }
    if let renew { request.setValue(renew.exposed, forHTTPHeaderField: LiveProtocol.talkSessionHeader) }
    return request
  }

  static func talkReply(status: Int?, body: Data) -> TalkReply {
    let fields = object(body)
    if status == 201, let session = fields?["sid"] as? String { return .granted(Secret(session)) }
    return .refused(status: status, reason: fields?["reason"] as? String)
  }

  static func object(_ body: Data) -> [String: Any]? {
    (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
  }

  /// A mutation of the hub's API, whose values travel inside `json`.
  private static func procedure(_ address: URL, _ token: Secret, _ name: String, _ input: [String: String]) -> URLRequest? {
    guard var request = post(address, "trpc/\(name)", token: token),
      let body = try? JSONSerialization.data(withJSONObject: ["json": input], options: [.sortedKeys])
    else { return nil }
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = body
    return request
  }

  private static func result(_ name: String, status: Int?, body: Data) -> Secret? {
    guard status == 200, let result = object(body)?["result"] as? [String: Any],
      let data = result["data"] as? [String: Any], let value = (data["json"] as? [String: Any])?[name] as? String
    else { return nil }
    return Secret(value)
  }

  private static func post(_ address: URL, _ path: String, token: Secret) -> URLRequest? {
    guard CarrierRoute.of(address) != nil else { return nil }
    let text = address.absoluteString
    guard let url = URL(string: (text.hasSuffix("/") ? text : text + "/") + path) else { return nil }
    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
    request.httpMethod = "POST"
    request.setValue("Bearer \(token.exposed)", forHTTPHeaderField: "Authorization")
    return request
  }
}

/// The requests of a call over the system's HTTP: nothing is kept on the phone, and no redirect is followed, so what a
/// request carries reaches only the address it was made for.
public final class HubSender: NSObject, URLSessionTaskDelegate {
  private lazy var session: URLSession = {
    let settings = URLSessionConfiguration.ephemeral
    settings.httpCookieStorage = nil
    settings.urlCache = nil
    settings.urlCredentialStorage = nil
    return URLSession(configuration: settings, delegate: self, delegateQueue: nil)
  }()

  public func send(_ request: URLRequest, _ answered: @escaping (Int?, Data) -> Void) {
    session.dataTask(with: request) { data, response, _ in
      let body = data.flatMap { $0.count <= HubRequest.bodyMaxBytes ? $0 : nil }
      answered((response as? HTTPURLResponse)?.statusCode, body ?? Data())
    }.resume()
  }

  public func urlSession(
    _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
  ) {
    completionHandler(nil)
  }
}
