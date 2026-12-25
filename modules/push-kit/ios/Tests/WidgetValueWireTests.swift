import XCTest

@testable import PushKitCore

private final class ScriptedHub: HTTPSending, @unchecked Sendable {
  private(set) var requests: [URLRequest] = []
  let response: HTTPResponse?
  init(_ response: HTTPResponse?) { self.response = response }
  func send(_ request: URLRequest) async throws -> Int { try await exchange(request).status }
  func exchange(_ request: URLRequest) async throws -> HTTPResponse {
    requests.append(request)
    guard let response else { throw URLError(.notConnectedToInternet) }
    return response
  }
}

final class WidgetValueWireTests: XCTestCase {
  private let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com/")!, token: "tok")
  private let now = Date(timeIntervalSince1970: 1_800_000_000)

  private func body(_ items: String) -> Data { Data(#"{"result":{"data":{"json":{"items":[\#(items)]}}}}"#.utf8) }

  private var gauge: WidgetDesign {
    WidgetDesign(
      id: "g", name: "Tank", families: [.small],
      sources: [
        WidgetSource(key: "level", deviceId: 101, path: "level", range: WidgetRange(min: .fixed(0), max: .source("capacity"))),
        WidgetSource(key: "capacity", deviceId: 101, path: "capacity"),
      ], sizes: [.small: .gauge(bind: "level", style: .ring, size: .m, ink: .accent, center: nil)])
  }

  func testRequestCarriesEveryItemInOneGetWithTheBearerInTheHeaderOnly() throws {
    let request = try XCTUnwrap(
      WidgetValueWire.request(
        sources: [WidgetSource(deviceId: 101, path: "level"), WidgetSource(deviceId: 102, cap: "lock")],
        credentials: credentials))
    XCTAssertEqual(request.httpMethod, "GET")
    XCTAssertEqual(request.url?.path, "/trpc/deviceTiles.readValues")
    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer tok")
    let query = try XCTUnwrap(request.url?.query?.removingPercentEncoding)
    XCTAssertEqual(
      query, #"input={"json":{"items":[{"deviceId":101,"path":"level"},{"cap":"lock","deviceId":102}]}}"#)
    XCTAssertFalse(request.url?.absoluteString.contains("tok") ?? true)
  }

  func testRequestRefusesClearTextAndOversizeBatches() {
    let clear = ApiCredentials(endpoint: URL(string: "http://hub.example.com")!, token: "tok")
    XCTAssertNil(WidgetValueWire.request(sources: [WidgetSource(deviceId: 101)], credentials: clear))
    let many = (0...WidgetValueWire.batchMax).map { WidgetSource(deviceId: $0) }
    XCTAssertNil(WidgetValueWire.request(sources: many, credentials: credentials))
    XCTAssertNil(WidgetValueWire.request(sources: [], credentials: credentials))
  }

  func testDecodeKeepsValueUnitAndReasonPerItem() {
    let answers = WidgetValueWire.decode(
      status: 200,
      body: body(
        #"{"value":512,"quantity":"volume","display":{"unit":"L","precision":0}},"#
          + #"{"value":null,"quantity":null,"display":null,"reason":"not-visible"},"#
          + #"{"value":"locked","quantity":null,"display":null},"#
          + #"{"value":null,"quantity":null,"display":null}"#),
      expected: 4)
    XCTAssertEqual(answers[0].number, 512)
    XCTAssertEqual(answers[0].display, WidgetValueDisplay(unit: "L", precision: 0))
    XCTAssertEqual(answers[1], .missing(.notVisible))
    XCTAssertEqual(answers[2].value?.text, "locked")
    // A null with no reason is "no value", never a zero.
    XCTAssertEqual(answers[3], .missing(.noValue))
    XCTAssertNil(answers[3].number)
  }

  func testDecodeFailsEveryItemOnAWrongStatusOrLength() {
    let one = body(#"{"value":1,"quantity":null,"display":null}"#)
    for answers in [
      WidgetValueWire.decode(status: 403, body: one, expected: 1),
      WidgetValueWire.decode(status: 200, body: one, expected: 2),
      WidgetValueWire.decode(status: 200, body: Data("nope".utf8), expected: 2),
    ] {
      XCTAssertTrue(answers.allSatisfy { $0 == .missing(.readFailed) })
    }
  }

  func testAnUnreadableItemFailsThatItemOnly() {
    let answers = WidgetValueWire.decode(
      status: 200, body: body(#"{"value":{"x":1}},{"value":3,"quantity":null,"display":null}"#), expected: 2)
    XCTAssertEqual(answers[0], .missing(.readFailed))
    XCTAssertEqual(answers[1].number, 3)
  }

  func testAGaugeReadsValueMinAndMaxInOneBatch() async throws {
    let hub = ScriptedHub(
      HTTPResponse(
        status: 200,
        body: body(#"{"value":512,"quantity":null,"display":null},{"value":1000,"quantity":null,"display":null}"#)))
    let data = await WidgetData.read(gauge, values: HubWidgetValueSource(credentials: credentials, http: hub))
    XCTAssertEqual(hub.requests.count, 1)
    XCTAssertEqual(data.values["level"]?.number, 512)
    XCTAssertEqual(data.values["capacity"]?.number, 1000)
    XCTAssertEqual(WidgetGauge.fraction(source: gauge.sources[0], values: data.values), 0.512)
  }

  /// The designs the app's designer writes (planning#1617): the hub is asked for the value and for both ends, each by its own
  /// device and path, and the answers draw the ring and its labels.
  func testTheDesignersGaugeAsksTheHubForItsDeviceEnds() async throws {
    let answer = #"{"value":12.5,"quantity":"temperature","display":{"unit":"°C","precision":1}}"#
    let low = #"{"value":5,"quantity":"temperature","display":{"unit":"°C","precision":0}}"#
    let high = #"{"value":20,"quantity":"temperature","display":{"unit":"°C","precision":0}}"#
    let fixtures = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("Fixtures/designer")
    let station = ["7 weather-station temperature", "7 weather-station temperatureMin"]
    for (name, end) in [("watch-ring", "7 weather-station temperatureMax"), ("watch-ring-two-devices", "9 numeric-sensor value")] {
      let design = try JSONDecoder.widget().decode(WidgetDesign.self, from: Data(contentsOf: fixtures.appendingPathComponent("\(name).json")))
      let hub = ScriptedHub(HTTPResponse(status: 200, body: body([answer, low, high].joined(separator: ","))))
      let data = await WidgetData.read(design, values: HubWidgetValueSource(credentials: credentials, http: hub))
      let sent = try XCTUnwrap(hub.requests.first?.url.flatMap { URLComponents(url: $0, resolvingAgainstBaseURL: false)?.queryItems?.first?.value })
      let input = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(sent.utf8)) as? [String: [String: [[String: Any]]]])
      let asked = (input["json"]?["items"] ?? []).map { "\($0["deviceId"] ?? "") \($0["cap"] ?? "") \($0["path"] ?? "")" }
      XCTAssertEqual(hub.requests.count, 1)
      XCTAssertEqual(asked, station + [end], name)
      let draw = WidgetInterpreter(design: design, data: data, locale: Locale(identifier: "en_US"), languages: ["en"]).draw(.accessoryCircular)
      guard case .gauge(let fraction, let look, _, _, _) = draw else { return XCTFail("\(name) draws no gauge") }
      XCTAssertEqual(fraction ?? -1, 0.5, accuracy: 0.0001)
      XCTAssertEqual([look.low, look.high], ["5", "20"])
    }
  }

  func testNoCredentialNoAnswerAndAnExpiredCredentialAreMissingNeverZero() async {
    let expired = ApiCredentials(endpoint: credentials.endpoint, token: "tok", expiresAt: Date(timeIntervalSince1970: 1))
    let offline = ScriptedHub(nil)
    let sources: [HubWidgetValueSource] = [
      HubWidgetValueSource(credentials: nil, http: ScriptedHub(nil)),
      HubWidgetValueSource(credentials: credentials, http: offline),
      HubWidgetValueSource(credentials: expired, http: ScriptedHub(nil)),
    ]
    for source in sources {
      let data = await WidgetData.read(gauge, values: source)
      XCTAssertEqual(data.values["level"], .missing(.readFailed))
      XCTAssertNil(data.values["level"]?.number)
    }
  }

  func testARefusedCredentialIsReportedToTheSlot() async {
    var seen: [(CredentialRefusal, String)] = []
    let hub = ScriptedHub(HTTPResponse(status: 401, body: Data(#"{"reason":"revoked"}"#.utf8)))
    let source = HubWidgetValueSource(credentials: credentials, http: hub, onCredentialRefused: { seen.append(($0, $1)) })
    let answers = await source.values(for: [WidgetSource(deviceId: 101)])
    XCTAssertEqual(answers, [.missing(.readFailed)])
    XCTAssertEqual(seen.count, 1)
    XCTAssertEqual(seen.first?.0, .revoked)
    XCTAssertEqual(seen.first?.1, "tok")
  }

  func testAStampedSlotUsesOnlyItsOwnCredentialAndAnUnstampedListTakesHubSlotsThenLegacy() {
    let mine = PushSlot(id: "aaaa"), other = PushSlot(id: "bbbb")
    let live: (PushSlot) -> ApiCredentials? = { _ in self.credentials }
    XCTAssertEqual(
      WidgetCredentialPick.pick(preferred: other, slots: [.legacy, mine, other], read: live, now: now)?.slot, other)
    XCTAssertEqual(WidgetCredentialPick.pick(preferred: nil, slots: [.legacy, mine, other], read: live, now: now)?.slot, mine)
    let onlyLegacy: (PushSlot) -> ApiCredentials? = { $0.isLegacy ? self.credentials : nil }
    XCTAssertEqual(WidgetCredentialPick.pick(preferred: nil, slots: [.legacy, mine], read: onlyLegacy, now: now)?.slot, .legacy)
    let dead = ApiCredentials(endpoint: credentials.endpoint, token: "t", expiresAt: now.addingTimeInterval(-1))
    XCTAssertNil(WidgetCredentialPick.pick(preferred: nil, slots: [mine], read: { _ in dead }, now: now))
  }

  func testTheMissReasonTellsAnEmptySlotFromAnExpiredCredential() {
    let mine = PushSlot(id: "aaaa")
    XCTAssertEqual(WidgetCredentialPick.missReason(preferred: mine, slots: [mine], read: { _ in nil }, now: now), "no-credential")
    let dead = ApiCredentials(endpoint: credentials.endpoint, token: "t", expiresAt: now.addingTimeInterval(-1))
    XCTAssertEqual(WidgetCredentialPick.missReason(preferred: mine, slots: [mine], read: { _ in dead }, now: now), "expired")
  }

  func testTheEndpointClassNamesSchemeAndReachNeverTheHost() {
    XCTAssertEqual(EndpointClass.of(URL(string: "https://hub.example.com")!), "https-public")
    XCTAssertEqual(EndpointClass.of(URL(string: "https://10.0.0.9:4443")!), "https-lan")
    XCTAssertEqual(EndpointClass.of(URL(string: "http://hub.local")!), "http-lan")
    XCTAssertEqual(EndpointClass.of(URL(string: "http://8.8.8.8")!), "http-public")
  }

  func testAStampedSlotWithNoCredentialNeverReadsAnotherHub() {
    let mine = PushSlot(id: "aaaa"), other = PushSlot(id: "bbbb")
    let onlyOther: (PushSlot) -> ApiCredentials? = { $0 == other ? self.credentials : nil }
    XCTAssertNil(WidgetCredentialPick.pick(preferred: mine, slots: [mine, other, .legacy], read: onlyOther, now: now))
    let onlyLegacy: (PushSlot) -> ApiCredentials? = { $0.isLegacy ? self.credentials : nil }
    XCTAssertNil(WidgetCredentialPick.pick(preferred: mine, slots: [mine, .legacy], read: onlyLegacy, now: now))
    let dead = ApiCredentials(endpoint: credentials.endpoint, token: "t", expiresAt: now.addingTimeInterval(-1))
    let expiredMine: (PushSlot) -> ApiCredentials? = { $0 == mine ? dead : self.credentials }
    XCTAssertNil(WidgetCredentialPick.pick(preferred: mine, slots: [mine, other], read: expiredMine, now: now))
  }

  func testTheLastActionOutcomeIsKeptWithItsReason() throws {
    let suite = "widget-outcome-\(UUID().uuidString)"
    let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
    defer { defaults.removePersistentDomain(forName: suite) }
    let flag = WidgetActionOutcomeFlag(defaults: defaults, servicePrefix: "p")
    XCTAssertNil(flag.read())
    let at = Date(timeIntervalSince1970: 1_700_000_000)
    flag.set(.refused, reason: "phone-locked", at: at)
    XCTAssertEqual(flag.read(), WidgetActionOutcomeFlag.Record(outcome: .refused, reason: "phone-locked", at: at))
    flag.set(.unavailable, at: at)
    XCTAssertEqual(flag.read()?.reason, nil)
    XCTAssertEqual(flag.read()?.outcome, .unavailable)
  }

  func testTheListKeepsTheSlotItWasWrittenFor() throws {
    let list = WidgetDesignList(designs: [gauge], slot: "aaaa")
    let back = try XCTUnwrap(WidgetDesignList.decode(try XCTUnwrap(list.encode())))
    XCTAssertEqual(back.slot, "aaaa")
    XCTAssertNil(WidgetDesignList.decode(Data(#"{"version":1,"designs":[]}"#.utf8))?.slot)
  }
}
