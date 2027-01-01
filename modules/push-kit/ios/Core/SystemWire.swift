import Foundation

// The reads of the system widgets (planning#1667): four GETs beside `deviceTiles.readValues`, with the same device
// credential. Pure but for the injected transport and cache; nothing here logs a host, a token or a name.

/// One question to the hub.
public struct SystemQuery: Equatable, Sendable {
  public enum Method: String, Sendable {
    case attention = "getDeviceAttention"
    case summary = "getSystemSummary"
    case cluster = "getClusterSummary"
    case recordings = "getRecordingSummary"
  }

  /// Rows asked for where fewer than 30 can be shown, and the most the hub answers.
  public static let shortLimit = 30
  public static let longLimit = 100

  public let method: Method
  public let families: [SystemFamilyKind]
  public let limit: Int?
  public let locale: String?
  /// A battery is low at or below this; nil asks with the hub's own threshold, the one of its notifications.
  public let batteryPercent: Int?

  /// What the hub takes as a threshold: anything else fails the whole read, so it is never sent.
  public static let batteryPercents = 1...99

  init(method: Method, families: [SystemFamilyKind], limit: Int?, locale: String?, batteryPercent: Int? = nil) {
    self.method = method
    self.families = families
    self.limit = limit
    self.locale = locale
    self.batteryPercent = batteryPercent
  }

  /// `batteryPercent` is kept only by a view that lists batteries, and only when the hub takes it.
  public static func of(_ view: SystemView, limit: Int, locale: String, batteryPercent: Int? = nil) -> SystemQuery {
    switch view {
    case .batteries, .consumables, .offline, .attention:
      let percent = batteryPercent.flatMap { view.families.contains(.batteries) && batteryPercents.contains($0) ? $0 : nil }
      return SystemQuery(method: .attention, families: view.families, limit: limit, locale: locale, batteryPercent: percent)
    case .summary, .storage: return SystemQuery(method: .summary, families: [], limit: nil, locale: locale)
    case .cluster: return SystemQuery(method: .cluster, families: [], limit: nil, locale: nil)
    case .recordings: return SystemQuery(method: .recordings, families: [], limit: limit, locale: nil)
    }
  }

  /// The language the hub names items in: the first preferred one when the app has it, English otherwise.
  public static func locale(_ preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    let code = preferredLanguages.first?.lowercased().split(whereSeparator: { $0 == "-" || $0 == "_" }).first.map(String.init)
    return code == "it" ? "it" : "en"
  }

  var input: [String: Any] {
    var input: [String: Any] = [:]
    if !families.isEmpty { input["families"] = families.map(\.rawValue) }
    if let limit { input["limit"] = limit }
    if let locale { input["locale"] = locale }
    if let batteryPercent { input["batteryPercent"] = batteryPercent }
    return input
  }
}

/// What one read came to.
public enum SystemReply {
  /// The answer and the JSON it was read from (what the cache keeps).
  case ok(SystemAnswer, raw: [String: Any])
  /// The hub's own answer to somebody who is not an administrator.
  case notAdmin
  /// The credential was refused; `revoked` means the server's numbers are not this phone's any more.
  case refused(CredentialRefusal)
  /// The hub is older than this read.
  case unsupported
  /// No answer, or one that is not a summary.
  case failed(String)
}

public enum SystemWire {
  public static let prefix = "/trpc/deviceTiles."
  public static let timeout: TimeInterval = 10

  private static let queryAllowed = CharacterSet(
    charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.~")

  /// nil for an endpoint that is not https: the bearer never travels in the clear.
  public static func request(_ query: SystemQuery, credentials: ApiCredentials) -> URLRequest? {
    guard credentials.endpoint.scheme?.lowercased() == "https",
      let data = try? JSONSerialization.data(withJSONObject: ["json": query.input], options: [.sortedKeys]),
      let encoded = String(data: data, encoding: .utf8)?.addingPercentEncoding(withAllowedCharacters: queryAllowed)
    else { return nil }
    let text = credentials.endpoint.absoluteString
    let base = text.hasSuffix("/") ? String(text.dropLast()) : text
    guard let url = URL(string: base + prefix + query.method.rawValue + "?input=" + encoded) else { return nil }
    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
    request.httpMethod = "GET"
    request.setValue("Bearer \(credentials.token)", forHTTPHeaderField: "Authorization")
    return request
  }

  public static func reply(_ method: SystemQuery.Method, status: Int, body: Data) -> SystemReply {
    guard (200..<300).contains(status) else {
      let refusal = HubRefusal.of(status: status, body: body)
      if let action = refusal.slotAction { return .refused(action) }
      return refusal == .gone ? .unsupported : .failed(refusal.logReason)
    }
    guard let root = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any],
      let result = root["result"] as? [String: Any], let data = result["data"] as? [String: Any],
      let json = data["json"] as? [String: Any]
    else { return .failed("body") }
    if json["status"] as? String == "refused" {
      return json["reason"] as? String == "not-admin" ? .notAdmin : .failed("refused")
    }
    return answer(method, raw: json).map { .ok($0, raw: json) } ?? .failed("shape")
  }

