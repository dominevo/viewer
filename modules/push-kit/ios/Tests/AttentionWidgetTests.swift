import Foundation
import XCTest

@testable import PushKitCore

private final class AttentionHub: HTTPSending, @unchecked Sendable {
  private(set) var requests: [URLRequest] = []
  private let reply: HTTPResponse
  init(_ reply: HTTPResponse) { self.reply = reply }
  func send(_ request: URLRequest) async throws -> Int { try await exchange(request).status }
  func exchange(_ request: URLRequest) async throws -> HTTPResponse {
    requests.append(request)
    return reply
  }
  var inputs: [String] { requests.compactMap { $0.url?.query?.removingPercentEncoding } }
}

/// The gallery widget "To fix" (planning#1667): what it asks the hub with its own battery threshold, and the three families
/// together on the sizes that have no room for their rows.
final class AttentionWidgetTests: XCTestCase {
  private let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com/")!, token: "tok", loadedAt: SystemFixture.checked.addingTimeInterval(60))
  private let now = SystemFixture.checked.addingTimeInterval(60)
  private var directory = URL(fileURLWithPath: NSTemporaryDirectory())

  override func setUpWithError() throws {
    directory = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("attention-\(UUID().uuidString)")
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
  }
  override func tearDown() { try? FileManager.default.removeItem(at: directory) }

  // MARK: The settings

  func testTheStoredWordsOfShowNameAView() {
    XCTAssertEqual(AttentionWidgetChoice.view(stored: "all"), .attention)
    XCTAssertEqual(AttentionWidgetChoice.view(stored: "batteries"), .batteries)
    XCTAssertEqual(AttentionWidgetChoice.view(stored: "storage"), .storage)
    XCTAssertNil(AttentionWidgetChoice.view(stored: "something-newer"))
  }

  func testTheThresholdIsAPercentOrTheHubsOwn() {
    XCTAssertNil(AttentionWidgetChoice.batteryPercent(stored: "automatic"))
    XCTAssertEqual(AttentionWidgetChoice.batteryPercent(stored: "p30"), 30)
    XCTAssertNil(AttentionWidgetChoice.batteryPercent(stored: "p0"))
    XCTAssertNil(AttentionWidgetChoice.batteryPercent(stored: "p100"))
    XCTAssertNil(AttentionWidgetChoice.batteryPercent(stored: "soon"))
  }

  func testTwoWidgetsTurnTheirOwnPages() {
    let one = AttentionWidgetChoice.pagingKey(server: "a", view: .batteries, batteryPercent: 30)
    XCTAssertNotEqual(one, AttentionWidgetChoice.pagingKey(server: "a", view: .batteries, batteryPercent: nil))
    XCTAssertNotEqual(one, AttentionWidgetChoice.pagingKey(server: "b", view: .batteries, batteryPercent: 30))
    XCTAssertNotEqual(one, AttentionWidgetChoice.pagingKey(server: "a", view: .attention, batteryPercent: 30))
    XCTAssertNotEqual(one, SystemPaging.key("a"))
    XCTAssertTrue(AttentionWidgetChoice.owns(pagingKey: one))
    XCTAssertFalse(AttentionWidgetChoice.owns(pagingKey: SystemPaging.key("attention")))
  }

  func testAWidgetWithOneAddressOpensTheApp() {
    XCTAssertEqual(WidgetDeepLink.home(scheme: "viewer")?.absoluteString, "viewer://home")
    XCTAssertEqual(WidgetDeepLink.home(scheme: "")?.absoluteString, "dominevo://home")
  }

  // MARK: The read

