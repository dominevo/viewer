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

  /// The temperatures of a climate or water heater entry (`thermal` on the wire, planning#1524). nil is unknown, never
  /// zero; `target` and `targetRange` are never both set. The unit is the hub's ("°C", "°F").
  public struct Thermal: Codable, Equatable {
    public struct Range: Codable, Equatable {
      public let low: Double
      public let high: Double

      public init(low: Double, high: Double) {
        self.low = low
        self.high = high
      }
    }

    public let current: Double?
    public let target: Double?
    public let targetRange: Range?
    public let unit: String

    public init(current: Double?, target: Double?, targetRange: Range?, unit: String) {
      self.current = current
      self.target = target
      self.targetRange = targetRange
      self.unit = unit
    }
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
    /// The hub's verdict that a locked phone may not drive this device (`guarded` on the wire). A hub or a cached list that
    /// sends none reads as guarded: never less careful than the device is.
    public let guarded: Bool
    /// What a climate or water heater reads and is set to; nil for every other device, from a hub that sends none, while
    /// the device is offline and in a cached list (a reading is state).
    public let thermal: Thermal?

    public init(
      deviceID: Int, name: String, family: String, iconKey: String?, state: String?, control: Control?, confirm: Bool,
      guarded: Bool = true, thermal: Thermal? = nil
    ) {
      self.deviceID = deviceID
      self.name = name
      self.family = family
      self.iconKey = iconKey
      self.state = state
      self.control = control
      self.confirm = confirm
      self.guarded = guarded
      self.thermal = thermal
    }

    public init(from decoder: Decoder) throws {
      let container = try decoder.container(keyedBy: CodingKeys.self)
      self.init(
        deviceID: try container.decode(Int.self, forKey: .deviceID), name: try container.decode(String.self, forKey: .name),
        family: try container.decode(String.self, forKey: .family), iconKey: try container.decodeIfPresent(String.self, forKey: .iconKey),
        state: try container.decodeIfPresent(String.self, forKey: .state),
        control: try container.decodeIfPresent(Control.self, forKey: .control), confirm: try container.decode(Bool.self, forKey: .confirm),
        guarded: try container.decodeIfPresent(Bool.self, forKey: .guarded) ?? true,
        thermal: (try? container.decodeIfPresent(Thermal.self, forKey: .thermal)) ?? nil)
    }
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
    /// The phone was locked when the tap ran, and the hub holds this control to an unlocked phone.
    case phoneLocked = "phone-locked"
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

  /// `thermal` as the hub writes it. Anything that is not the contract (no unit, both a target and a range, a range
  /// upside down, a number sent as text) reads as no field at all: the cell loses its temperature line, never the tile.
  private struct WireThermal: Decodable {
    struct WireRange: Decodable {
      let low: Double
      let high: Double
    }
    static let maxUnitLength = 8
    let current: Double?
    let target: Double?
    let targetRange: WireRange?
    let unit: String

    var thermal: Thermal? {
      let unit = self.unit.trimmingCharacters(in: .whitespacesAndNewlines)
      guard !unit.isEmpty, unit.count <= WireThermal.maxUnitLength, target == nil || targetRange == nil else { return nil }
      if let targetRange, targetRange.low > targetRange.high { return nil }
      return Thermal(
        current: current, target: target, targetRange: targetRange.map { Thermal.Range(low: $0.low, high: $0.high) }, unit: unit)
    }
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
    let guarded: Bool?
    let thermal: Lossy<WireThermal>?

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
            confirm: confirm ?? true,
            // A guard flag the hub forgot is the safe reading too.
            guarded: guarded ?? true, thermal: thermal?.value?.thermal))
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
    /// The hub's hash of the state-free list; nil when the answer carried none (never cached then).
    public let version: String?

    public init(deviceID: Int, entries: [Entry], listedAt: Date, version: String? = nil) {
      self.deviceID = deviceID
      self.entries = entries
      self.listedAt = listedAt
      self.version = version
    }

    /// The same list with every `state` and every temperature dropped: what the cache stores.
    public var stateFree: Preview {
      Preview(
        deviceID: deviceID,
        entries: entries.map { entry in
          guard case .device(let device) = entry else { return entry }
          return .device(
            DeviceEntry(
              deviceID: device.deviceID, name: device.name, family: device.family, iconKey: device.iconKey, state: nil,
              control: device.control, confirm: device.confirm, guarded: device.guarded))
        },
        listedAt: listedAt, version: version)
    }
  }

  private struct PreviewPayload: Decodable {
    let deviceId: Int
    let items: [Lossy<WireEntry>]
    let listedAt: Double
    let version: String?
  }

  public static func parsePreview(_ body: Data) -> Preview? {
    guard let payload = try? JSONDecoder().decode(PreviewPayload.self, from: body) else { return nil }
    return Preview(
      deviceID: payload.deviceId, entries: payload.items.compactMap { $0.value?.entry },
      listedAt: Date(timeIntervalSince1970: payload.listedAt / 1000),
      version: payload.version.flatMap { ControlsGrant.isVersion($0) ? $0 : nil })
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

  /// `<hub>/trpc/cameraControls.run`, on the endpoint the credential belongs to; https only (the bearer never travels
  /// in the clear). The reads go to `GET controls/<dlv>` (`ControlsPreview`); there is no pass.
  private static func runURL(_ credentials: ApiCredentials) -> URL? {
    guard credentials.endpoint.scheme?.lowercased() == "https" else { return nil }
    var base = credentials.endpoint.absoluteString
    while base.hasSuffix("/") { base.removeLast() }
    return URL(string: "\(base)/trpc/cameraControls.run")
  }

  private static func envelope(_ input: [String: Any]) -> Data {
    (try? JSONSerialization.data(withJSONObject: ["json": input], options: [.sortedKeys])) ?? Data()
  }

  /// A run: the device credential as the bearer, the camera the list answered with, the target, and the phone's real
  /// lock state (`unlocked`), sent on every tap so the hub can refuse a guarded control on a locked phone.
  public static func runRequest(
    credentials: ApiCredentials, deviceID: Int, target: Target, unlocked: Bool
  ) -> URLRequest? {
    let wire: [String: Any]
    switch target {
    case .action(let id): wire = ["kind": "action", "actionId": id]
    case .device(let id, let control): wire = ["kind": "device", "deviceId": id, "control": control]
    }
    guard let url = runURL(credentials) else { return nil }
    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
    request.httpMethod = "POST"
    request.setValue("Bearer \(credentials.token)", forHTTPHeaderField: "Authorization")
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = envelope(["deviceId": deviceID, "target": wire, "unlocked": unlocked])
    return request
  }

  // MARK: transport

  public protocol Transport {
    func send(_ request: URLRequest, completion: @escaping (LiveGrant.Response) -> Void)
    /// The same exchange with the caller's own cap on the body: the transfer is cut the moment the body is declared or
    /// received over it, and the answer says so (`overCap`, no body). A transport that cannot cut (a test's) hands the
    /// whole body over, and the caller's own size check still stands.
    func send(_ request: URLRequest, maxBodyBytes: Int, completion: @escaping (LiveGrant.Response) -> Void)
  }

  /// The most a body may be when the caller names no cap: every answer of these routes but a picture is small JSON.
  public static let maxBodyBytes = 256 * 1024

  /// 401 and 403 are the token; everything else that is not a 200 is "not now".
  public static func failure(for response: LiveGrant.Response) -> Failure? {
    guard let status = response.status else { return .unavailable }
    if status == 200 { return nil }
    return status == 401 || status == 403 ? .unauthorized : .unavailable
  }

  /// A run. 401 and 403 are the credential (reported to `onCredentialRefused`); a refusal of the hub's own is a 200.
  public static func run(
    credentials: ApiCredentials, deviceID: Int, target: Target, unlocked: Bool, transport: Transport,
    onCredentialRefused: CredentialRefusedHandler? = nil, completion: @escaping (Result<RunResult, Failure>) -> Void
  ) {
    guard let request = runRequest(credentials: credentials, deviceID: deviceID, target: target, unlocked: unlocked)
    else { return completion(.failure(.unavailable)) }
    transport.send(request) { response in
      if let failure = failure(for: response) {
        if failure == .unauthorized, let status = response.status {
          HubRefusal.of(status: status, body: response.body).reportRefusal(token: credentials.token, to: onCredentialRefused)
        }
        return completion(.failure(failure))
      }
      if let result = parseRun(response.body) { completion(.success(result)) } else { completion(.failure(.unavailable)) }
    }
  }
}

