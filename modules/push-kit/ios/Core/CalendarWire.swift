import Foundation

/// The widget's read of the hub `calendars-read` capability (router key `calendarsRead`, feature `calendars.view`):
/// `listCalendars` and `listEvents` over tRPC GET with the device credential the extensions already hold. The admin
/// `calendars` cap refuses that credential. Built against `calendars-read.cap.ts` (an event is
/// `{ id, calendarId, title, startMs, endMs, allDay?, location? }`, a calendar `{ id, name, color, visible, enabled }`).
/// Pure: no clock, no keychain; the transport is injected.
public enum CalendarWire {
  /// THE one place that names the capability's router key. Which procedures the extension credential may call is the
  /// hub's grant (planning#1364), not this client's: a refusal is an unanswered read, never an empty one.
  public static let capPath = "calendarsRead"
  public static let timeout: TimeInterval = 10
  /// A call spans at most this many days and the hub answers at most this many events (`maxEvents` reached means the
  /// answer may be cut short).
  public static let maxDays = CalendarPeriod.maxFetchDays
  public static let maxEvents = 500
  /// The colour of a calendar the hub gave no valid colour for.
  public static let fallbackColor = "#8E8E93"

  private static let queryAllowed = CharacterSet(
    charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.~")

  public static func procedure(_ method: String) -> String { "/trpc/\(capPath).\(method)" }

  public static func calendarsRequest(credentials: ApiCredentials) -> URLRequest? {
    request(method: "listCalendars", input: nil, credentials: credentials)
  }

  /// nil for a span over `maxDays` or an endpoint that is not https (the bearer never travels in the clear).
  public static func eventsRequest(range: DateInterval, credentials: ApiCredentials, calendar: Calendar) -> URLRequest? {
    let days = calendar.dateComponents([.day], from: range.start, to: range.end).day ?? Int.max
    guard range.duration > 0, days <= maxDays else { return nil }
    let input: [String: Any] = [
      "startMs": Int64(range.start.timeIntervalSince1970 * 1000), "endMs": Int64(range.end.timeIntervalSince1970 * 1000),
    ]
    return request(method: "listEvents", input: input, credentials: credentials)
  }

  private static func request(method: String, input: [String: Any]?, credentials: ApiCredentials) -> URLRequest? {
    guard credentials.endpoint.scheme?.lowercased() == "https" else { return nil }
    let text = credentials.endpoint.absoluteString
    var urlText = (text.hasSuffix("/") ? String(text.dropLast()) : text) + procedure(method)
    if let input {
      guard let data = try? JSONSerialization.data(withJSONObject: ["json": input], options: [.sortedKeys]),
        let encoded = String(data: data, encoding: .utf8)?.addingPercentEncoding(withAllowedCharacters: queryAllowed)
      else { return nil }
      urlText += "?input=" + encoded
    }
    guard let url = URL(string: urlText) else { return nil }
    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
    request.httpMethod = "GET"
    request.setValue("Bearer \(credentials.token)", forHTTPHeaderField: "Authorization")
    return request
  }

  // MARK: Decoding

  /// One row that cannot be read is dropped, never the whole answer.
  private struct Lenient<T: Decodable>: Decodable {
    let value: T?
    init(from decoder: Decoder) throws { value = try? T(from: decoder) }
  }

  private struct Envelope<T: Decodable>: Decodable {
    struct Result: Decodable {
      struct Data: Decodable { let json: [Lenient<T>] }
      let data: Data
    }
    let result: Result
  }

  private struct WireCalendar: Decodable {
    let id: String
    let name: String
    let color: String?
    let visible: Bool?
    let enabled: Bool?
  }

  private struct WireEvent: Decodable {
    let id: String
    let calendarId: String
    let title: String?
    let startMs: Double
    let endMs: Double
    let allDay: Bool?
    let color: String?
  }

  /// nil: the hub did not answer (a non-200 or a body that is not the envelope). An answer with no calendar is `[]`.
  /// A hidden or disabled calendar is listed with `visible: false`: the list is what the cache keeps, and what is drawn is
  /// decided at render time from the current list.
  public static func decodeCalendars(status: Int, body: Data) -> [CalendarInfo]? {
    guard status == 200, let envelope = try? JSONDecoder().decode(Envelope<WireCalendar>.self, from: body) else { return nil }
    return envelope.result.data.json.compactMap(\.value).map {
      CalendarInfo(
        id: $0.id, name: $0.name, colorHex: validColor($0.color) ?? fallbackColor, source: .hub,
        visible: $0.enabled != false && $0.visible != false)
    }
  }

  /// nil: the hub did not answer. `calendars` is the list read with it; an event of a calendar not in it is dropped (a hidden
  /// calendar is in it: its events are kept, see `CalendarInfo.visible`), and with no list the events keep the fallback colour.
  public static func decodeEvents(status: Int, body: Data, calendars: [CalendarInfo]?, calendar: Calendar)
    -> CalendarHubRead
  {
    guard status == 200, let envelope = try? JSONDecoder().decode(Envelope<WireEvent>.self, from: body) else {
      return .unanswered
    }
    let wire = envelope.result.data.json.compactMap(\.value)
    let byId = Dictionary(calendars?.map { ($0.id, $0) } ?? [], uniquingKeysWith: { first, _ in first })
    let items = wire.compactMap { event -> CalendarEventItem? in
      let info = byId[event.calendarId]
      if calendars != nil, info == nil { return nil }
      let span = localSpan(startMs: event.startMs, endMs: event.endMs, allDay: event.allDay == true, calendar: calendar)
      return CalendarEventItem(
        id: event.id, calendarId: event.calendarId, source: .hub, title: event.title ?? "", start: span.start,
        end: span.end, allDay: event.allDay == true, colorHex: info?.colorHex ?? validColor(event.color) ?? fallbackColor)
    }
    return .answered(items, truncated: wire.count >= maxEvents)
  }

  /// A timed event is the same instants. An all-day event is a run of DATES: its instants are UTC midnights, re-read as
  /// local dates (reading them in the local zone put an all-day event on the next day for a viewer ahead of UTC). A
  /// degenerate end is widened to one day.
  public static func localSpan(startMs: Double, endMs: Double, allDay: Bool, calendar: Calendar) -> (start: Date, end: Date) {
    let start = Date(timeIntervalSince1970: startMs / 1000)
    let end = Date(timeIntervalSince1970: endMs / 1000)
    guard allDay else { return (start, end) }
    var utc = Calendar(identifier: .gregorian)
    utc.timeZone = TimeZone(secondsFromGMT: 0) ?? TimeZone.current
    func localMidnight(_ date: Date) -> Date {
      let parts = utc.dateComponents([.year, .month, .day], from: date)
      return calendar.gregorian.date(from: parts).map { calendar.startOfDay(for: $0) } ?? date
    }
    let localStart = localMidnight(start)
    let localEnd = localMidnight(end)
    if localEnd > localStart { return (localStart, localEnd) }
    return (localStart, CalendarPeriods.shift(localStart, days: 1, calendar))
  }

  static func validColor(_ text: String?) -> String? {
    guard let text, text.count == 7, text.hasPrefix("#"), text.dropFirst().allSatisfy(\.isHexDigit) else { return nil }
    return text.uppercased()
  }
}

/// The hub client behind a calendar read: calendars, then the events of a range. A missing credential, a refusal or no
/// answer is `unanswered`.
public struct HubCalendarSource: @unchecked Sendable {
  private let credentials: ApiCredentials?
  private let http: HTTPSending
  private let calendar: Calendar
  private let onCredentialRefused: CredentialRefusedHandler?