  /// The answer in the JSON the hub sent (or the cache kept).
  public static func answer(_ method: SystemQuery.Method, raw: [String: Any]) -> SystemAnswer? {
    guard let data = try? JSONSerialization.data(withJSONObject: raw) else { return nil }
    let decoder = JSONDecoder()
    switch method {
    case .attention: return (try? decoder.decode(SystemAttention.self, from: data)).map(SystemAnswer.attention)
    case .summary: return (try? decoder.decode(SystemSummary.self, from: data)).map(SystemAnswer.summary)
    case .cluster: return (try? decoder.decode(SystemCluster.self, from: data)).map(SystemAnswer.cluster)
    case .recordings: return (try? decoder.decode(SystemRecordings.self, from: data)).map(SystemAnswer.recordings)
    }
  }
}

// MARK: The last answer

/// The last answer of each summary, per server, in the App Group container: what a widget keeps showing, with the time it was
/// checked, when the hub does not answer. Purged with the server's other caches (`SlotCacheFiles.all`).
public struct SystemCache {
  /// How long an answer is worth showing, however old it says it is.
  static let retention: TimeInterval = 7 * 24 * 3600
  private let file: SlotSectionFile

  public init(directory: URL) { file = SlotSectionFile(directory: directory, fileName: SlotCacheFiles.systemWidgets) }

  public static func appGroup(bundle: Bundle = .main) -> SystemCache? {
    guard let group = bundle.object(forInfoDictionaryKey: PushKitConfig.Key.appGroup) as? String else { return nil }
    return SlotCaches.directory(appGroup: group).map(SystemCache.init(directory:))
  }

  /// One entry per summary, per set of families and per battery threshold asked: a list widget never answers for the one that
  /// shows the three families, nor a widget with its own threshold for one with the hub's.
  static func key(_ query: SystemQuery) -> String {
    ([query.method.rawValue] + query.families.map(\.rawValue)).joined(separator: ".") + (query.batteryPercent.map { "@\($0)" } ?? "")
  }

  public func load(slot: String, query: SystemQuery, now: Date = Date()) -> SystemAnswer? {
    guard var entry = file.read()[slot]?[Self.key(query)] else { return nil }
    let stamp = entry.removeValue(forKey: SlotSectionFile.stampKey) as? Double
    if let stamp, now.timeIntervalSince1970 - stamp > Self.retention { return nil }
    return SystemWire.answer(query.method, raw: entry)
  }

  public func save(slot: String, query: SystemQuery, raw: [String: Any], readAt: Date, now: Date = Date(), log: PushKitLog? = nil) {
    file.save(
      slot: slot, entries: [Self.key(query): raw], readAt: readAt, now: now, retention: Self.retention, what: "system widgets",
      count: "answers", log: log)
  }

  /// Forgets the answers an administrator got: this person is not one (any more). The device lists stay.
  public func forgetAdmin(slot: String, now: Date = Date(), log: PushKitLog? = nil) {
    let methods: [SystemQuery.Method] = [.summary, .cluster, .recordings]
    forget(slot: slot, keys: Set(methods.map(\.rawValue)), now: now, log: log)
  }

  public func forgetAll(slot: String, now: Date = Date(), log: PushKitLog? = nil) {
    forget(slot: slot, keys: Set((file.read()[slot] ?? [:]).keys), now: now, log: log)
  }

  private func forget(slot: String, keys: Set<String>, now: Date, log: PushKitLog?) {
    file.save(
      slot: slot, entries: [:], removed: keys, now: now, retention: Self.retention, what: "system widgets", count: "answers", log: log)
  }
}

// MARK: Reading

/// What a widget has to draw from.
public enum SystemReading: Equatable, Sendable {
  /// An answer, current or not: its own dates tell (`SystemAnswer.freshUntil`).
  case answer(SystemAnswer)
  case problem(SystemProblem)
}

