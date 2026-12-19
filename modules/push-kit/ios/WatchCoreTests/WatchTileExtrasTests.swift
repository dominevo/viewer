import XCTest

@testable import PushKitCore
@testable import WatchCore

/// The additional actions of a row (planning#1342): read only from the tile's `secondary`, run through `run` with an
/// action and a value.
final class WatchTileExtrasTests: XCTestCase {
  private let hub = URL(string: "https://hub.example.com/base/")!

  private func tile(secondary: String, guarded: String = "false", gated: String = "false", kind: String = "climate") throws -> WatchTile {
    let json = """
      {"v":1,"ref":{"kind":"device","deviceId":5},"authority":5,"kind":"\(kind)","name":"Thing","tone":"info",
       "stateText":{"key":"s","params":{},"text":"On"},"value":null,"guarded":\(guarded),
       "primary":{"id":"turnOff","label":{"text":"Turn off"},"confirm":null,"needsInput":false,"local":false},
       "primaryGated":\(gated),"secondary":\(secondary)}
      """
    let body = Data(#"{"result":{"data":{"json":{"unchanged":false,"tiles":[\#(json)],"revision":"r"}}}}"#.utf8)
    guard case .tiles(let list, _) = WatchTilesWire.decodeTiles(status: 200, data: body), let first = list.first
    else { throw XCTSkip("fixture did not decode") }
    return first
  }

  private func modes(_ count: Int, current: String = "m0") -> String {
    let options = (0..<count).map { #"{"value":"m\#($0)","label":{"key":"k","params":{},"text":"Mode \#($0)"}}"# }.joined(separator: ",")
    return #"[{"type":"modes","current":"\#(current)","options":[\#(options)]}]"#
  }

  private func input(_ request: URLRequest?) throws -> [String: Any] {
    let body = try XCTUnwrap(request?.httpBody)
    return try XCTUnwrap((try JSONSerialization.jsonObject(with: body) as? [String: [String: Any]])?["json"])
  }

  func testDecodesEverySecondaryType() throws {
    let decoded = try tile(
      secondary: """
        [{"type":"level","value":40,"step":10},{"type":"speed","value":null,"steps":3},
         {"type":"position","value":10,"canStop":true},
         {"type":"setpoint","value":21.5,"unit":"°C","min":10,"max":30,"step":0.5},
         {"type":"modes","current":"cool","options":[{"value":"cool","label":{"text":"Cool"}},{"value":"heat","label":{"text":"Heat"}}]}]
        """)
    XCTAssertEqual(
      decoded.secondary,
      [
        .level(value: 40, step: 10), .speed(value: nil, steps: 3), .position(value: 10, canStop: true),
        .setpoint(value: 21.5, unit: "°C", min: 10, max: 30, step: 0.5),
        .modes(current: "cool", options: [WatchTileModeOption(value: "cool", label: "Cool"), WatchTileModeOption(value: "heat", label: "Heat")]),
      ])
  }

  func testAnUnknownSecondaryTypeIsSkippedAndTheTileSurvives() throws {
    let decoded = try tile(secondary: #"[{"type":"hologram","x":1},{"type":"level","value":5,"step":5},{"nope":1},7]"#)
    XCTAssertEqual(decoded.secondary, [.level(value: 5, step: 5)])
    XCTAssertEqual(try tile(secondary: "[]").secondary, [])
  }

  func testModeButtonsExcludeTheCurrentModeAndCarryTheValue() throws {
    let extras = try tile(secondary: modes(3, current: "m1")).extras(preferredLanguages: ["en"])
    XCTAssertEqual(extras.map(\.value), ["m0", "m2"])
    XCTAssertEqual(extras.map(\.label), ["Mode 0", "Mode 2"])
    XCTAssertTrue(extras.allSatisfy { $0.action == "setMode" })
  }

  func testStopOnlyForAPositionThatCanStop() throws {
    let can = try tile(secondary: #"[{"type":"position","value":50,"canStop":true}]"#, kind: "cover").extras(preferredLanguages: ["en"])
    XCTAssertEqual(can.filter { !$0.opensDetail }, [WatchTileExtra(action: "stop", value: nil, label: "Stop")])
    XCTAssertEqual(try tile(secondary: #"[{"type":"position","value":50,"canStop":false}]"#, kind: "cover").extras().filter { !$0.opensDetail }, [])
    XCTAssertEqual(
      try tile(secondary: #"[{"type":"position","value":50,"canStop":true}]"#, kind: "cover").extras(preferredLanguages: ["it"]).map(\.label),
      ["Posizione", "Ferma"])
  }

  func testEveryContinuousSecondaryOpensTheDetailPageOnItsOwnControl() throws {
    let sliders = try tile(
      secondary: #"[{"type":"level","value":1,"step":5},{"type":"speed","value":1,"steps":null},{"type":"setpoint","value":1,"unit":"°F","min":0,"max":9,"step":1}]"#)
    let extras = sliders.extras(preferredLanguages: ["en"])
    XCTAssertEqual(extras.map(\.label), ["Level", "Speed", "Target"])
    XCTAssertEqual(extras.map(\.focus), [.level, .speed, .setpoint])
    XCTAssertTrue(extras.allSatisfy(\.opensDetail))
    XCTAssertEqual(Set(extras.map(\.id)).count, 3)
  }

  func testAClimateTileOffersItsSetpointBesideTheModes() throws {
    let secondary = #"[{"type":"setpoint","value":21,"unit":"°C","min":10,"max":30,"step":0.5},"#
      + String(modes(3, current: "m0").dropFirst())
    let extras = try tile(secondary: secondary).extras(preferredLanguages: ["en"])
    XCTAssertEqual(extras.map(\.label), ["Target", "Mode 1", "Mode 2"])
    XCTAssertEqual(extras.first?.focus, .setpoint)
    XCTAssertEqual(extras.dropFirst().map(\.opensDetail), [false, false])
  }

  func testAnOpenDetailExtraNavigatesAndNeverRuns() throws {
    let climate = try tile(secondary: #"[{"type":"level","value":1,"step":5}]"#, guarded: "true")
    let open = try XCTUnwrap(climate.extras().first)
    XCTAssertNil(WatchTilesWire.runRequest(hub: hub, token: "t", tile: climate, extra: open, locale: "en"))
    var board = WatchRowBoard()
    XCTAssertEqual(board.tap(climate, extra: open), .openDetail(focus: .level))
    XCTAssertEqual(board.phase(of: climate.id), .idle)
  }

  func testASurfaceWithoutADetailPageGetsNoOpeners() throws {
    let both = try tile(secondary: #"[{"type":"level","value":1,"step":5},{"type":"position","value":5,"canStop":true}]"#, kind: "cover")
    let extras = both.extras(canOpenDetail: false, preferredLanguages: ["en"])
    XCTAssertEqual(extras.map(\.label), ["Stop"])
    XCTAssertFalse(extras.contains { $0.opensDetail })
    XCTAssertEqual(try tile(secondary: #"[{"type":"setpoint","value":1,"unit":"C","min":0,"max":9,"step":1}]"#).extras(canOpenDetail: false), [])
  }

  func testAGatedTileAndACameraOfferNoExtras() throws {
    XCTAssertEqual(try tile(secondary: modes(3), gated: "true").extras(), [])
    XCTAssertEqual(try tile(secondary: modes(3), kind: "camera").extras(), [])
  }

  func testRunRequestCarriesTheActionAndItsValue() throws {
    let thing = try tile(secondary: modes(3))
    let extra = try XCTUnwrap(thing.extras().first)
    let body = try input(WatchTilesWire.runRequest(hub: hub, token: "t", tile: thing, extra: extra, locale: "en"))
    XCTAssertEqual(body["action"] as? String, "setMode")
    XCTAssertEqual(body["value"] as? String, "m1")
    XCTAssertEqual(body["deviceId"] as? Int, 5)
    XCTAssertNil(body["unlocked"])
    let primary = try input(WatchTilesWire.runRequest(hub: hub, token: "t", tile: thing, locale: "en"))
    XCTAssertEqual(primary["action"] as? String, "turnOff")
    XCTAssertNil(primary["value"])
  }

  func testStopRequestHasNoValueAndAGuardedTileStatesUnlocked() throws {
    let cover = try tile(secondary: #"[{"type":"position","value":50,"canStop":true}]"#, guarded: "true", kind: "cover")
    let body = try input(WatchTilesWire.runRequest(hub: hub, token: "t", tile: cover, extra: try XCTUnwrap(cover.extras().first { $0.action == "stop" }), locale: "en"))
    XCTAssertEqual(body["action"] as? String, "stop")
    XCTAssertNil(body["value"])
    XCTAssertEqual(body["unlocked"] as? Bool, true)
  }

  func testNoRequestForAnExtraOfAGatedTile() throws {
    let open = try tile(secondary: modes(2))
    let gated = try tile(secondary: modes(2), gated: "true")
    XCTAssertNil(WatchTilesWire.runRequest(hub: hub, token: "t", tile: gated, extra: try XCTUnwrap(open.extras().first), locale: "en"))
  }

  func testBoardAsksFirstForAGuardedExtraAndRunsAPlainOne() throws {
    var board = WatchRowBoard()
    let plain = try tile(secondary: modes(2))
    XCTAssertEqual(board.tap(plain, extra: try XCTUnwrap(plain.extras().first)), .run)
    let guarded = try tile(secondary: modes(2), guarded: "true")
    board = WatchRowBoard()
    XCTAssertEqual(board.tap(guarded, extra: try XCTUnwrap(guarded.extras().first)), .confirm)
  }

  func testMoreFoldsPastThreeButtons() throws {
    let three = WatchTileRows.swipeButtons(try tile(secondary: modes(4)).extras())
    XCTAssertEqual(three.inline.count, 3)
    XCTAssertFalse(three.more)
    let many = try tile(secondary: modes(6)).extras()
    XCTAssertEqual(many.count, 5)
    let folded = WatchTileRows.swipeButtons(many)
    XCTAssertEqual(folded.inline, Array(many.prefix(2)))
    XCTAssertTrue(folded.more)
    XCTAssertEqual(WatchTileRows.swipeButtons([]), WatchTileRows.SwipeButtons(inline: [], more: false))
  }
}