  public init(
    credentials: ApiCredentials?, calendar: Calendar, http: HTTPSending = URLSessionHTTP(),
    onCredentialRefused: CredentialRefusedHandler? = nil
  ) {
    self.credentials = credentials
    self.calendar = calendar
    self.http = http
    self.onCredentialRefused = onCredentialRefused
  }

  public var isPaired: Bool { credentials != nil }

  public func calendars(now: Date = Date()) async -> [CalendarInfo]? {
    guard let response = await exchange(now: now, { CalendarWire.calendarsRequest(credentials: $0) }) else { return nil }
    return CalendarWire.decodeCalendars(status: response.status, body: response.body)
  }

  public func events(range: DateInterval, calendars: [CalendarInfo]?, now: Date = Date()) async -> CalendarHubRead {
    guard
      let response = await exchange(
        now: now, { CalendarWire.eventsRequest(range: range, credentials: $0, calendar: calendar) })
    else { return .unanswered }
    return CalendarWire.decodeEvents(status: response.status, body: response.body, calendars: calendars, calendar: calendar)
  }

  /// The calendars with WHY there are none: `ok`, `no-credential`, `expired`, `not-https`, `transport`, `http-<status>` or
  /// `decode`. A reason only, never a host, a token or a name (planning#1364).
  public func calendarsProbe(now: Date = Date()) async -> (calendars: [CalendarInfo]?, outcome: String) {
    let (response, outcome) = await exchangeWithOutcome(now: now, { CalendarWire.calendarsRequest(credentials: $0) })
    guard let response else { return (nil, outcome) }
    guard let list = CalendarWire.decodeCalendars(status: response.status, body: response.body) else {
      return (nil, response.status == 200 ? "decode" : "http-\(response.status)")
    }
    return (list, "ok")
  }

  private func exchange(now: Date, _ build: (ApiCredentials) -> URLRequest?) async -> HTTPResponse? {
    await exchangeWithOutcome(now: now, build).response
  }

  private func exchangeWithOutcome(now: Date, _ build: (ApiCredentials) -> URLRequest?) async
    -> (response: HTTPResponse?, outcome: String)
  {
    guard let credentials else { return (nil, "no-credential") }
    guard !credentials.isExpired(at: now) else { return (nil, "expired") }
    guard let request = build(credentials) else { return (nil, "not-https") }
    guard let response = try? await http.exchange(request) else { return (nil, "transport") }
    HubRefusal.of(status: response.status, body: response.body).reportRefusal(
      token: credentials.token, to: onCredentialRefused)
    return (response, "exchanged")
  }
}
