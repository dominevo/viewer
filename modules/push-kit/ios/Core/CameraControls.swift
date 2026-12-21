import Foundation

/// The hub's `cameraControls` calls (`list`, `run`) as the expanded notification makes them: tRPC over HTTP
/// on the hub origin, the share-view token as the bearer. The input rides in superjson's `{"json": …}`
/// envelope, a query as GET `?input=`, a mutation as a POST body.
public enum CameraControls {
  public struct ActionEntry: Codable, Equatable {
    public let actionID: String
    public let name: String
    public let needsInput: Bool
  }

  public struct Control: Codable, Equatable {
    public let kind: String
    public let actionID: String
    public let label: String
  }

  public struct DeviceEntry: Codable, Equatable {
    public let deviceID: Int
    public let name: String
    public let family: String
    /// The hub's resolved icon (an icon-catalog key), nil from a hub that does not send one.
    public let iconKey: String?
    /// nil = unknown: the hub could not read it, never "off".
    public let state: String?
    public let control: Control?
    public let confirm: Bool
  }

  public enum Entry: Codable, Equatable {
    case action(ActionEntry)
    case device(DeviceEntry)
  }

  public enum Target: Equatable {
    case action(id: String)
    case device(id: Int, control: String)
  }

  public enum Refusal: String, Equatable {
    case notLinked = "not-linked"
    case noAccess = "no-access"
    case unavailable
  }

  public enum RunResult: Equatable {
    case ok
    case refused(Refusal)
  }

  /// Why a call gave nothing. `unauthorized` is the token: expired, revoked or out of scope.
  public enum Failure: Error, Equatable {
    case unauthorized
    case unavailable
  }

  // MARK: wire

  private struct Envelope<Payload: Decodable>: Decodable {
    struct Result: Decodable {
      struct Data: Decodable { let json: Payload }
      let data: Data
    }
    let result: Result
  }

  /// One element of an array that may not decode (an entry kind this build does not know).
  private struct Lossy<Wrapped: Decodable>: Decodable {
    let value: Wrapped?
    init(from decoder: Decoder) throws { value = try? Wrapped(from: decoder) }
  }

  private struct WireEntry: Decodable {
    struct State: Decodable {
      let known: Bool
      let value: String?
    }
    struct WireControl: Decodable {
      let kind: String
      let actionId: String
      let label: String
    }
    let kind: String
    let actionId: String?
    let name: String?
    let needsInput: Bool?
    let deviceId: Int?
    let family: String?
    let ik: String?
    let state: State?
    let control: WireControl?
    let confirm: Bool?

    var entry: Entry? {
      switch kind {
      case "action":
        guard let actionId, let name else { return nil }
        return .action(ActionEntry(actionID: actionId, name: name, needsInput: needsInput ?? true))
      case "device":
        guard let deviceId, let name, let family else { return nil }
        let value = state.flatMap { $0.known ? $0.value : nil }
        return .device(
          DeviceEntry(
            deviceID: deviceId, name: name, family: family, iconKey: ik, state: value,
            control: control.map { Control(kind: $0.kind, actionID: $0.actionId, label: $0.label) },
            // A confirm flag the hub forgot is the safe reading.
            confirm: confirm ?? true))
      default:
        return nil
      }
    }
  }

  private struct ListPayload: Decodable { let entries: [Lossy<WireEntry>] }
  private struct RunPayload: Decodable {
    let status: String
    let reason: String?
  }

  /// The entries of a `list` answer, unknown kinds dropped; nil when the body is not a list answer at all.
  public static func parseList(_ body: Data) -> [Entry]? {
    guard let payload = try? JSONDecoder().decode(Envelope<ListPayload>.self, from: body).result.data.json
    else { return nil }
    return payload.entries.compactMap { $0.value?.entry }
  }

  /// The read-only `GET controls/<dlv>` answer: the camera, the chips as a list answer shapes them, and when the hub
  /// read them. Plain JSON (no tRPC envelope); `listedAt` is epoch milliseconds.
  public struct Preview: Equatable {
    public let deviceID: Int
    public let entries: [Entry]
    public let listedAt: Date
  }

  private struct PreviewPayload: Decodable {
    let deviceId: Int
    let items: [Lossy<WireEntry>]
    let listedAt: Double
  }

  public static func parsePreview(_ body: Data) -> Preview? {
    guard let payload = try? JSONDecoder().decode(PreviewPayload.self, from: body) else { return nil }
    return Preview(
      deviceID: payload.deviceId, entries: payload.items.compactMap { $0.value?.entry },
      listedAt: Date(timeIntervalSince1970: payload.listedAt / 1000))
  }