  func testTheThresholdIsAskedOnlyWhereBatteriesAre() {
    func input(_ view: SystemView, _ percent: Int?) -> String {
      SystemWire.request(.of(view, limit: 30, locale: "it", batteryPercent: percent), credentials: credentials)?.url?.query?.removingPercentEncoding ?? ""
    }
    XCTAssertEqual(input(.batteries, 30), #"input={"json":{"batteryPercent":30,"families":["batteries"],"limit":30,"locale":"it"}}"#)
    XCTAssertTrue(input(.attention, 15).contains(#""batteryPercent":15"#))
    XCTAssertFalse(input(.batteries, nil).contains("batteryPercent"))
    XCTAssertFalse(input(.consumables, 30).contains("batteryPercent"))
    XCTAssertFalse(input(.offline, 30).contains("batteryPercent"))
    XCTAssertFalse(input(.summary, 30).contains("batteryPercent"))
    // The hub takes 1...99 and refuses the whole read for anything else.
    XCTAssertFalse(input(.batteries, 0).contains("batteryPercent"))
    XCTAssertFalse(input(.batteries, 100).contains("batteryPercent"))
  }

  func testTheReaderAsksWithTheWidgetsThreshold() async throws {
    let hub = AttentionHub(HTTPResponse(status: 200, body: try SystemFixture.body(SystemFixture.batteries(3))))
    let reader = SystemReader(credentials: credentials, slot: "a", http: hub, cache: SystemCache(directory: directory))
    _ = await reader.read(.batteries, everyRow: false, locale: "it", batteryPercent: 35, now: now)
    XCTAssertEqual(hub.inputs.count, 1)
    XCTAssertTrue(hub.inputs[0].contains(#""batteryPercent":35"#))
  }

  func testAnAnswerForOneThresholdIsNeverShownForAnother() throws {
    let cache = SystemCache(directory: directory)
    let asked = SystemQuery.of(.batteries, limit: 30, locale: "it", batteryPercent: 35)
    cache.save(slot: "a", query: asked, raw: try SystemFixture.batteries(3), readAt: now, now: now)
    XCTAssertNotNil(cache.load(slot: "a", query: asked, now: now))
    XCTAssertNil(cache.load(slot: "a", query: .of(.batteries, limit: 30, locale: "it"), now: now))
    XCTAssertNil(cache.load(slot: "a", query: .of(.batteries, limit: 30, locale: "it", batteryPercent: 20), now: now))
  }

  // MARK: The three families together, where their rows do not fit

  private func face(_ raw: [String: Any], _ size: WidgetSizeClass, language: String = "it") throws -> SystemFace {
    SystemFixture.faces(now, language).face(.answer(try SystemFixture.answer(.attention, raw)), view: .attention, size: size)
  }

  func testTheSmallOneCountsEachFamily() throws {
    let face = try face(SystemFixture.raw("attention"), .small)
    guard case .tiles(let tiles, let columns, let labels) = face.body else { return XCTFail("no counts") }
    XCTAssertEqual(columns, 1)
    XCTAssertTrue(labels)
    XCTAssertEqual(tiles.map(\.value.text), ["2", "2", "1"])
    XCTAssertEqual(tiles.map(\.label), ["Batterie", "Consumabili", "Scollegati"])
    XCTAssertEqual(tiles.map(\.icon), ["battery-low", "droplet", "wifi-off"])
    XCTAssertEqual(face.header.title, "Da sistemare")
  }

  func testTheMediumOneNamesTheWorstOfEachFamily() throws {
    let face = try face(SystemFixture.raw("attention"), .medium)
    guard case .details(let tiles) = face.body else { return XCTFail("no details") }
    XCTAssertEqual(tiles.map(\.value.text), ["2", "2", "1"])
    XCTAssertTrue(tiles[0].detail.contains("4%"), tiles[0].detail)
    XCTAssertTrue(tiles[0].detail.hasPrefix("1 non letto · "), tiles[0].detail)
    XCTAssertTrue(tiles[2].detail.contains("2 non letti"), tiles[2].detail)
  }

  func testAFamilyThatWasNotReadIsADashNeverZero() throws {
    let raw = try SystemFixture.with(SystemFixture.raw("attention"), "families", "batteries", value: ["state": "unread"])
    for size in [WidgetSizeClass.small, .medium] {
      let face = try face(raw, size)
      let tiles: [SystemTile]
      switch face.body {
      case .tiles(let list, _, _), .details(let list): tiles = list
      default: return XCTFail("no counts")
      }
      XCTAssertEqual(tiles[0].value, SystemRun("–", .muted, strong: true))
      XCTAssertEqual(tiles[1].value.text, "2")
    }
    guard case .details(let tiles) = try face(raw, .medium).body else { return XCTFail("no details") }
    XCTAssertEqual(tiles[0].detail, "non letti")
  }

  func testNothingToFixIsGreenOnlyWhenEverythingWasRead() throws {
    let none: [String: Any] = ["state": "read", "total": 0, "unread": 0, "rows": [Any]()]
    var raw = try SystemFixture.raw("attention")
    for family in ["batteries", "consumables", "offline"] { raw = SystemFixture.with(raw, "families", family, value: none) }
    guard case .tiles(let well, _, _) = try face(raw, .small).body else { return XCTFail("no counts") }
    XCTAssertEqual(well.map(\.value), Array(repeating: SystemRun("0", .role(.success), strong: true), count: 3))
    XCTAssertEqual(try face(raw, .accessoryCircular).body, .circle(icon: "wrench", value: SystemRun("0", .role(.success), strong: true)))
    XCTAssertEqual(try face(raw, .accessoryInline).body, .inline("Da sistemare: Tutto a posto"))

    let blind = SystemFixture.with(raw, "families", "offline", value: ["state": "read", "total": 0, "unread": 2, "rows": [Any]()] as [String: Any])
    guard case .tiles(let partly, _, _) = try face(blind, .small).body else { return XCTFail("no counts") }
    XCTAssertEqual(partly[2].value, SystemRun("0", .muted, strong: true))
    XCTAssertEqual(try face(blind, .accessoryCircular).body, .circle(icon: "wrench", value: SystemRun("–", .muted, strong: true)))
  }

  // MARK: Lock Screen

  func testTheCircleCountsTheThreeFamiliesTogether() throws {
    let raw = try SystemFixture.raw("attention")
    let circle = try face(raw, .accessoryCircular)
    XCTAssertEqual(circle.body, .circle(icon: "wrench", value: SystemRun("5+", .role(.warning), strong: true)), "three devices were not read: five is what was counted")
    XCTAssertEqual(circle.aside, "3 non letti")
  }

  func testAFamilyNotReadLeavesTheCircleWithWhatWasCountedAndSaysSo() throws {
    let raw = try SystemFixture.with(SystemFixture.raw("attention"), "families", "batteries", value: ["state": "unread"])
    let circle = try face(raw, .accessoryCircular)
    XCTAssertEqual(circle.body, .circle(icon: "wrench", value: SystemRun("3+", .role(.warning), strong: true)), "a sum that misses a family is at least that many")
    XCTAssertEqual(circle.aside, "1 voce non si sa, 2 non letti")
    XCTAssertEqual(try face(raw, .accessoryCorner).body, .circle(icon: nil, value: SystemRun("3+", .role(.warning), strong: true)))
  }

  /// One family on the Lock Screen follows the rule of the three together: devices that were not read and nothing counted is a
  /// dash, never a 0; something counted beside them is "at least".
  func testOneFamilyWithDevicesNotReadNeverClaimsZero() throws {
    func battery(_ family: [String: Any], _ size: WidgetSizeClass) throws -> SystemFace {
      let raw = SystemFixture.with(try SystemFixture.raw("attention"), "families", "batteries", value: family)
      return SystemFixture.faces(now, "it").face(.answer(try SystemFixture.answer(.attention, raw)), view: .batteries, size: size)
    }
    let blind: [String: Any] = ["state": "read", "total": 0, "unread": 2, "rows": [Any]()]
    XCTAssertEqual(try battery(blind, .accessoryCircular).body, .circle(icon: "battery-low", value: SystemRun("–", .muted, strong: true)))
    XCTAssertEqual(try battery(blind, .accessoryCorner).body, .circle(icon: nil, value: SystemRun("–", .muted, strong: true)))
    XCTAssertEqual(try battery(blind, .accessoryCircular).aside, "2 non letti")
    let whole: [String: Any] = ["state": "read", "total": 0, "unread": 0, "rows": [Any]()]
    XCTAssertEqual(try battery(whole, .accessoryCircular).body, .circle(icon: "battery-low", value: SystemRun("0", .role(.success), strong: true)))
    var partly = try XCTUnwrap(((try SystemFixture.raw("attention"))["families"] as? [String: Any])?["batteries"] as? [String: Any])
    partly["unread"] = 1
    guard case .circle(_, let value) = try battery(partly, .accessoryCircular).body else { return XCTFail("no circle") }
    XCTAssertEqual(value.text, "2+")
  }

  func testTheRectangleAndTheLineNameEachFamily() throws {
    let raw = try SystemFixture.raw("attention")
    XCTAssertEqual(
      try face(raw, .accessoryRectangular).body,
      .rectangle(title: SystemRun("Da sistemare 5", .foreground, strong: true), lines: ["2 batterie, 2 consumabili", "3 non letti"]))
    XCTAssertEqual(try face(raw, .accessoryInline).body, .inline("Da sistemare: 2 batterie, 2 consumabili, 1 scollegato, 3 non letti"))
  }
}
