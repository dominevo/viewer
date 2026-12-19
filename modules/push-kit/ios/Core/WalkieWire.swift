import Foundation

/// THE hub contract of the household walkie-talkie (planning#1305, contract v1), in one file. Every name the hub
/// chose (procedures, fields, refusal words, socket paths, frame messages, wake keys) is spelled here and nowhere else.
///
/// The published schemas live in `@dominevo/types` (`walkie/walkie-protocol`); `walkie.spec.ts` pins the constants.
///
/// ```
/// tRPC  personalDeviceSelf.walkieTargets({deviceId, installationId})      (query)
///           -> {devices:[{deviceId,name,ownerName,available,reason?:dnd|no-transport}],
///               groups:[{groupId:string,name,memberCount}], dnd}
///       personalDeviceSelf.walkieStart({deviceId, installationId, target:{kind:'device',deviceId}|{kind:'group',groupId}})
///           -> {ok:true, sessionId, sendUrl, codec:'g711-ulaw-8k', frameMs:20, woken, skipped:[{deviceId,reason}]}
///            | {ok:false, refused:'busy'|'unavailable'|'no-target'|'no-transport'}
///       personalDeviceSelf.walkieRelease({deviceId, installationId, sessionId})
///       personalDeviceSelf.setWalkieDnd({deviceId, installationId, dnd})
/// WS    <addon prefix>/walkie/<sid>/send                                 up: binary 160 B frames, text {"t":"end"}
/// WS    <addon prefix>/walkie/<sid>/listen?lt=<listenToken>              down: text {"t":"hello"}, <=150 replay
///                                       frames, live frames, text {"t":"ended","reason":released|idle|max|revoked}
/// ```
/// `<addon prefix>` is `/addon/provider-personal-devices`: the hub returns the full URL (`sendUrl`, `listenUrl`) and it is
/// used exactly as returned; `?lt=<listenToken>` is appended to a listen URL that does not carry it.
///
/// ```
/// auth   Authorization: Bearer <extension credential>
/// timing the first frame within 10 s (attach grace), then no frame for 3 s ends `idle`; at most 60 s (`max`)
/// status a second /send socket is refused HTTP 409 (busy); a listen token the wake did not hand out is 401/403
/// push   {e, n, f}: n = sessionId, e = sealed {v:1, kind:'walkie', sessionId, from:{deviceId,name}, target,
///        listenUrl, listenToken, codec, frameMs, startedAt}
/// ```

// MARK: Vocabulary

/// Who a talk is for.
public enum WalkieTarget: Equatable, Hashable {
  case device(Int)
  /// A group's id is a string on the wire.
  case group(String)
}

/// The numbers of the contract that are not a word: the swift twins of `walkie-protocol.ts`.
public enum WalkieLimits {
  /// The path segment after the addon prefix.
  public static let planePrefix = "walkie"
  /// How long the hub waits for the sender's FIRST frame before the idle rule applies.
  public static let attachMs = 10_000
  public static let idleMs = 3_000
  public static let maxMs = 60_000
  public static let replayMaxFrames = 150
}

/// Why a session ended, as the hub's `ended` message words it.
public enum WalkieEndReason: Equatable {
  case released
  case idle
  case max
  /// The device (or its right to the floor) was removed: the session is over for good.
  case revoked
  /// A word this build does not know: treated as the speaker having finished.
  case other(String)

  public init(word: String) {
    switch word {
    case "released": self = .released
    case "idle": self = .idle
    case "max": self = .max
    case "revoked": self = .revoked
    default: self = .other(String(word.prefix(40)))
    }
  }
}

/// Why the hub did not wake one device of a talk.
public enum WalkieSkipReason: Equatable {
  case dnd
  case noTransport
  case rateLimited
  case other(String)

  public init(word: String) {
    switch word {
    case "dnd": self = .dnd
    case "no-transport": self = .noTransport
    case "rate-limited": self = .rateLimited
    default: self = .other(String(word.prefix(40)))
    }
  }
}

/// Why one listed device cannot be talked to right now.
public enum WalkieUnavailableReason: Equatable {
  case dnd
  case noTransport
  case other(String)

  public init(word: String) {
    switch word {
    case "dnd": self = .dnd
    case "no-transport": self = .noTransport
    default: self = .other(String(word.prefix(40)))
    }
  }
}

/// Why the hub (or the call itself) did not give the floor.
public enum WalkieRefusal: Equatable {
  case busy
  case unavailable
  case noTarget
  case noTransport
  /// A word this build does not know.
  case other(String)
}

