import XCTest

@testable import PushKitCore

private final class ScriptedSnapshotHub: HTTPSending, @unchecked Sendable {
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

private struct FixedSnapshots: WidgetSnapshotSource {
  let data: Data?
  func snapshot(deviceId: Int, width: Int) async -> Data? { data }
}

/// The layouts the renderer draws beyond the first three templates: the multi widget, the camera snapshot, the medium
/// and corner families (planning#1353).
final class WidgetLayoutsTests: XCTestCase {
  private let en = Locale(identifier: "en_US")
  private let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com/")!, token: "tok")
  private let jpeg = Data([0xFF, 0xD8, 0xFF, 0xE0, 0x00])

  private let temperature = WidgetBinding(key: "temp", deviceId: 1, path: "temperature", label: "Living room")
  private let humidity = WidgetBinding(key: "hum", deviceId: 2, path: "humidity")
  private let door = WidgetBinding(key: "main", deviceId: 3, cap: "lock")

  private func multi(_ bindings: [WidgetBinding], format: WidgetFormat = WidgetFormat()) -> WidgetDesign {
    WidgetDesign(id: "m", name: "Home", families: [.small, .medium], template: .multi, bindings: bindings, format: format)
  }

  // MARK: multi

  func testMultiReadsEveryPickInOneBatchCappedAtFourAndKeepsTheOrder() async {
    let many = (1...6).map { WidgetBinding(key: "k\($0)", deviceId: $0) }
    let design = multi(many)
    XCTAssertEqual(design.readPlan.map(\.deviceId), [1, 2, 3, 4])
    let source = FixtureWidgetValueSource([
      many[0]: WidgetValue(value: .number(1)), many[1]: WidgetValue(value: .text("locked")),
    ])
    let values = await WidgetDesignValues.read(design, from: source)
    XCTAssertEqual(values.rows.count, 4)
    XCTAssertEqual(values.rows[0].number, 1)
    XCTAssertEqual(values.rows[1].value, .text("locked"))
    XCTAssertEqual(values.primary, values.rows[0])
  }

  func testMultiRowsUseTheHubDisplayUnitPerPickNotOneDesignUnit() {
    let design = multi(
      [temperature, humidity], format: WidgetFormat(unit: "kW", precision: 3))
    let values = WidgetDesignValues(
      primary: .none,
      rows: [
        WidgetValue(value: .number(21.5), quantity: "temperature", display: WidgetValueDisplay(unit: "°C", precision: 1)),
        WidgetValue(value: .number(48), display: WidgetValueDisplay(unit: "%", precision: 0)),
      ])
    let content = WidgetContent.make(design: design, values: values, locale: en)
    XCTAssertEqual(content.rows.map(\.headline), ["21.5°C", "48%"])
    XCTAssertEqual(content.rows.map(\.caption), ["Living room", "hum"])
  }

  func testMultiRowIsAStateWordOrADashNeverAZero() {
    let design = multi([door, humidity])
    let values = WidgetDesignValues(primary: .none, rows: [WidgetValue(value: .text("locked")), .missing(.readFailed)])
    let content = WidgetContent.make(design: design, values: values, locale: en, preferredLanguages: ["en"])
    XCTAssertEqual(content.rows.map(\.headline), ["Locked", "—"])
    XCTAssertNil(content.rows[0].caption, "the default key is not a caption")
  }

  func testEachFamilyDrawsAsManyRowsAsItHasRoomFor() {
    let design = multi((1...4).map { WidgetBinding(key: "k\($0)", deviceId: $0) })
    let content = WidgetContent.make(design: design, values: WidgetDesignValues(primary: .none, rows: []), locale: en)
    let counts = [WidgetFamilyName.medium, .small, .accessoryRectangular, .accessoryInline, .accessoryCorner, .accessoryCircular]
      .map { content.visibleRows(for: $0).count }
    XCTAssertEqual(counts, [4, 3, 2, 2, 2, 1])
  }

  func testAMultiWithoutPicksHasNoRowsAndNoRead() {
    let design = multi([])
    XCTAssertTrue(design.readPlan.isEmpty)
    XCTAssertTrue(WidgetContent.make(design: design, values: WidgetDesignValues(), locale: en).rows.isEmpty)
  }

