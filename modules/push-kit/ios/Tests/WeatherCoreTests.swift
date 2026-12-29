import Foundation
import Testing

@testable import PushKitCore

// The forecast the calendar and the weather widgets draw (planning#1728, #1732, #1733): the wire, the last good answer kept
// per server and place, and the words. Every value is invented.

private final class WeatherHub: HTTPSending, @unchecked Sendable {
  private(set) var requests: [URLRequest] = []
  private var replies: [HTTPResponse?]
  /// A nil reply is no network.
  init(_ replies: [HTTPResponse?]) { self.replies = replies }
  func send(_ request: URLRequest) async throws -> Int { try await exchange(request).status }
  func exchange(_ request: URLRequest) async throws -> HTTPResponse {
    requests.append(request)
    guard let reply = replies.isEmpty ? nil : replies.removeFirst() else { throw URLError(.notConnectedToInternet) }
    return reply
  }
}

private func body(_ json: Any) -> HTTPResponse {
  HTTPResponse(status: 200, body: try! JSONSerialization.data(withJSONObject: ["result": ["data": ["json": json]]]))
}

private let start = WeatherFixture.now

@Suite("Weather reads")
struct WeatherReadTests {
  private let directory = FileManager.default.temporaryDirectory.appendingPathComponent("weather-\(UUID().uuidString)")
  private let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com/")!, token: "tok", loadedAt: start)