/// One open talk, as `walkieStart` answered it.
public struct WalkieSession: Equatable {
  public let sessionId: String
  public let sendURL: URL
  /// How many devices the hub woke for this talk; nil when it did not say.
  public let woken: Int?
  /// The devices of the target the hub could not reach, each with its reason.
  public let skipped: [WalkieSkipped]

  public init(sessionId: String, sendURL: URL, woken: Int? = nil, skipped: [WalkieSkipped] = []) {
    self.sessionId = sessionId
    self.sendURL = sendURL
    self.woken = woken
    self.skipped = skipped
  }
}

/// A device of the target that was not woken, and why (`dnd`, `no-transport`, `rate-limited`).
public struct WalkieSkipped: Equatable {
  public let deviceId: Int
  public let reason: WalkieSkipReason

  public init(deviceId: Int, reason: WalkieSkipReason) {
    self.deviceId = deviceId
    self.reason = reason
  }
}

public enum WalkieStart: Equatable {
  case started(WalkieSession)
  case refused(WalkieRefusal)
  /// No answer, an error status or an answer this build cannot use (another codec): nothing was opened.
  case failed(String)
}

/// The caller of every walkie procedure: this install's own personal device on the hub.
public struct WalkieIdentity: Equatable {
  public let deviceId: Int
  public let installationId: String

  public init(deviceId: Int, installationId: String) {
    self.deviceId = deviceId
    self.installationId = installationId
  }
}

/// A voice that is coming to this device, from a push.
public struct WalkieIncoming: Equatable {
  public let sessionId: String
  public let speakerName: String?
  public let targetName: String?
  /// The speaker's device: a reply goes to it (`walkieStart` with a device target).
  public let fromDeviceId: Int?
  /// The listen socket, with its token (`lt`) in the query.
  public let listenURL: URL

  public init(
    sessionId: String, speakerName: String? = nil, targetName: String? = nil, fromDeviceId: Int? = nil, listenURL: URL
  ) {
    self.sessionId = sessionId
    self.speakerName = speakerName
    self.targetName = targetName
    self.fromDeviceId = fromDeviceId
    self.listenURL = listenURL
  }
}

/// One line of the target list.
public struct WalkieTargetEntry: Equatable, Identifiable {
  public let target: WalkieTarget
  public let name: String
  /// A device's owner (a group has none).
  public let ownerName: String?
  /// False for a device that is in do-not-disturb or has no transport: shown, not selectable.
  public let available: Bool
  /// Why a device is not available, when the hub said.
  public let reason: WalkieUnavailableReason?

  public init(
    target: WalkieTarget, name: String, ownerName: String? = nil, available: Bool = true,
    reason: WalkieUnavailableReason? = nil
  ) {
    self.target = target
    self.name = name
    self.ownerName = ownerName
    self.available = available
    self.reason = reason
  }

  public var id: WalkieTarget { target }
}

/// What `walkieTargets` answered: the rows, and this device's own do-not-disturb as the hub holds it.
public struct WalkieTargets: Equatable {
  public let entries: [WalkieTargetEntry]
  /// nil when the answer did not carry it: an unanswered flag never overwrites the local one.
  public let dnd: Bool?

  public init(entries: [WalkieTargetEntry], dnd: Bool?) {
    self.entries = entries
    self.dnd = dnd
  }
}

public enum WalkieListenMessage: Equatable {
  case frames(Data)
  case ended(reason: WalkieEndReason)
  case ignored
}

public enum WalkieWakeInvalid: String, Equatable {
  case notAWake = "not-a-walkie-push"
  case decryptionFailed = "decryption-failed"
  case malformed = "malformed"
  case unsupportedVersion = "unsupported-version"
}

public enum WalkieWakeParsed: Equatable {
  case voice(WalkieIncoming)
  case invalid(WalkieWakeInvalid)
}

// MARK: Transport seam

/// One tRPC call, platform neutral: each platform adds its own authority (the phone its stored credential, the watch its
/// paired one) and its own address, through `WalkieWire.urlRequest`.
public struct WalkieCall: Equatable {
  public enum Kind: Equatable { case query, mutation }

  public let kind: Kind
  public let procedure: String
  /// The input object as JSON (without the tRPC envelope).
  public let input: Data

  public init(kind: Kind, procedure: String, input: Data) {
    self.kind = kind
    self.procedure = procedure
    self.input = input
  }
}

/// `status` 0 means no answer. `hub` is the address that answered: the relative socket addresses resolve against it.
public struct WalkieReply: Equatable {
  public let status: Int
  public let data: Data
  public let hub: URL?

  public init(status: Int, data: Data = Data(), hub: URL? = nil) {
    self.status = status
    self.data = data
    self.hub = hub
  }
}

