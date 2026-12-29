import Foundation

// The reads behind the widgets that draw the weather: two GETs with the device credential, the last good answer of each kept
// per server. Nothing here logs a host, a token or a place.

/// What one read came to.
enum WeatherReply {
  /// The forecast and the JSON it was read from (what the cache keeps).
  case forecast(WeatherForecast, raw: [String: Any])
  case places([WeatherPlaceInfo], raw: [[String: Any]])
  /// The hub's own answer: there is no forecast, and an older one is not true any more.
  case none(WeatherProblem)
  /// The hub has none to give this time: an older one stays.
  case unavailable(WeatherProblem)
  /// The person may not read the weather.
  case notAllowed
  case refused(CredentialRefusal)
  case failed(String)
}

public enum WeatherWire {
  static let prefix = "/trpc/weatherForecast."
  public static let timeout: TimeInterval = 10
  /// One question for every widget, so they share one answer: the most days the hub gives, and two days of hours.
  static let days = 16
  static let hours = 48

  private static let queryAllowed = CharacterSet(
    charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.~")

  public static func forecast(placeId: String, credentials: ApiCredentials) -> URLRequest? {
    request("getForecast", ["placeId": placeId, "days": days, "hours": hours], credentials: credentials)
  }

  public static func places(credentials: ApiCredentials) -> URLRequest? { request("listPlaces", [:], credentials: credentials) }

  /// nil for an endpoint that is not https: the bearer never travels in the clear.
  private static func request(_ method: String, _ input: [String: Any], credentials: ApiCredentials) -> URLRequest? {
    guard credentials.endpoint.scheme?.lowercased() == "https",
      let data = try? JSONSerialization.data(withJSONObject: ["json": input], options: [.sortedKeys]),
      let encoded = String(data: data, encoding: .utf8)?.addingPercentEncoding(withAllowedCharacters: queryAllowed)
    else { return nil }
    let text = credentials.endpoint.absoluteString
    let base = text.hasSuffix("/") ? String(text.dropLast()) : text
    guard let url = URL(string: base + prefix + method + "?input=" + encoded) else { return nil }
    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
    request.httpMethod = "GET"
    request.setValue("Bearer \(credentials.token)", forHTTPHeaderField: "Authorization")
    return request
  }

  static func reply(status: Int, body: Data) -> WeatherReply {
    guard (200..<300).contains(status) else {
      let refusal = HubRefusal.of(status: status, body: body)
      if let action = refusal.slotAction { return .refused(action) }
      switch refusal {
      case .gone: return .unavailable(.oldHub)
      case .credential("scope"), .failed(403, _): return .notAllowed
      default: return .failed(refusal.logReason)
      }
    }
    guard let root = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any],
      let result = root["result"] as? [String: Any], let data = result["data"] as? [String: Any], let json = data["json"]
    else { return .failed("body") }
    if let list = json as? [[String: Any]] { return .places(places(raw: list), raw: list) }
    guard let answer = json as? [String: Any] else { return .failed("shape") }
    switch answer["state"] as? String {
    case "ready": return forecast(raw: answer).map { .forecast($0, raw: answer) } ?? .failed("shape")
    case "home-not-set": return .none(.homeNotSet)
    case "place-removed": return .none(.placeRemoved)
    case "unavailable":
      switch answer["reason"] as? String {
      case "place-not-found": return .none(.placeRemoved)
      case "home-position-unread": return .unavailable(.homeUnread)
      default: return .unavailable(.noForecast)
      }
    default: return .failed("shape")
    }
  }

  static func places(raw: [[String: Any]]) -> [WeatherPlaceInfo] {
    raw.compactMap { place in (place["id"] as? String).map { WeatherPlaceInfo(id: $0, name: place["name"] as? String) } }
  }

  private struct Answer: Decodable {
    struct Place: Decodable {
      let id: String
      let name: String?
      let timeZone: String?
    }
    struct Now: Decodable {
      let atMs: Double
      let condition: WeatherCondition
      let isDay: Bool?
      let temperature: Double?
    }
    struct Hour: Decodable {
      let startMs: Double
      let condition: WeatherCondition
      let isDay: Bool?
      let temperature: Double?
    }
    struct Day: Decodable {
      let date: String
      let condition: WeatherCondition
      let temperatureMax: Double?
      let temperatureMin: Double?
    }
    struct Forecast: Decodable {
      let current: Now?
      let hourly: [Hour]?
      let daily: [Day]?
    }
    let place: Place
    let fetchedAtMs: Double
    let forecast: Forecast
  }