/// Why there are no numbers at all.
public enum SystemProblem: String, Equatable, Sendable, CaseIterable {
  case notAdmin
  /// No usable credential for this server.
  case signedOut
  /// The hub is older than this widget.
  case oldHub
  case noAnswer
  /// The widget was made by a newer app.
  case oldApp
}

/// The read behind every system widget of the phone and the watch.
public struct SystemReader {
  private let credentials: ApiCredentials?
  private let slot: String?
  private let http: HTTPSending
  private let cache: SystemCache?
  private let onCredentialRefused: CredentialRefusedHandler?
  private let log: PushKitLog?

  public init(
    credentials: ApiCredentials?, slot: String?, http: HTTPSending = URLSessionHTTP(), cache: SystemCache?,
    onCredentialRefused: CredentialRefusedHandler? = nil, log: PushKitLog? = nil
  ) {
    self.credentials = credentials
    self.slot = slot
    self.http = http
    self.cache = cache
    self.onCredentialRefused = onCredentialRefused
    self.log = log
  }

  /// `everyRow`: the widget turns pages, so it needs the rows a first short answer may have cut. `afterTap`: somebody just
  /// turned the page, so a current answer in the cache is drawn at once and the hub is not asked.
  /// `batteryPercent`: the widget's own threshold for a low battery; nil is the hub's.
  public func read(
    _ view: SystemView, everyRow: Bool, afterTap: Bool = false, locale: String, batteryPercent: Int? = nil, now: Date = Date()
  ) async -> SystemReading {
    guard let slot else { return .problem(.signedOut) }
    let short = SystemQuery.of(view, limit: SystemQuery.shortLimit, locale: locale, batteryPercent: batteryPercent)
    let held = cache?.load(slot: slot, query: short, now: now)
    // A credential that ran out is renewed by the app: until then the last answer stays, with its time. Signing out removed it.
    guard let credentials else { return held.map(SystemReading.answer) ?? .problem(.signedOut) }
    if afterTap, let held, now < held.freshUntil, !(everyRow && held.isCut && Self.rows(held) < SystemQuery.longLimit) { return .answer(held) }

    let wide = everyRow && held.map(Self.rows).map { $0 > SystemQuery.shortLimit } ?? false
    var query = wide ? SystemQuery.of(view, limit: SystemQuery.longLimit, locale: locale, batteryPercent: batteryPercent) : short
    var reply = await ask(query, credentials: credentials)
    if everyRow, !wide, case .ok(let answer, _) = reply, answer.isCut {
      query = SystemQuery.of(view, limit: SystemQuery.longLimit, locale: locale, batteryPercent: batteryPercent)
      let whole = await ask(query, credentials: credentials)
      // A second read that brings nothing leaves the first one: its totals are true and it says how many rows it holds.
      if case .failed = whole {} else { reply = whole }
    }
    switch reply {
    case .ok(let answer, let raw):
      cache?.save(slot: slot, query: query, raw: raw, readAt: credentials.loadedAt, now: now, log: log)
      return .answer(answer)
    case .notAdmin:
      cache?.forgetAdmin(slot: slot, now: now, log: log)
      return .problem(.notAdmin)
    case .refused(.revoked):
      cache?.forgetAll(slot: slot, now: now, log: log)
      return .problem(.signedOut)
    case .refused: return held.map(SystemReading.answer) ?? .problem(.signedOut)
    case .unsupported: return held.map(SystemReading.answer) ?? .problem(.oldHub)
    case .failed: return held.map(SystemReading.answer) ?? .problem(.noAnswer)
    }
  }

  private func ask(_ query: SystemQuery, credentials: ApiCredentials) async -> SystemReply {
    guard let request = SystemWire.request(query, credentials: credentials) else { return .failed("request") }
    guard let response = try? await http.exchange(request) else {
      log?.warning("system widget read failed", ["method": query.method.rawValue, "reason": "transport"])
      return .failed("transport")
    }
    if !(200..<300).contains(response.status) {
      HubRefusal.of(status: response.status, body: response.body).reportRefusal(token: credentials.token, to: onCredentialRefused)
    }
    let reply = SystemWire.reply(query.method, status: response.status, body: response.body)
    if case .failed(let reason) = reply {
      log?.warning("system widget read failed", ["method": query.method.rawValue, "reason": reason])
    }
    return reply
  }

  /// The longest list of the answer.
  private static func rows(_ answer: SystemAnswer) -> Int {
    switch answer {
    case .attention(let answer): return answer.families.values.compactMap { $0.value?.rows.count }.max() ?? 0
    case .recordings(let answer): return answer.cameras.value?.rows.count ?? 0
    case .summary, .cluster: return 0
    }
  }
}