  /// nil when the body is not a run answer. An unknown refusal reason reads as `unavailable`.
  public static func parseRun(_ body: Data) -> RunResult? {
    guard let payload = try? JSONDecoder().decode(Envelope<RunPayload>.self, from: body).result.data.json
    else { return nil }
    switch payload.status {
    case "ok": return .ok
    case "refused": return .refused(payload.reason.flatMap(Refusal.init(rawValue:)) ?? .unavailable)
    default: return nil
    }
  }

  // MARK: requests

  public static let timeout: TimeInterval = 8

  private static func procedureURL(_ pass: LivePass, _ name: String) -> String {
    var base = pass.hubBase.absoluteString
    while base.hasSuffix("/") { base.removeLast() }
    return "\(base)/trpc/cameraControls.\(name)"
  }

  private static func envelope(_ input: [String: Any]) -> Data {
    (try? JSONSerialization.data(withJSONObject: ["json": input], options: [.sortedKeys])) ?? Data()
  }

  public static func listRequest(_ pass: LivePass) -> URLRequest? {
    let input = String(decoding: envelope(["deviceId": pass.deviceID]), as: UTF8.self)
    guard let query = input.addingPercentEncoding(withAllowedCharacters: queryAllowed),
      let url = URL(string: procedureURL(pass, "list") + "?input=" + query)
    else { return nil }
    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
    request.httpMethod = "GET"
    request.setValue("Bearer \(pass.shareToken)", forHTTPHeaderField: "Authorization")
    return request
  }

  public static func runRequest(_ pass: LivePass, target: Target) -> URLRequest? {
    let wire: [String: Any]
    switch target {
    case .action(let id): wire = ["kind": "action", "actionId": id]
    case .device(let id, let control): wire = ["kind": "device", "deviceId": id, "control": control]
    }
    guard let url = URL(string: procedureURL(pass, "run")) else { return nil }
    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
    request.httpMethod = "POST"
    request.setValue("Bearer \(pass.shareToken)", forHTTPHeaderField: "Authorization")
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = envelope(["deviceId": pass.deviceID, "target": wire])
    return request
  }

  private static let queryAllowed = CharacterSet(
    charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()")

  // MARK: transport

  public protocol Transport {
    func send(_ request: URLRequest, completion: @escaping (LiveGrant.Response) -> Void)
  }

  /// 401 and 403 are the token; everything else that is not a 200 is "not now".
  public static func failure(for response: LiveGrant.Response) -> Failure? {
    guard let status = response.status else { return .unavailable }
    if status == 200 { return nil }
    return status == 401 || status == 403 ? .unauthorized : .unavailable
  }

  public static func list(
    _ pass: LivePass, transport: Transport, completion: @escaping (Result<[Entry], Failure>) -> Void
  ) {
    guard let request = listRequest(pass) else { return completion(.failure(.unavailable)) }
    transport.send(request) { response in
      if let failure = failure(for: response) { return completion(.failure(failure)) }
      if let entries = parseList(response.body) { completion(.success(entries)) } else { completion(.failure(.unavailable)) }
    }
  }

  public static func run(
    _ pass: LivePass, target: Target, transport: Transport,
    completion: @escaping (Result<RunResult, Failure>) -> Void
  ) {
    guard let request = runRequest(pass, target: target) else { return completion(.failure(.unavailable)) }
    transport.send(request) { response in
      if let failure = failure(for: response) { return completion(.failure(failure)) }
      if let result = parseRun(response.body) { completion(.success(result)) } else { completion(.failure(.unavailable)) }
    }
  }
}

/// `URLSession` transport: no cookies, no cache, no redirect (the bearer must not follow one).
public struct URLSessionControlsTransport: CameraControls.Transport {
  public init() {}

  public func send(_ request: URLRequest, completion: @escaping (LiveGrant.Response) -> Void) {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.timeoutIntervalForRequest = CameraControls.timeout
    configuration.timeoutIntervalForResource = CameraControls.timeout
    let session = URLSession(configuration: configuration, delegate: NoRedirectDelegate(), delegateQueue: nil)
    session.dataTask(with: request) { data, response, _ in
      session.finishTasksAndInvalidate()
      completion(LiveGrant.Response(status: (response as? HTTPURLResponse)?.statusCode, body: data ?? Data()))
    }.resume()
  }
}