extension CameraControls.Transport {
  public func send(_ request: URLRequest, maxBodyBytes: Int, completion: @escaping (LiveGrant.Response) -> Void) {
    send(request, completion: completion)
  }
}

/// A body received under a cap: it says "stop" the moment the declared length or the bytes received pass the cap, and
/// holds nothing from then on. The transport cuts the transfer on that word, so an oversized answer is never buffered.
public struct CappedBody: Equatable {
  public let limit: Int
  public private(set) var data = Data()
  public private(set) var isOver = false

  public init(limit: Int) { self.limit = max(0, limit) }

  /// The response head: `declared` is the Content-Length, negative when the server named none. False = stop now.
  public mutating func accepts(declaredLength declared: Int64) -> Bool {
    if declared > Int64(limit) { exceed() }
    return !isOver
  }

  /// One chunk of the body. False = stop now.
  public mutating func accepts(_ chunk: Data) -> Bool {
    guard !isOver else { return false }
    if data.count + chunk.count > limit { exceed() } else { data.append(chunk) }
    return !isOver
  }

  private mutating func exceed() {
    isOver = true
    data = Data()
  }
}

/// `URLSession` transport: no cookies, no cache, no redirect (the bearer must not follow one), and no body over the cap:
/// the transfer is cancelled when the declared or received size passes it.
public struct URLSessionControlsTransport: CameraControls.Transport {
  /// Extra URL protocols, first in line: a test serves the answer through one.
  private let protocolClasses: [AnyClass]