  init() throws { try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true) }

  private func reader(_ hub: WeatherHub, slot: String = "a", signedOut: Bool = false, refused: CredentialRefusedHandler? = nil) -> WeatherReader {
    WeatherReader(credentials: signedOut ? nil : credentials, slot: slot, http: hub, cache: WeatherCache(directory: directory), onCredentialRefused: refused)
  }

  @Test("the question names the place, the bearer is in the header only, and never travels in the clear")
  func request() throws {
    let request = try #require(WeatherWire.forecast(placeId: "lake", credentials: credentials))
    #expect(request.url?.path == "/trpc/weatherForecast.getForecast")
    #expect(request.url?.query?.removingPercentEncoding == #"input={"json":{"days":16,"hours":48,"placeId":"lake"}}"#)
    #expect(request.value(forHTTPHeaderField: "Authorization") == "Bearer tok")
    #expect(request.url?.absoluteString.contains("tok") == false)
    #expect(WeatherWire.places(credentials: credentials)?.url?.path == "/trpc/weatherForecast.listPlaces")
    let clear = ApiCredentials(endpoint: URL(string: "http://hub.example.com")!, token: "tok")
    #expect(WeatherWire.forecast(placeId: "home", credentials: clear) == nil)
  }

  @Test("an answer is read whole, and what the source does not know stays unknown, never zero")
  func answer() async throws {
    let raw = WeatherFixture.answer(days: [("2026-12-15", "rain", 9, nil)], hours: [(0, "cloudy", true, nil)])
    guard case .forecast(let forecast) = await reader(WeatherHub([body(raw)])).read(placeId: "home", now: start) else {
      Issue.record("no forecast"); return
    }
    #expect(forecast.days.first == WeatherDay(date: "2026-12-15", condition: .rain, high: 9, low: nil))
    #expect(forecast.hours.first?.temperature == nil)
    #expect(forecast.placeName == nil && forecast.timeZone == "Europe/Rome")
  }

  @Test("a condition of a newer hub is unknown, and the rest of the answer is still read")
  func newerCondition() async {
    let raw = WeatherFixture.answer(days: [("2026-12-15", "dust-storm", 9, 1)], hours: [])
    guard case .forecast(let forecast) = await reader(WeatherHub([body(raw)])).read(placeId: "home", now: start) else {
      Issue.record("no forecast"); return
    }
    #expect(forecast.days.first?.condition == .unknown)
  }

  @Test("no network, a hub error and a body that is not a forecast keep the last good answer")
  func failureKeepsTheLastAnswer() async {
    let later = start.addingTimeInterval(3600)
    let good = body(WeatherFixture.answer())
    let replies: [HTTPResponse?] = [
      nil, HTTPResponse(status: 503, body: Data()), body(["state": "ready"]), body(["state": "unavailable", "reason": "home-position-unread"]),
    ]
    for (index, reply) in replies.enumerated() {
      let hub = WeatherHub([good, reply])
      let reader = reader(hub, slot: "s\(index)")
      guard case .forecast(let first) = await reader.read(placeId: "home", now: start) else { Issue.record("no forecast"); continue }
      #expect(await reader.read(placeId: "home", now: later) == .forecast(first))
      #expect(hub.requests.count == 2)
    }
  }

  @Test("with nothing kept, each reason is its own and none is an empty forecast")
  func reasons() async {
    let cases: [(HTTPResponse?, WeatherProblem)] = [
      (nil, .noAnswer), (HTTPResponse(status: 500, body: Data()), .noAnswer), (HTTPResponse(status: 403, body: Data()), .notAllowed),
      (HTTPResponse(status: 401, body: Data(#"{"reason":"scope"}"#.utf8)), .notAllowed), (HTTPResponse(status: 404, body: Data()), .oldHub),
      (body(["state": "home-not-set"]), .homeNotSet), (body(["state": "place-removed"]), .placeRemoved),
      (body(["state": "unavailable", "reason": "place-not-found"]), .placeRemoved),
      (body(["state": "unavailable", "reason": "home-position-unread"]), .homeUnread),
      (body(["state": "unavailable", "reason": "no-forecast-yet"]), .noForecast),
    ]
    for (index, item) in cases.enumerated() {
      #expect(await reader(WeatherHub([item.0]), slot: "s\(index)").read(placeId: "home", now: start) == .problem(item.1))
    }
    #expect(await reader(WeatherHub([]), slot: "none", signedOut: true).read(placeId: "home", now: start) == .problem(.signedOut))
  }

  @Test("a person who lost the weather, and a place that is gone, do not keep the old forecast")
  func definiteAnswersForget() async {
    for (reply, why) in [
      (HTTPResponse(status: 403, body: Data()), WeatherProblem.notAllowed), (body(["state": "place-removed"]), .placeRemoved),
      (body(["state": "home-not-set"]), .homeNotSet),
    ] {
      let hub = WeatherHub([body(WeatherFixture.answer()), reply, nil])
      let reader = reader(hub, slot: why.rawValue)
      _ = await reader.read(placeId: "home", now: start)
      let later = start.addingTimeInterval(3600)
      #expect(await reader.read(placeId: "home", now: later) == .problem(why))
      #expect(await reader.read(placeId: "home", now: later.addingTimeInterval(3600)) == .problem(.noAnswer))
    }
  }

  @Test("a revoked credential is reported and forgets; an expired one is reported and keeps what was read")
  func refusals() async {
    var seen: [CredentialRefusal] = []
    let revoked = HTTPResponse(status: 401, body: Data(#"{"reason":"revoked"}"#.utf8))
    let expired = HTTPResponse(status: 401, body: Data(#"{"reason":"expired"}"#.utf8))
    let hub = WeatherHub([body(WeatherFixture.answer()), expired, revoked, nil])
    var at = start
    func read() async -> WeatherReading {
      at = at.addingTimeInterval(3600)
      return await reader(hub, refused: { action, _ in seen.append(action) }).read(placeId: "home", now: at)
    }
    _ = await read()
    guard case .forecast = await read() else { Issue.record("an expired credential dropped the forecast"); return }
    #expect(await read() == .problem(.signedOut))
    #expect(seen == [.drop, .revoked])
    #expect(await read() == .problem(.noAnswer))
  }

  @Test("an answer ten minutes old is used again; places and servers never answer for each other")
  func freshness() async {
    let hub = WeatherHub([body(WeatherFixture.answer()), nil, nil, nil])
    _ = await reader(hub).read(placeId: "home", now: start)
    guard case .forecast = await reader(hub).read(placeId: "home", now: start.addingTimeInterval(300)) else { Issue.record("not kept"); return }
    #expect(hub.requests.count == 1)
    #expect(await reader(hub).read(placeId: "lake", now: start) == .problem(.noAnswer))
    #expect(await reader(hub, slot: "b").read(placeId: "home", now: start) == .problem(.noAnswer))
    // Somebody waiting on an arrow is never made to wait for the weather.
    guard case .forecast = await reader(hub).read(placeId: "home", cachedOnly: true, now: start.addingTimeInterval(7200)) else { Issue.record("not kept"); return }
    #expect(hub.requests.count == 3)
  }

  @Test("signing out of a server removes its forecasts and leaves the other server's")
  func purge() async {
    let file = WeatherCache(directory: directory)
    for slot in ["a", "b"] { _ = await reader(WeatherHub([body(WeatherFixture.answer())]), slot: slot).read(placeId: "home", now: start) }
    SlotCaches.purge(slot: PushSlot(id: "a"), directory: directory)
    #expect(file.load(slot: "a", placeId: "home", now: start) == nil)
    #expect(file.load(slot: "b", placeId: "home", now: start) != nil)
  }

  @Test("the places are the hub's, in its order; no answer gives the last list, and a list never read is nil")
  func places() async {
    let list: [[String: Any]] = [
      ["id": "home", "kind": "home", "owner": "house", "name": NSNull(), "region": NSNull(), "country": NSNull(), "timeZone": "Europe/Rome", "hasPosition": true],
      ["id": "lake", "kind": "saved", "owner": "mine", "name": "Lake", "region": NSNull(), "country": NSNull(), "timeZone": "Europe/Rome", "hasPosition": true],
    ]
    #expect(await reader(WeatherHub([nil])).places(now: start) == nil)
    let hub = WeatherHub([body(list), nil])
    #expect(await reader(hub).places(now: start)?.map(\.id) == ["home", "lake"])
    #expect(await reader(hub).places(now: start)?.last?.name == "Lake")
    // The list that was kept answers for the places it names, and only an id it does not hold asks the hub.
    let asked = hub.requests.count
    #expect(await reader(hub).places(naming: ["lake"], now: start)?.map(\.id) == ["home", "lake"])
    #expect(hub.requests.count == asked)
    _ = await reader(hub).places(naming: ["lake", "attic"], now: start)
    #expect(hub.requests.count == asked + 1)
  }
}

@Suite("Weather values")
struct WeatherValueTests {
  private let forecast = WeatherFixture.forecast()

  @Test("days before today at the place and hours already over are left out")
  func fromNow() {
    let old = WeatherFixture.forecast(
      days: [("2026-12-14", "clear", 5, 1), ("2026-12-15", "rain", 9, 7)], hours: [(-2, "clear", true, 1), (0, "cloudy", true, 7), (1, "rain", true, 8)])
    #expect(old.days(from: start).map(\.date) == ["2026-12-15"])
    #expect(old.hours(from: start).map(\.temperature) == [7, 8])
  }

  @Test("today is the place's own date")
  func placeDate() {
    // 23:30 UTC on the 15th is already the 16th in Rome.
    let late = ISO8601DateFormatter().date(from: "2026-12-15T23:30:00Z")!
    #expect(forecast.dateKey(late) == "2026-12-16")
  }

  @Test("now is the current reading while it is recent, the running hour after that, and nothing when neither is known")
  func nowReading() {
    #expect(forecast.reading(at: start)?.temperature == 7)
    let later = start.addingTimeInterval(4 * 3600)
    #expect(forecast.reading(at: later)?.temperature == forecast.hours(from: later).first?.temperature)
    #expect(forecast.reading(at: start.addingTimeInterval(20 * 24 * 3600)) == nil)
  }

  @Test("a forecast is old after six hours")
  func old() {
    #expect(!forecast.isOld(at: start.addingTimeInterval(5 * 3600)))
    #expect(forecast.isOld(at: start.addingTimeInterval(6 * 3600)))
  }

  @Test("a temperature is rounded, with a true minus, and an unknown one is a dash")
  func degrees() {
    #expect([7.4, 7.5, -0.3, -3.6, nil].map(WeatherText.degrees) == ["7\u{00B0}", "8\u{00B0}", "0\u{00B0}", "\u{2212}4\u{00B0}", "\u{2014}"])
  }

  @Test("every condition has its words in both languages and an icon of the catalogue, by day and by night")
  func conditions() {
    for condition in WeatherCondition.allCases {
      let words = ["en", "it"].map { WeatherText.words(condition, preferredLanguages: [$0]) }
      #expect(words.allSatisfy { !$0.isEmpty && !$0.contains("weather.") }, "\(condition)")
      for day in [true, false] {
        guard let key = condition.icon(isDay: day) else { #expect(condition == .unknown); continue }
        #expect(CatalogIcons.path(for: key) != nil, "\(key)")
        #expect(SkyGlyph.layers(key) != nil, "\(key) has no glyph")
      }
    }
    #expect(WeatherCondition.clear.icon(isDay: false) == "moon")
    #expect(WeatherText.words(.cloudy, preferredLanguages: ["it-IT"]) == "Coperto")
  }

  @Test("every problem has a sentence in both languages")
  func problems() {
    for problem in WeatherProblem.allCases {
      for language in ["en", "it"] { #expect(!WeatherText.problem(problem, preferredLanguages: [language]).contains("weather.")) }
    }
  }

  @Test("the time of an old forecast is on the reader's clock, with the date on another day")
  func updated() {
    var rome = Calendar(identifier: .gregorian)
    rome.timeZone = TimeZone(identifier: "Europe/Rome")!
    let locale = Locale(identifier: "it_IT")
    let short = WeatherText.updatedShort(start, now: start.addingTimeInterval(3600), calendar: rome, locale: locale, preferredLanguages: ["it"])
    #expect(short == "agg. alle 11:00")
    let next = WeatherText.updatedShort(start, now: start.addingTimeInterval(24 * 3600), calendar: rome, locale: locale, preferredLanguages: ["it"])
    #expect(next.contains("15 dic") && next.contains("11:00"))
  }
}

@Suite("Sky glyphs")
struct SkyGlyphTests {
  @Test("a glyph covers every part of its catalogue icon once, so a regenerated icon cannot lose a drop")
  func coversTheIcon() throws {
    for key in SkyGlyph.keys {
      let layers = try #require(SkyGlyph.layers(key))
      let path = try #require(CatalogIcons.paths[key])
      let drawn = layers.filter { $0.key == key }.flatMap(\.parts).sorted()
      #expect(drawn == Array(0..<(try SkyGlyph.parts(path).count)), "\(key)")
    }
  }

  @Test("sun, cloud and rain have their own tone")
  func tones() throws {
    #expect(try #require(SkyGlyph.layers("sun")).allSatisfy { $0.tone == .sun })
    #expect(try #require(SkyGlyph.layers("cloud")).allSatisfy { $0.tone == .cloud })
    #expect(Set(try #require(SkyGlyph.layers("cloud-rain")).map(\.tone)) == [.cloud, .rain])
    #expect(Set(try #require(SkyGlyph.layers("cloud-sun-rain")).map(\.tone)) == [.sun, .cloud, .rain])
  }
}