  func testAPickLabelTheSchemaDoesNotHaveYetStillDecodes() throws {
    let json = #"{"key":"a","deviceId":4,"label":"Garage"}"#
    XCTAssertEqual(try JSONDecoder().decode(WidgetBinding.self, from: Data(json.utf8)).caption, "Garage")
    let bare = try JSONDecoder().decode(WidgetBinding.self, from: Data(#"{"key":"a","deviceId":4}"#.utf8))
    XCTAssertEqual(bare.caption, "a")
    XCTAssertFalse(try XCTUnwrap(String(data: JSONEncoder().encode(bare), encoding: .utf8)).contains("label"))
  }

  // MARK: camera snapshot

  func testCameraSnapshotRequestIsTheCacheOnlySnapshotRouteWithTheBearerInTheHeader() throws {
    let request = try XCTUnwrap(WidgetSnapshotWire.request(deviceId: 77, width: 480, credentials: credentials))
    XCTAssertEqual(request.httpMethod, "GET")
    XCTAssertEqual(request.url?.path, "/addon/snapshot/media/77.jpg")
    XCTAssertEqual(request.url?.query, "cached=1&w=480")
    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer tok")
    XCTAssertFalse(request.url?.absoluteString.contains("tok") ?? true)
    XCTAssertNil(WidgetSnapshotWire.request(deviceId: 0, width: 320, credentials: credentials))
    let clear = ApiCredentials(endpoint: URL(string: "http://hub.example.com/")!, token: "tok")
    XCTAssertNil(WidgetSnapshotWire.request(deviceId: 77, width: 320, credentials: clear))
  }

  func testOnlyAJpegOf200IsAPicture() {
    XCTAssertEqual(WidgetSnapshotWire.decode(status: 200, body: jpeg), jpeg)
    XCTAssertNil(WidgetSnapshotWire.decode(status: 204, body: Data()))
    XCTAssertNil(WidgetSnapshotWire.decode(status: 401, body: jpeg))
    XCTAssertNil(WidgetSnapshotWire.decode(status: 200, body: Data(#"{"error":"x"}"#.utf8)))
    XCTAssertNil(WidgetSnapshotWire.decode(status: 200, body: jpeg + Data(count: WidgetSnapshotWire.maxBytes)))
  }

  func testTheHubSourceAnswersThePictureOrNothing() async {
    let hub = ScriptedSnapshotHub(HTTPResponse(status: 200, body: jpeg))
    let picture = await HubWidgetSnapshotSource(credentials: credentials, http: hub).snapshot(deviceId: 9, width: 320)
    XCTAssertEqual(picture, jpeg)
    XCTAssertEqual(hub.requests.count, 1)
    let none = await HubWidgetSnapshotSource(credentials: credentials, http: ScriptedSnapshotHub(nil)).snapshot(deviceId: 9, width: 320)
    XCTAssertNil(none)
    let bare = ScriptedSnapshotHub(HTTPResponse(status: 200, body: jpeg))
    let noCredential = await HubWidgetSnapshotSource(credentials: nil, http: bare).snapshot(deviceId: 9, width: 320)
    XCTAssertNil(noCredential)
    XCTAssertTrue(bare.requests.isEmpty)
  }

  func testASnapshotDesignReadsNoValueButTheCamerasPicture() async {
    let design = WidgetDesign(
      id: "c", name: "Porch", families: [.small], template: .cameraSnapshot, bindings: [WidgetBinding(deviceId: 5)],
      tap: .openCameraLive)
    XCTAssertTrue(design.readPlan.isEmpty)
    let values = await WidgetDesignValues.read(
      design, values: WidgetFixtures.source, snapshots: FixedSnapshots(data: jpeg), family: .medium)
    XCTAssertEqual(values.snapshot, jpeg)
    let content = WidgetContent.make(design: design, values: values, locale: en)
    XCTAssertTrue(content.isSnapshot)
    XCTAssertFalse(content.unsupported)
    XCTAssertEqual(content.title, "Porch")
    // A design that is not a camera widget never asks for a picture.
    let value = await WidgetDesignValues.read(
      WidgetFixtures.designs[1], values: WidgetFixtures.source, snapshots: FixedSnapshots(data: jpeg), family: .small)
    XCTAssertNil(value.snapshot)
  }

  func testThePictureWidthFollowsTheFamilyOnTheHubsLadder() {
    XCTAssertEqual(WidgetSnapshotWire.width(for: .medium), 480)
    XCTAssertEqual(WidgetSnapshotWire.width(for: .small), 320)
    XCTAssertEqual(WidgetSnapshotWire.width(for: .accessoryCircular), 320)
  }
}