  public init() { protocolClasses = [] }
  init(protocolClasses: [AnyClass]) { self.protocolClasses = protocolClasses }

  public func send(_ request: URLRequest, completion: @escaping (LiveGrant.Response) -> Void) {
    send(request, maxBodyBytes: CameraControls.maxBodyBytes, completion: completion)
  }

  public func send(_ request: URLRequest, maxBodyBytes: Int, completion: @escaping (LiveGrant.Response) -> Void) {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.timeoutIntervalForRequest = CameraControls.timeout
    configuration.timeoutIntervalForResource = CameraControls.timeout
    if !protocolClasses.isEmpty { configuration.protocolClasses = protocolClasses + (configuration.protocolClasses ?? []) }
    let session = URLSession(
      configuration: configuration, delegate: CappedBodyDelegate(limit: maxBodyBytes, completion: completion), delegateQueue: nil)
    session.dataTask(with: request).resume()
  }
}

/// Receives one answer chunk by chunk on the session's serial queue and cancels the task on `CappedBody`'s word.
private final class CappedBodyDelegate: NSObject, URLSessionDataDelegate {
  private var body: CappedBody
  private var status: Int?
  private var completion: ((LiveGrant.Response) -> Void)?

  init(limit: Int, completion: @escaping (LiveGrant.Response) -> Void) {
    body = CappedBody(limit: limit)
    self.completion = completion
  }

  func urlSession(
    _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
  ) {
    completionHandler(nil)
  }

  func urlSession(
    _ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
    completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
  ) {
    status = (response as? HTTPURLResponse)?.statusCode
    completionHandler(body.accepts(declaredLength: response.expectedContentLength) ? .allow : .cancel)
  }

  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
    if !body.accepts(data) { dataTask.cancel() }
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    session.finishTasksAndInvalidate()
    let call = completion
    completion = nil
    // A transfer that failed half way has no usable body; one this delegate cut keeps its status and says why.
    let failed = error != nil && !body.isOver
    call?(LiveGrant.Response(status: status, body: failed ? Data() : body.data, overCap: body.isOver))
  }
}
