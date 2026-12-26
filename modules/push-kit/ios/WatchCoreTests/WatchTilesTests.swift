import XCTest

@testable import PushKitCore
@testable import WatchCore

final class WatchTilesTests: XCTestCase {
  private let hub = URL(string: "https://hub.example.com/base/")!

  // MARK: fixtures

  private func tileJSON(
    ref: String = #"{"kind":"device","deviceId":12}"#, authority: Int = 12, name: String = "Porch door",
    kind: String = "lock", tone: String = "success", guarded: String = "true", primary: String? = nil, extra: String = ""
  ) -> String {
    let primary = primary ?? #"{"id":"unlock","label":{"key":"k","params":{},"text":"Unlock"},"confirm":"unlock","needsInput":false,"local":false}"#
    return """
      {"v":1,"ref":\(ref),"authority":\(authority),"kind":"\(kind)","name":"\(name)","tone":"\(tone)",
       "stateText":{"key":"s","params":{},"text":"Locked"},"value":null,"guarded":\(guarded),
       "primary":\(primary),"primaryGated":false\(extra)}
      """
  }

  private func answer(_ tiles: [String], extra: String = "") -> Data {
    Data(#"{"result":{"data":{"json":{"unchanged":false,"tiles":[\#(tiles.joined(separator: ","))],"revision":"r1"\#(extra)}}}}"#.utf8)
  }

  private func tile(_ json: String? = nil) throws -> WatchTile {
    guard case .tiles(let list, _) = WatchTilesWire.decodeTiles(status: 200, data: answer([json ?? tileJSON()])), let first = list.first
    else { throw XCTSkip("fixture did not decode") }
    return first
  }

  private func plainTile(id: Int = 3) throws -> WatchTile {
    try tile(
      tileJSON(
        ref: #"{"kind":"device","deviceId":\#(id)}"#, authority: id, name: "Lamp \(id)", kind: "light", guarded: "false",
        primary: #"{"id":"turnOn","label":{"key":"k","params":{},"text":"Turn on"},"confirm":null,"needsInput":false,"local":false}"#))
  }

  // MARK: decoding

  func testDecodesTheTileTheHubSends() throws {
    let decoded = try tile()
    XCTAssertEqual(decoded.id, "device:12")
    XCTAssertEqual(decoded.authority, 12)
    XCTAssertEqual(decoded.name, "Porch door")
    XCTAssertEqual(decoded.stateText, "Locked")
    XCTAssertEqual(decoded.tone, .success)
    XCTAssertTrue(decoded.guarded)
    XCTAssertEqual(decoded.primary, WatchTileAction(id: "unlock", label: "Unlock", confirm: .unlock, needsInput: false, local: false))
    XCTAssertTrue(decoded.runnable)
  }

  func testTileIconIsTheHubCatalogKey() throws {
    let decoded = try tile(tileJSON(extra: #","icon":"lock""#))
    XCTAssertEqual(decoded.icon, "lock")
    XCTAssertNotNil(CatalogIcons.path(for: decoded.icon))
  }

  func testMissingOrUnknownIconIsTheNeutralCircle() throws {
    XCTAssertEqual(try tile(tileJSON()).icon, ControlIcon.neutralKey)
    XCTAssertEqual(try tile(tileJSON(extra: #","icon":"not-in-this-catalog-zz""#)).icon, ControlIcon.neutralKey)
    XCTAssertNotNil(CatalogIcons.path(for: ControlIcon.neutralKey))
  }

  func testEveryToneResolvesToItsPaletteToken() {
    let p = Palette.dark
    XCTAssertEqual(WatchTilePalette.color(of: .success, in: p), p.success)
    XCTAssertEqual(WatchTilePalette.color(of: .warning, in: p), p.warning)
    XCTAssertEqual(WatchTilePalette.color(of: .danger, in: p), p.danger)
    XCTAssertEqual(WatchTilePalette.color(of: .primary, in: p), p.primary)
    XCTAssertEqual(WatchTilePalette.color(of: .info, in: p), p.info)
    XCTAssertEqual(WatchTilePalette.color(of: .heat, in: p), p.heat)
    XCTAssertEqual(WatchTilePalette.color(of: .muted, in: p), p.foregroundMuted)
  }

  func testUnknownToneWithNoLitAndUnknownFieldsAreIgnored() throws {
    let decoded = try tile(tileJSON(tone: "sparkly", extra: #","futureField":{"a":1},"state":"zzz""#))
    XCTAssertEqual(decoded.tone, .muted)
    XCTAssertEqual(decoded.name, "Porch door")
  }

  func testAMalformedTileIsDroppedAndTheRestSurvive() {
    let good = tileJSON()
    let noName = tileJSON(name: "")
    let badRef = tileJSON(ref: #"{"kind":"scene"}"#)
    let noState = #"{"ref":{"kind":"device","deviceId":4},"authority":4,"name":"x"}"#
    let result = WatchTilesWire.decodeTiles(status: 200, data: answer([good, noName, badRef, noState, "42", "null"]))
    guard case .tiles(let list, let revision) = result else { return XCTFail("expected tiles, got \(result)") }
    XCTAssertEqual(list.map(\.id), ["device:12"])
    XCTAssertEqual(revision, "r1")
  }

  func testAFlagTheHubForgotIsTheSafeReading() throws {
    let bare = #"{"ref":{"kind":"action","actionId":"a1"},"authority":9,"name":"Gate","stateText":{"text":"Ready"},"primary":{"id":"retry","label":{"text":"Run"}}}"#
    let decoded = try tile(bare)
    XCTAssertEqual(decoded.id, "action:a1")
    XCTAssertTrue(decoded.guarded)
    XCTAssertEqual(decoded.primary?.needsInput, true)
    XCTAssertFalse(decoded.runnable)
    XCTAssertTrue(decoded.opensPhone)
  }

  func testGarbageAndUnchangedAndStatuses() {
    XCTAssertEqual(WatchTilesWire.decodeTiles(status: 200, data: Data("nope".utf8)), .unavailable)
    XCTAssertEqual(WatchTilesWire.decodeTiles(status: 200, data: Data(#"{"result":{"data":{"json":{"unchanged":true}}}}"#.utf8)), .unchanged)
    XCTAssertEqual(WatchTilesWire.decodeTiles(status: 200, data: Data(#"{"result":{"data":{"json":{"unchanged":false}}}}"#.utf8)), .unavailable)
    // A 401 on the controls plane never reads as "unpaired": the watch stays paired and says controls are not here.
    XCTAssertEqual(WatchTilesWire.decodeTiles(status: 401, data: Data()), .unauthorized)
    XCTAssertEqual(WatchTilesWire.decodeTiles(status: 403, data: Data()), .unauthorized)
    XCTAssertEqual(WatchTilesWire.decodeTiles(status: 404, data: Data()), .unauthorized)
    XCTAssertEqual(WatchTilesWire.decodeTiles(status: 503, data: Data()), .unavailable)
  }

  // MARK: requests

  func testTilesRequestIsAGetWithTheBearerAndNoCredentialInTheURL() throws {
    let request = try XCTUnwrap(WatchTilesWire.tilesRequest(hub: hub, token: "secret-token", cameraId: 7, locale: "it"))
    XCTAssertEqual(request.httpMethod, "GET")
    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer secret-token")
    let url = try XCTUnwrap(request.url)
    XCTAssertEqual(url.path, "/base/trpc/deviceTiles.getCameraTiles")
    XCTAssertFalse(url.absoluteString.contains("secret-token"))
    let input = try XCTUnwrap(URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "input" }?.value)
    let json = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(input.utf8)) as? [String: [String: Any]])
    XCTAssertEqual(json["json"]?["deviceId"] as? Int, 7)
    XCTAssertEqual(json["json"]?["locale"] as? String, "it")
    XCTAssertNil(WatchTilesWire.tilesRequest(hub: hub, token: "t", cameraId: 0, locale: "en"))
    XCTAssertNil(WatchTilesWire.tilesRequest(hub: URL(string: "http://hub.example.com")!, token: "t", cameraId: 7, locale: "en"))
  }

  func testRunRequestNamesTheTileAndItsActionNeverACapOrAnArgument() throws {
    let plain = try plainTile()
    let request = try XCTUnwrap(WatchTilesWire.runRequest(hub: hub, token: "secret-token", tile: plain, locale: "en"))
    XCTAssertEqual(request.httpMethod, "POST")
    XCTAssertEqual(request.url?.path, "/base/trpc/deviceTiles.run")
    XCTAssertNil(request.url?.query)
    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer secret-token")
    let body = try XCTUnwrap(try JSONSerialization.jsonObject(with: XCTUnwrap(request.httpBody)) as? [String: [String: Any]])
    let input = try XCTUnwrap(body["json"])
    XCTAssertEqual(input["deviceId"] as? Int, 3)
    XCTAssertEqual(input["action"] as? String, "turnOn")
    XCTAssertEqual((input["ref"] as? [String: Any])?["kind"] as? String, "device")
    XCTAssertNil(input["unlocked"], "an unguarded tile states nothing about the lock")
  }

  func testAGuardedRunStatesUnlockedAndALinkedActionRunsOnTheCamera() throws {
    let guarded = try XCTUnwrap(WatchTilesWire.runRequest(hub: hub, token: "t", tile: try tile(), locale: "en"))
    let guardedInput = try XCTUnwrap((try JSONSerialization.jsonObject(with: XCTUnwrap(guarded.httpBody)) as? [String: [String: Any]])?["json"])
    XCTAssertEqual(guardedInput["unlocked"] as? Bool, true)

    let action = try tile(
      tileJSON(
        ref: #"{"kind":"action","actionId":"a1"}"#, authority: 7, guarded: "false",
        primary: #"{"id":"retry","label":{"text":"Run"},"confirm":null,"needsInput":false,"local":false}"#))
    let request = try XCTUnwrap(WatchTilesWire.runRequest(hub: hub, token: "t", tile: action, locale: "en"))
    let input = try XCTUnwrap((try JSONSerialization.jsonObject(with: XCTUnwrap(request.httpBody)) as? [String: [String: Any]])?["json"])
    XCTAssertEqual(input["deviceId"] as? Int, 7)
    XCTAssertEqual((input["ref"] as? [String: Any])?["actionId"] as? String, "a1")
  }

  func testNoRunRequestForATileTheWatchCannotRun() throws {
    let needsInput = try tile(tileJSON(primary: #"{"id":"unlock","label":{"text":"Unlock"},"confirm":null,"needsInput":true,"local":false}"#))
    XCTAssertNil(WatchTilesWire.runRequest(hub: hub, token: "t", tile: needsInput, locale: "en"))
    let none = try tile(tileJSON(primary: "null"))
    XCTAssertNil(WatchTilesWire.runRequest(hub: hub, token: "t", tile: none, locale: "en"))
  }

  func testLocaleIsTheFirstShippedLanguage() {
    XCTAssertEqual(WatchTilesWire.locale(preferredLanguages: ["it-IT"]), "it")
    XCTAssertEqual(WatchTilesWire.locale(preferredLanguages: ["fr-FR", "it"]), "en")
    XCTAssertEqual(WatchTilesWire.locale(preferredLanguages: []), "en")
  }

  // MARK: run results

  private func run(_ json: String, status: Int = 200) -> WatchRunOutcome {
    WatchTilesWire.decodeRun(status: status, data: Data(#"{"result":{"data":{"json":\#(json)}}}"#.utf8))
  }

  func testRunResultMapping() throws {
    let body = "{\"status\":\"ok\",\"pending\":true,\"tile\":\(tileJSON())}"
    guard case .done(let tile, let pending) = run(body) else { return XCTFail("expected done") }
    XCTAssertEqual(tile?.id, "device:12")
    XCTAssertTrue(pending)
    XCTAssertEqual(run(#"{"status":"ok","pending":false,"tile":null}"#), .done(tile: nil, pending: false))
    XCTAssertEqual(run(#"{"status":"refused","reason":"phone-locked"}"#), .refused(.phoneLocked))
    XCTAssertEqual(run(#"{"status":"refused","reason":"stale"}"#), .refused(.stale))
    XCTAssertEqual(run(#"{"status":"refused","reason":"something-new"}"#), .refused(.unavailable))
    XCTAssertEqual(run(#"{"status":"future"}"#), .unavailable)
    XCTAssertEqual(WatchTilesWire.decodeRun(status: 200, data: Data("x".utf8)), .unavailable)
    XCTAssertEqual(WatchTilesWire.decodeRun(status: 500, data: Data()), .unavailable)
    XCTAssertEqual(WatchTilesWire.decodeRun(status: 403, data: Data()), .refused(.noAccess))
    XCTAssertEqual(WatchTilesWire.decodeRun(status: 401, data: Data()), .unavailable)
  }

  // MARK: rows

  func testAtMostThreeRowsThenOpenOnPhone() throws {
    let tiles = try (1...5).map { try plainTile(id: $0) }
    let listing = WatchTileRows.listing(tiles)
    XCTAssertEqual(listing.shown.map(\.id), ["device:1", "device:2", "device:3"])
    XCTAssertTrue(listing.overflow)
    let exactly = WatchTileRows.listing(Array(tiles.prefix(3)))
    XCTAssertEqual(exactly.shown.count, 3)
    XCTAssertFalse(exactly.overflow)
  }

  func testRowsAppearOnlyAfterTheQueryAnswered() throws {
    XCTAssertEqual(WatchTileRows.presentation(for: nil), .hidden)
    XCTAssertEqual(WatchTileRows.presentation(for: .unavailable), .hidden)
    XCTAssertEqual(WatchTileRows.presentation(for: .unpaired), .hidden)
    XCTAssertEqual(WatchTileRows.presentation(for: .tiles([], revision: nil)), .hidden)
    XCTAssertEqual(WatchTileRows.presentation(for: .unauthorized), .controlsUnavailable)
    guard case .rows(let listing) = WatchTileRows.presentation(for: .tiles([try plainTile()], revision: "r")) else {
      return XCTFail("expected rows")
    }
    XCTAssertEqual(listing.shown.count, 1)
  }

  func testRunHandsBackTheNewTileInPlace() throws {
    let before = [try plainTile(id: 1), try plainTile(id: 2)]
    let after = try tile(tileJSON(ref: #"{"kind":"device","deviceId":2}"#, authority: 2, name: "Lamp 2 now", guarded: "false"))
    XCTAssertEqual(WatchTileRows.replacing(before, with: after).map(\.name), ["Lamp 1", "Lamp 2 now"])
    XCTAssertEqual(WatchTileRows.replacing(before, with: nil), before)
  }

  // MARK: state machine

  func testAnUnguardedTapRunsAtOnceAndSettlesDone() throws {
    var board = WatchRowBoard()
    let lamp = try plainTile()
    XCTAssertEqual(board.tap(lamp), .run)
    XCTAssertEqual(board.phase(of: lamp.id), .running)
    XCTAssertEqual(board.tap(lamp), .none, "a second tap while running sends nothing")
    board.finish(lamp.id, .done(tile: nil, pending: false))
    XCTAssertEqual(board.phase(of: lamp.id), .done)
  }

  func testAFailureShowsDangerAndRetryRunsAgain() throws {
    var board = WatchRowBoard()
    let lamp = try plainTile()
    _ = board.tap(lamp)
    board.finish(lamp.id, .unavailable)
    XCTAssertEqual(board.phase(of: lamp.id), .failed(.unavailable))
    let look = WatchRowText.look(of: lamp, phase: board.phase(of: lamp.id), preferredLanguages: ["en"])
    XCTAssertEqual(look.tone, .danger)
    XCTAssertEqual(look.pill, .retry)
    XCTAssertEqual(look.line, "Did not respond")
    XCTAssertEqual(board.tap(lamp), .run)
    XCTAssertEqual(board.phase(of: lamp.id), .running)
  }

  func testARefusalNamesItsReason() throws {
    var board = WatchRowBoard()
    let lamp = try plainTile()
    _ = board.tap(lamp)
    board.finish(lamp.id, .refused(.noAccess))
    XCTAssertEqual(WatchRowText.look(of: lamp, phase: board.phase(of: lamp.id), preferredLanguages: ["en"]).line, "Not allowed")
    XCTAssertEqual(WatchRowText.look(of: lamp, phase: board.phase(of: lamp.id), preferredLanguages: ["it"]).line, "Non consentito")
  }

  /// planning#1622: the hub says why an arm armed nothing. A reason this build does not know keeps the general text.
  func testAnArmThatArmedNothingSaysWhy() throws {
    let alarm = try tile()
    for (reason, en, it) in [
      ("outside-schedule", "Not armed: out of hours", "Non inserito: fuori orario"),
      ("changed-meanwhile", "Not armed: the alarm changed", "Non inserito: già cambiato"),
      ("open-devices", "Not armed: sensor open", "Non inserito: varco aperto"),
      ("a-reason-of-a-newer-hub", "Did not respond", "Non ha risposto"),
    ] {
      let outcome = run("{\"status\":\"refused\",\"reason\":\"\(reason)\"}")
      guard case .refused(let refusal) = outcome else { return XCTFail("\(reason): expected a refusal, got \(outcome)") }
      for (language, line) in [("en", en), ("it", it)] {
        let look = WatchRowText.look(of: alarm, phase: .failed(.refused(refusal)), preferredLanguages: [language])
        XCTAssertEqual(look.line, line)
        XCTAssertEqual(look.pill, .retry)
      }
      let changed = reason == "changed-meanwhile"
      XCTAssertEqual(
        WatchHomeSettle.action(for: alarm, outcome: outcome), changed ? .rereadDevice(12) : .none,
        "\(reason): only a row that shows an old state is read again")
    }
  }

  func testAGuardedTapSendsNothingUntilConfirmed() throws {
    var board = WatchRowBoard()
    let door = try tile()
    XCTAssertEqual(board.tap(door), .confirm)
    XCTAssertEqual(board.phase(of: door.id), .confirming)
    XCTAssertEqual(board.tap(door), .none)
    // A late answer cannot move a row that was never running.
    board.finish(door.id, .done(tile: nil, pending: false))
    XCTAssertEqual(board.phase(of: door.id), .confirming)
    XCTAssertEqual(board.confirm(door.id), .run)
    XCTAssertEqual(board.phase(of: door.id), .running)
  }

  func testCancelLeavesTheRowUntouchedAndConfirmAfterCancelIsRefused() throws {
    var board = WatchRowBoard()
    let door = try tile()
    _ = board.tap(door)
    board.cancel(door.id)
    XCTAssertEqual(board.phase(of: door.id), .idle)
    XCTAssertEqual(board.confirm(door.id), .none, "a dismissed sheet cannot run")
    XCTAssertEqual(board.phase(of: door.id), .idle)
  }

  func testAModelThatAsksToConfirmGuardsAnUnguardedTile() throws {
    var board = WatchRowBoard()
    let garage = try tile(
      tileJSON(guarded: "false", primary: #"{"id":"open","label":{"text":"Open"},"confirm":"garage-open","needsInput":false,"local":false}"#))
    XCTAssertEqual(board.tap(garage), .confirm)
  }

  func testAnActionThatNeedsInputOpensThePhoneAndRunsNothing() throws {
    var board = WatchRowBoard()
    let input = try tile(tileJSON(guarded: "false", primary: #"{"id":"unlock","label":{"text":"Unlock"},"confirm":null,"needsInput":true,"local":false}"#))
    XCTAssertEqual(board.tap(input), .openPhone)
    XCTAssertEqual(board.phase(of: input.id), .idle)
    let readOnly = try tile(tileJSON(guarded: "false", primary: "null"))
    XCTAssertEqual(board.tap(readOnly), .none)
  }

  func testOnlyOneConfirmSheetAtATime() throws {
    var board = WatchRowBoard()
    let door = try tile()
    let garage = try tile(tileJSON(ref: #"{"kind":"device","deviceId":13}"#, authority: 13, name: "Garage"))
    _ = board.tap(door)
    _ = board.tap(garage)
    XCTAssertEqual(board.phase(of: door.id), .idle)
    XCTAssertEqual(board.phase(of: garage.id), .confirming)
  }

  // MARK: words

  func testConfirmSheetWordsInBothLanguages() throws {
    let door = try tile()
    XCTAssertEqual(WatchRowText.text(.confirmQuestion(action: "Unlock", device: "Porch door"), preferredLanguages: ["en"]), "Unlock Porch door?")
    XCTAssertEqual(WatchRowText.consequence(of: door, preferredLanguages: ["en"]), "It will be unlocked now.")
    XCTAssertEqual(WatchRowText.consequence(of: door, preferredLanguages: ["it"]), "Verrà sbloccato subito.")
    XCTAssertEqual(WatchRowText.text(.controlsUnavailable, preferredLanguages: ["it"]), "Comandi · Apri su iPhone")
    XCTAssertEqual(WatchRowText.text(.cancel, preferredLanguages: ["en"]), "Cancel")
  }

  func testTheConsequenceComesFromTheHubsConfirmKindNeverFromTheActionId() throws {
    func door(action: String, confirm: String, guarded: Bool = true) throws -> WatchTile {
      try tile(
        tileJSON(
          guarded: guarded ? "true" : "false",
          primary: #"{"id":"\#(action)","label":{"text":"Go"},"confirm":\#(confirm),"needsInput":false,"local":false}"#))
    }
    let en = ["en"]
    XCTAssertEqual(WatchRowText.consequence(of: try door(action: "unlock", confirm: #""unlock""#), preferredLanguages: en), "It will be unlocked now.")
    XCTAssertEqual(WatchRowText.consequence(of: try door(action: "turnOff", confirm: #""disarm""#), preferredLanguages: en), "The alarm will be disarmed now.")
    XCTAssertEqual(WatchRowText.consequence(of: try door(action: "open", confirm: #""garage-open""#), preferredLanguages: en), "It will open now.")
    // The word is a garage door's, a gate's and a door's alike: the question above names the device, this line names no kind.
    XCTAssertEqual(WatchRowText.consequence(of: try door(action: "open", confirm: #""garage-open""#), preferredLanguages: ["it"]), "Si aprirà subito.")
    // No confirm kind: the generic line, whatever the action id says (a guarded `open` or `unlock` included).
    XCTAssertEqual(WatchRowText.consequence(of: try door(action: "open", confirm: "null"), preferredLanguages: en), "It will run now.")
    XCTAssertEqual(WatchRowText.consequence(of: try door(action: "unlock", confirm: "null"), preferredLanguages: en), "It will run now.")
    // A kind this build does not know still asks, with the generic line.
    let future = try door(action: "unlock", confirm: #""something-new""#, guarded: false)
    XCTAssertTrue(future.needsConfirm)
    XCTAssertEqual(WatchRowText.consequence(of: future, preferredLanguages: en), "It will run now.")
  }

  func testAControlsCallNeverUnpairsOnA401() {
    // No reason stated (a tRPC 401), a stated one, and "rotated": all `rejected` on the controls plane.
    XCTAssertEqual(WatchHubWire.bearerVerdict(status: 401, refusalReason: nil, plane: .controls), .rejected)
    XCTAssertEqual(WatchHubWire.bearerVerdict(status: 401, refusalReason: "revoked", plane: .controls), .rejected)
    XCTAssertEqual(WatchHubWire.bearerVerdict(status: 401, refusalReason: "rotated", plane: .controls), .rejected)
    XCTAssertEqual(WatchHubWire.bearerVerdict(status: 200, refusalReason: nil, plane: .controls), .ok)
    XCTAssertEqual(WatchHubWire.bearerVerdict(status: 403, refusalReason: nil, plane: .controls), .other)
    // The live plane keeps its decisions.
    XCTAssertEqual(WatchHubWire.bearerVerdict(status: 401, refusalReason: nil), .unpaired)
    XCTAssertEqual(WatchHubWire.bearerVerdict(status: 401, refusalReason: "rotated"), .staleToken)
  }

  func testRowLookAtRestShowsTheStateAndThePrimaryPill() throws {
    let lamp = try plainTile()
    let look = WatchRowText.look(of: lamp, phase: .idle, preferredLanguages: ["en"])
    XCTAssertEqual(look.line, "Locked")
    XCTAssertEqual(look.pill, .action("Turn on"))
    XCTAssertEqual(WatchRowText.look(of: lamp, phase: .running, preferredLanguages: ["en"]).pill, .spinner)
  }
}
