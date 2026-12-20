import XCTest

@testable import PushKitCore
@testable import WatchCore

/// The widget's `run` request (planning#1399): a typed value and an EXPLICIT `unlocked`. The watch's overload keeps stating
/// `unlocked` from `tile.guarded`.
final class WatchRunRequestTests: XCTestCase {
  private let hub = URL(string: "https://hub.example.com/base/")!

  private func tile(guarded: Bool = false, gated: Bool = false, kind: String = "light") -> WatchTile {
    WatchTile(
      ref: .device(5), authority: 5, kind: kind, name: "Living blind", stateText: "On", value: nil, tone: .muted, guarded: guarded,
      primary: WatchTileAction(id: "turnOff", label: "Off", confirm: nil, needsInput: false, local: false), primaryGated: gated,
      secondary: [.level(value: 40, step: 10)])
  }

  private func input(_ request: URLRequest?) throws -> [String: Any] {
    let body = try XCTUnwrap(request?.httpBody)
    return try XCTUnwrap((try JSONSerialization.jsonObject(with: body) as? [String: [String: Any]])?["json"])
  }

  func testASetLevelSendsAJSONNumberNotAString() throws {
    let request = WatchTilesWire.runRequest(
      hub: hub, token: "t", tile: tile(), action: "setLevel", value: .number(50), unlocked: false, locale: "en")
    let sent = try input(request)
    XCTAssertEqual(sent["action"] as? String, "setLevel")
    XCTAssertEqual(sent["value"] as? Double, 50)
    XCTAssertNil(sent["value"] as? String)
    let raw = String(decoding: try XCTUnwrap(request?.httpBody), as: UTF8.self)
    XCTAssertTrue(raw.contains(#""value":50"#), raw)
  }

  func testAModeSendsAString() throws {
    let sent = try input(
      WatchTilesWire.runRequest(hub: hub, token: "t", tile: tile(), action: "setMode", value: .text("away"), unlocked: false, locale: "en"))
    XCTAssertEqual(sent["value"] as? String, "away")
  }

  func testUnlockedIsStatedOnlyWhenPassed() throws {
    let locked = try input(WatchTilesWire.runRequest(hub: hub, token: "t", tile: tile(guarded: true), action: "turnOff", value: nil, unlocked: false, locale: "en"))
    XCTAssertNil(locked["unlocked"], "a guarded tile is not stated unlocked unless the caller says so")
    XCTAssertNil(locked["value"])
    let open = try input(WatchTilesWire.runRequest(hub: hub, token: "t", tile: tile(guarded: true), action: "turnOff", value: nil, unlocked: true, locale: "en"))
    XCTAssertEqual(open["unlocked"] as? Bool, true)
    // An unguarded tile can be stated too: the caller decides, the request does not infer.
    let plain = try input(WatchTilesWire.runRequest(hub: hub, token: "t", tile: tile(), action: "turnOff", value: nil, unlocked: true, locale: "en"))
    XCTAssertEqual(plain["unlocked"] as? Bool, true)
  }

  func testTheRefIsTheTilesAndTheAuthorityTheDevice() throws {
    let sent = try input(WatchTilesWire.runRequest(hub: hub, token: "t", tile: tile(), action: "turnOff", value: nil, unlocked: false, locale: "it"))
    XCTAssertEqual(sent["deviceId"] as? Int, 5)
    XCTAssertEqual((sent["ref"] as? [String: Any])?["kind"] as? String, "device")
    XCTAssertEqual(sent["locale"] as? String, "it")
  }

  func testNoRequestForAGatedTileOrACamera() {
    XCTAssertNil(WatchTilesWire.runRequest(hub: hub, token: "t", tile: tile(gated: true), action: "setLevel", value: .number(1), unlocked: false, locale: "en"))
    XCTAssertNil(WatchTilesWire.runRequest(hub: hub, token: "t", tile: tile(kind: "camera"), action: "setLevel", value: .number(1), unlocked: false, locale: "en"))
  }

  /// The hub takes the opposite of the primary as a TILE action. The request is built on the tile's own `runnable`, never on
  /// the extras gate: a tile whose extras are off (a camera) still sends the opposite of a runnable primary.
  func testTheOppositeOfThePrimaryIsSentAsATileActionNotThroughTheExtras() throws {
    for (primary, opposite) in [("turnOff", "turnOn"), ("lock", "unlock"), ("unlock", "lock"), ("open", "close"), ("close", "open")] {
      let tile = WatchTile(
        ref: .device(5), authority: 5, kind: "camera", name: "Front gate", stateText: "", value: nil, tone: .muted, guarded: false,
        primary: WatchTileAction(id: primary, label: "Go", confirm: nil, needsInput: false, local: false), primaryGated: false,
        secondary: [])
      XCTAssertFalse(tile.extrasRunnable)
      let sent = try input(WatchTilesWire.runRequest(hub: hub, token: "t", tile: tile, action: opposite, value: nil, unlocked: false, locale: "en"))
      XCTAssertEqual(sent["action"] as? String, opposite, "\(primary) -> \(opposite)")
      // Anything that is neither the primary nor its opposite still needs the extras gate.
      XCTAssertNil(WatchTilesWire.runRequest(hub: hub, token: "t", tile: tile, action: "setLevel", value: .number(1), unlocked: false, locale: "en"))
    }
  }

  func testTheOppositeOfAGatedPrimaryIsNotSent() {
    let gated = WatchTile(
      ref: .device(5), authority: 5, kind: "lock", name: "Front gate", stateText: "", value: nil, tone: .muted, guarded: false,
      primary: WatchTileAction(id: "lock", label: "Go", confirm: nil, needsInput: false, local: false), primaryGated: true, secondary: [])
    XCTAssertNil(WatchTilesWire.runRequest(hub: hub, token: "t", tile: gated, action: "unlock", value: nil, unlocked: false, locale: "en"))
  }

  func testTheWatchOverloadStillStatesUnlockedFromTheTile() throws {
    let guarded = try input(WatchTilesWire.runRequest(hub: hub, token: "t", tile: tile(guarded: true), locale: "en"))
    XCTAssertEqual(guarded["unlocked"] as? Bool, true)
    let plain = try input(WatchTilesWire.runRequest(hub: hub, token: "t", tile: tile(), locale: "en"))
    XCTAssertNil(plain["unlocked"])
  }
}