  /// The forecast in the JSON the hub sent (or the cache kept). A moment the source gives no daylight for is drawn as day.
  static func forecast(raw: [String: Any]) -> WeatherForecast? {
    guard let data = try? JSONSerialization.data(withJSONObject: raw), let answer = try? JSONDecoder().decode(Answer.self, from: data)
    else { return nil }
    func date(_ ms: Double) -> Date { Date(timeIntervalSince1970: ms / 1000) }
    func known(_ temperature: Double?) -> Double? { temperature.flatMap { $0.magnitude <= WeatherText.extreme ? $0 : nil } }
    let forecast = answer.forecast
    return WeatherForecast(
      placeId: answer.place.id, placeName: answer.place.name, timeZone: answer.place.timeZone, fetchedAt: date(answer.fetchedAtMs),
      current: forecast.current.map {
        (date($0.atMs), WeatherReadingNow(condition: $0.condition, isDay: $0.isDay ?? true, temperature: known($0.temperature)))
      },
      hours: (forecast.hourly ?? []).map {
        WeatherHour(start: date($0.startMs), condition: $0.condition, isDay: $0.isDay ?? true, temperature: known($0.temperature))
      },
      days: (forecast.daily ?? []).map {
        WeatherDay(date: $0.date, condition: $0.condition, high: known($0.temperatureMax), low: known($0.temperatureMin))
      })
  }
}

/// The last good forecast of each place, and the last list of places, per server, in the App Group container. Purged with the
/// server's other caches (`SlotCacheFiles.all`).
public struct WeatherCache {
  /// How long an answer nobody renewed is worth showing.
  static let retention: TimeInterval = 48 * 3600
  private static let placesKey = "places"
  private let file: SlotSectionFile

  public init(directory: URL) { file = SlotSectionFile(directory: directory, fileName: SlotCacheFiles.weather) }

  public static func appGroup(bundle: Bundle = .main) -> WeatherCache? {
    guard let group = bundle.object(forInfoDictionaryKey: PushKitConfig.Key.appGroup) as? String else { return nil }
    return SlotCaches.directory(appGroup: group).map(WeatherCache.init(directory:))
  }

  private static func key(_ placeId: String) -> String { "place:" + placeId }

  public func load(slot: String, placeId: String, now: Date = Date()) -> (forecast: WeatherForecast, readAt: Date)? {
    guard let entry = file.read()[slot]?[Self.key(placeId)], let stamp = entry[SlotSectionFile.stampKey] as? Double,
      now.timeIntervalSince1970 - stamp <= Self.retention, let forecast = WeatherWire.forecast(raw: entry)
    else { return nil }
    return (forecast, Date(timeIntervalSince1970: stamp))
  }

  func places(slot: String) -> [WeatherPlaceInfo]? {
    (file.read()[slot]?[Self.placesKey]?["list"] as? [[String: Any]]).map(WeatherWire.places(raw:))
  }

  func save(slot: String, placeId: String, raw: [String: Any], readAt: Date, now: Date, log: PushKitLog?) {
    save(slot: slot, entries: [Self.key(placeId): raw], readAt: readAt, now: now, log: log)
  }

  func save(slot: String, places: [[String: Any]], readAt: Date, now: Date, log: PushKitLog?) {
    save(slot: slot, entries: [Self.placesKey: ["list": places]], readAt: readAt, now: now, log: log)
  }

  func forget(slot: String, placeId: String, now: Date, log: PushKitLog?) {
    save(slot: slot, entries: [:], removed: [Self.key(placeId)], readAt: nil, now: now, log: log)
  }

  func forgetAll(slot: String, now: Date, log: PushKitLog?) {
    save(slot: slot, entries: [:], removed: Set((file.read()[slot] ?? [:]).keys), readAt: nil, now: now, log: log)
  }