public protocol WalkieTransport {
  func send(_ call: WalkieCall) async -> WalkieReply
}

/// What the engine asks of the hub.
public protocol WalkieHubAPI {
  func start(_ target: WalkieTarget) async -> WalkieStart
  func targets() async -> WalkieTargets?
  func release(sessionId: String) async -> Bool
  func setDoNotDisturb(_ enabled: Bool) async -> Bool
}

// MARK: Wire

public enum WalkieWire {
  public static let codec = "g711-ulaw-8k"
  public static let routerKey = "personalDeviceSelf"
  /// The text message a sender ends with.
  public static let endMessage = #"{"t":"end"}"#
  static let maxIdLength = 128
  static let maxNameLength = 60
  static let maxTargets = 50
  private static let queryAllowed = CharacterSet(
    charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.~")

  // Calls

  // Every procedure is the caller's own personal device: `{ deviceId, installationId }` plus its own fields.

  public static func startCall(_ target: WalkieTarget, as identity: WalkieIdentity) -> WalkieCall {
    let body: [String: Any]
    switch target {
    case .device(let id): body = ["kind": "device", "deviceId": id]
    case .group(let id): body = ["kind": "group", "groupId": id]
    }
    return call(.mutation, "walkieStart", identity, ["target": body])
  }

  public static func targetsCall(as identity: WalkieIdentity) -> WalkieCall { call(.query, "walkieTargets", identity, [:]) }
  public static func releaseCall(sessionId: String, as identity: WalkieIdentity) -> WalkieCall {
    call(.mutation, "walkieRelease", identity, ["sessionId": sessionId])
  }
  public static func dndCall(_ dnd: Bool, as identity: WalkieIdentity) -> WalkieCall {
    call(.mutation, "setWalkieDnd", identity, ["dnd": dnd])
  }

  private static func call(
    _ kind: WalkieCall.Kind, _ procedure: String, _ identity: WalkieIdentity, _ fields: [String: Any]
  ) -> WalkieCall {
    let input = fields.merging(["deviceId": identity.deviceId, "installationId": identity.installationId]) { mine, _ in mine }
    let data = (try? JSONSerialization.data(withJSONObject: input, options: [.sortedKeys])) ?? Data("{}".utf8)
    return WalkieCall(kind: kind, procedure: procedure, input: data)
  }

  /// The URL request of a call against one hub address, the credential in the header only. nil unless the address is
  /// https: a credential never travels in the clear.
  public static func urlRequest(hub: URL, token: String, call: WalkieCall, timeout: TimeInterval = 10) -> URLRequest? {
    guard hub.scheme?.lowercased() == "https", var parts = URLComponents(url: hub, resolvingAgainstBaseURL: false),
      let envelope = try? JSONSerialization.data(
        withJSONObject: ["json": (try? JSONSerialization.jsonObject(with: call.input)) ?? [String: Any]()],
        options: [.sortedKeys])
    else { return nil }
    let prefix = parts.percentEncodedPath.hasSuffix("/") ? String(parts.percentEncodedPath.dropLast()) : parts.percentEncodedPath
    parts.percentEncodedPath = prefix + "/trpc/\(routerKey).\(call.procedure)"
    if call.kind == .query {
      guard let text = String(data: envelope, encoding: .utf8)?.addingPercentEncoding(withAllowedCharacters: queryAllowed)
      else { return nil }
      parts.percentEncodedQuery = "input=" + text
    }
    guard let url = parts.url else { return nil }
    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
    request.httpMethod = call.kind == .query ? "GET" : "POST"
    request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
    if call.kind == .mutation {
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
      request.httpBody = envelope
    }
    return request
  }

  /// The status the hub meant: a tRPC error carries its own `httpStatus`, and a proxy may deliver it with HTTP 200.
  public static func effectiveStatus(_ status: Int, data: Data) -> Int {
    guard let root = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
      let error = root["error"] as? [String: Any], let json = error["json"] as? [String: Any],
      let details = json["data"] as? [String: Any], let meant = (details["httpStatus"] as? NSNumber)?.intValue,
      meant >= 400
    else { return status }
    return meant
  }

  /// `result.data.json` of a tRPC answer.
  static func payload(_ data: Data) -> Any? {
    guard let root = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
      let result = root["result"] as? [String: Any], let inner = result["data"] as? [String: Any]
    else { return nil }
    return inner["json"]
  }

  // Answers

  public static func decodeStart(_ reply: WalkieReply) -> WalkieStart {
    guard reply.status != 0 else { return .failed("unreachable") }
    let status = effectiveStatus(reply.status, data: reply.data)
    guard (200..<300).contains(status) else { return .failed("status \(status)") }
    guard let raw = payload(reply.data) as? [String: Any] else { return .failed("unreadable answer") }
    guard raw["ok"] as? Bool == true else {
      guard let word = raw["refused"] as? String, !word.isEmpty else { return .failed("not ok, no reason") }
      return .refused(refusal(word))
    }
    guard let sessionId = raw["sessionId"] as? String, isUsableId(sessionId) else { return .failed("no session id") }
    guard raw["codec"] as? String == codec else { return .failed("codec \(String(describing: raw["codec"]))") }
    guard let hub = reply.hub, let send = (raw["sendUrl"] as? String).flatMap({ socketURL($0, hub: hub) })
    else { return .failed("no usable send url") }
    let skipped: [WalkieSkipped] = ((raw["skipped"] as? [Any]) ?? []).compactMap { item in
      guard let entry = item as? [String: Any], let id = (entry["deviceId"] as? NSNumber)?.intValue else { return nil }
      return WalkieSkipped(deviceId: id, reason: WalkieSkipReason(word: (entry["reason"] as? String) ?? "unknown"))
    }
    return .started(
      WalkieSession(sessionId: sessionId, sendURL: send, woken: (raw["woken"] as? NSNumber)?.intValue, skipped: skipped))
  }

  public static func refusal(_ word: String) -> WalkieRefusal {
    switch word {
    case "busy": return .busy
    case "unavailable": return .unavailable
    case "no-target": return .noTarget
    case "no-transport": return .noTransport
    default: return .other(String(word.prefix(40)))
    }
  }

  /// A socket address the hub named: absolute (`wss`, or `https` read as `wss`) or a path on the hub that answered.
  /// Anything in the clear is refused: the credential rides on it.
  static func socketURL(_ text: String, hub: URL) -> URL? {
    guard hub.scheme?.lowercased() == "https" else { return nil }
    if text.hasPrefix("/"), var parts = URLComponents(url: hub, resolvingAgainstBaseURL: false) {
      let relative = URLComponents(string: text)
      parts.scheme = "wss"
      let prefix = parts.percentEncodedPath.hasSuffix("/") ? String(parts.percentEncodedPath.dropLast()) : parts.percentEncodedPath
      parts.percentEncodedPath = prefix + (relative?.percentEncodedPath ?? "")
      parts.percentEncodedQuery = relative?.percentEncodedQuery
      return parts.url
    }
    guard var parts = URLComponents(string: text), let scheme = parts.scheme?.lowercased(), parts.host != nil,
      scheme == "wss" || scheme == "https"
    else { return nil }
    parts.scheme = "wss"
    return parts.url
  }

  public static func decodeTargets(_ reply: WalkieReply) -> WalkieTargets? {
    let status = effectiveStatus(reply.status, data: reply.data)
    guard (200..<300).contains(status), reply.status != 0, let body = payload(reply.data) else { return nil }
    // `{ devices: [{ deviceId, name, ownerName, available, reason? }], groups: [{ groupId, name, memberCount }], dnd }`
    guard let raw = body as? [String: Any], raw["devices"] is [Any] || raw["groups"] is [Any] else { return nil }
    let devices: [WalkieTargetEntry] = ((raw["devices"] as? [Any]) ?? []).compactMap { item in
      guard let device = item as? [String: Any], let id = (device["deviceId"] as? NSNumber)?.intValue,
        let name = cleanName(device["name"])
      else { return nil }
      return WalkieTargetEntry(
        target: .device(id), name: name, ownerName: cleanName(device["ownerName"]),
        available: (device["available"] as? Bool) ?? false,
        reason: (device["reason"] as? String).map(WalkieUnavailableReason.init(word:)))
    }
    let groups: [WalkieTargetEntry] = ((raw["groups"] as? [Any]) ?? []).compactMap { item in
      guard let group = item as? [String: Any], let id = group["groupId"] as? String, isUsableId(id),
        let name = cleanName(group["name"])
      else { return nil }
      return WalkieTargetEntry(target: .group(id), name: name)
    }
    return WalkieTargets(entries: Array((groups + devices).prefix(maxTargets)), dnd: raw["dnd"] as? Bool)
  }

  // The push

  /// The wake a push carries. `decrypt` opens the sealed `e` (the key is the one the hub sealed it for: the phone's, or
  /// the watch's own). Never throws: a push the platform must report as a call (the watch) still needs a verdict.
  public static func parseWake(userInfo: [AnyHashable: Any], decrypt: (String) throws -> Data) -> WalkieWakeParsed {
    let root = userInfo.reduce(into: [String: Any]()) { result, pair in
      if let key = pair.key as? String { result[key] = pair.value }
    }
    guard let sealed = (root["e"] as? String) ?? (root["enc"] as? String), !sealed.isEmpty else { return .invalid(.notAWake) }
    guard let plain = try? decrypt(sealed) else { return .invalid(.decryptionFailed) }
    guard let wake = (try? JSONSerialization.jsonObject(with: plain)) as? [String: Any] else { return .invalid(.malformed) }
    guard (wake["v"] as? NSNumber)?.intValue == 1 else { return .invalid(.unsupportedVersion) }
    guard wake["kind"] as? String == "walkie", let sessionId = wake["sessionId"] as? String, isUsableId(sessionId),
      wake["codec"] as? String == codec, let text = wake["listenUrl"] as? String,
      let listen = listenURL(text, token: wake["listenToken"] as? String)
    else { return .invalid(.malformed) }
    // `n` is the session id in the clear; a push whose two copies differ is not trusted.
    if let outside = root["n"] as? String, outside != sessionId { return .invalid(.malformed) }
    return .voice(
      WalkieIncoming(
        sessionId: sessionId, speakerName: cleanName((wake["from"] as? [String: Any])?["name"]),
        targetName: cleanName((wake["target"] as? [String: Any])?["name"]),
        fromDeviceId: ((wake["from"] as? [String: Any])?["deviceId"] as? NSNumber)?.intValue, listenURL: listen))
  }

  /// The listen address of a wake, with the token in `lt` when the address does not carry it already.
  static func listenURL(_ text: String, token: String?) -> URL? {
    guard var parts = URLComponents(string: text), let scheme = parts.scheme?.lowercased(), parts.host != nil,
      scheme == "wss" || scheme == "https"
    else { return nil }
    parts.scheme = "wss"
    var items = parts.queryItems ?? []
    if !items.contains(where: { $0.name == "lt" }) {
      guard let token, !token.isEmpty else { return nil }
      items.append(URLQueryItem(name: "lt", value: token))
    }
    parts.queryItems = items
    return parts.url
  }

  // The listen socket

  public static func decodeListen(text: String) -> WalkieListenMessage {
    guard let data = text.data(using: .utf8), let raw = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    else { return .ignored }
    return raw["t"] as? String == "ended" ? .ended(reason: WalkieEndReason(word: (raw["reason"] as? String) ?? "unknown")) : .ignored
  }

  public static func decodeListen(binary: Data) -> WalkieListenMessage { binary.isEmpty ? .ignored : .frames(binary) }

  static func isUsableId(_ id: String) -> Bool {
    !id.isEmpty && id.count <= maxIdLength
      && id.unicodeScalars.allSatisfy { CharacterSet.alphanumerics.contains($0) || "-_:.".unicodeScalars.contains($0) }
  }

  private static func cleanName(_ value: Any?) -> String? {
    guard let text = (value as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else { return nil }
    return String(text.prefix(maxNameLength))
  }
}

// MARK: The client over a transport

/// The hub client: wire in, transport out. The same type serves the phone and the watch; only the transport differs.
public struct WalkieHub: WalkieHubAPI {
  private let transport: WalkieTransport
  private let identity: () async -> WalkieIdentity?

  /// `identity` is the caller's own personal device; nil (not registered yet) refuses every call, visibly.
  public init(transport: WalkieTransport, identity: @escaping () async -> WalkieIdentity?) {
    self.transport = transport
    self.identity = identity
  }

  public func start(_ target: WalkieTarget) async -> WalkieStart {
    guard let who = await identity() else { return .failed("no registered device") }
    return WalkieWire.decodeStart(await transport.send(WalkieWire.startCall(target, as: who)))
  }

  public func targets() async -> WalkieTargets? {
    guard let who = await identity() else { return nil }
    return WalkieWire.decodeTargets(await transport.send(WalkieWire.targetsCall(as: who)))
  }

  public func release(sessionId: String) async -> Bool {
    guard let who = await identity() else { return false }
    return await succeeded(WalkieWire.releaseCall(sessionId: sessionId, as: who))
  }

  public func setDoNotDisturb(_ enabled: Bool) async -> Bool {
    guard let who = await identity() else { return false }
    return await succeeded(WalkieWire.dndCall(enabled, as: who))
  }

  private func succeeded(_ call: WalkieCall) async -> Bool {
    let reply = await transport.send(call)
    return reply.status != 0 && (200..<300).contains(WalkieWire.effectiveStatus(reply.status, data: reply.data))
  }
}