  private func save(slot: String, entries: [String: [String: Any]], removed: Set<String> = [], readAt: Date?, now: Date, log: PushKitLog?) {
    file.save(
      slot: slot, entries: entries, removed: removed, readAt: readAt, now: now, retention: Self.retention, what: "weather", count: "answers",
      log: log)
  }
}

/// The read behind every widget that draws the weather.
public struct WeatherReader {
  /// An answer this young is used again: several widgets ask for the same place.
  public static let freshFor: TimeInterval = 10 * 60

  private let credentials: ApiCredentials?
  private let slot: String?
  private let http: HTTPSending
  private let cache: WeatherCache?
  private let onCredentialRefused: CredentialRefusedHandler?
  private let log: PushKitLog?

  public init(
    credentials: ApiCredentials?, slot: String?, http: HTTPSending = URLSessionHTTP(), cache: WeatherCache?,
    onCredentialRefused: CredentialRefusedHandler? = nil, log: PushKitLog? = nil
  ) {
    self.credentials = credentials
    self.slot = slot
    self.http = http
    self.cache = cache
    self.onCredentialRefused = onCredentialRefused
    self.log = log
  }

  /// `cachedOnly`: somebody just tapped an arrow, so what is kept is drawn at once and the hub is not asked.
  public func read(placeId: String, cachedOnly: Bool = false, now: Date = Date()) async -> WeatherReading {
    guard let slot else { return .problem(.signedOut) }
    let held = cache?.load(slot: slot, placeId: placeId, now: now)
    func kept(or problem: WeatherProblem) -> WeatherReading { held.map { .forecast($0.forecast) } ?? .problem(problem) }
    // A credential that ran out is renewed by the app: until then the last forecast stays. Signing out removed it.
    guard let credentials else { return kept(or: .signedOut) }
    if let held, now.timeIntervalSince(held.readAt) < Self.freshFor { return .forecast(held.forecast) }
    if cachedOnly { return kept(or: .noAnswer) }
    switch await ask(WeatherWire.forecast(placeId: placeId, credentials: credentials), credentials: credentials) {
    case .forecast(let forecast, let raw):
      cache?.save(slot: slot, placeId: placeId, raw: raw, readAt: credentials.loadedAt, now: now, log: log)
      return .forecast(forecast)
    case .none(let why):
      cache?.forget(slot: slot, placeId: placeId, now: now, log: log)
      return .problem(why)
    case .notAllowed:
      cache?.forgetAll(slot: slot, now: now, log: log)
      return .problem(.notAllowed)
    case .refused(.revoked):
      cache?.forgetAll(slot: slot, now: now, log: log)
      return .problem(.signedOut)
    case .refused: return kept(or: .signedOut)
    case .unavailable(let why): return kept(or: why)
    case .failed, .places: return kept(or: .noAnswer)
    }
  }

  /// The places the person may pick, the home first; the last list when the hub does not answer, nil when none was ever read.
  public func places(now: Date = Date()) async -> [WeatherPlaceInfo]? {
    guard let slot else { return nil }
    guard let credentials else { return cache?.places(slot: slot) }
    guard case .places(let places, let raw) = await ask(WeatherWire.places(credentials: credentials), credentials: credentials) else {
      return cache?.places(slot: slot)
    }
    cache?.save(slot: slot, places: raw, readAt: credentials.loadedAt, now: now, log: log)
    return places
  }

  /// The places a widget's settings already name: the kept list when it holds them all, so drawing a widget asks nothing more.
  public func places(naming ids: [String], now: Date = Date()) async -> [WeatherPlaceInfo]? {
    if let slot, let kept = cache?.places(slot: slot), Set(ids).isSubset(of: kept.map(\.id)) { return kept }
    return await places(now: now)
  }

  private func ask(_ request: URLRequest?, credentials: ApiCredentials) async -> WeatherReply {
    guard let request else { return .failed("request") }
    guard let response = try? await http.exchange(request) else {
      log?.warning("weather read failed", ["reason": "transport"])
      return .failed("transport")
    }
    if !(200..<300).contains(response.status) {
      HubRefusal.of(status: response.status, body: response.body).reportRefusal(token: credentials.token, to: onCredentialRefused)
    }
    let reply = WeatherWire.reply(status: response.status, body: response.body)
    if case .failed(let reason) = reply { log?.warning("weather read failed", ["reason": reason]) }
    return reply
  }
}
