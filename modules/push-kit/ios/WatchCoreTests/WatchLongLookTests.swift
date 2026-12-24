import XCTest

@testable import PushKitCore
@testable import WatchCore

final class WatchLongLookTests: XCTestCase {
  private func info(_ kinds: [(String, String)], grant: Bool = false) -> [AnyHashable: Any] {
    var value: [AnyHashable: Any] = [PushKitUserInfo.media: kinds.map { ["kind": $0.0, "path": $0.1] }]
    if grant { value[PushKitUserInfo.liveGrantPath] = "live/dlv_AbCdEfGhIjKlMnOpQrStUv" }
    return value
  }

  private let mixed: [(String, String)] = [
    ("IMAGE", "artifact:art_IMAGE"), ("VIDEO", "artifact:art_VIDEO"), ("IMAGE", "artifact:art_IMAGE1"), ("GIF", "artifact:art_GIF"),
    ("AUDIO", "artifact:art_AUDIO"),
  ]

  func testOrderAndDefaultAreThePhonesOwn() {
    let model = WatchLongLook.model(userInfo: info(mixed, grant: true))
    XCTAssertEqual(model.tiles.map(\.kind), [.live, .still, .gif, .clip, .audio, .otherStill])
    XCTAssertEqual(model.defaultID, "m0")
    XCTAssertTrue(model.showsStrip)
    // The same list through the phone's own builder gives the same tiles.
    let direct = MediaTileModel.build(items: MediaHandOver.items(fromUserInfo: info(mixed)), hasLive: true)
    XCTAssertEqual(model, direct)
  }

  func testNoGrantNoLiveTileAndOneTileNoStrip() {
    let one = WatchLongLook.model(userInfo: info([("IMAGE", "artifact:art_IMAGE")]))
    XCTAssertEqual(one.tiles.map(\.kind), [.still])
    XCTAssertFalse(one.showsStrip)
    XCTAssertTrue(WatchLongLook.model(userInfo: [:]).tiles.isEmpty)
  }

  func testOnlyStillsAreFetchedAtOpenAndTheRestAreDisabled() {
    let model = WatchLongLook.model(userInfo: info(mixed, grant: true))
    let fetched = model.tiles.filter { WatchTilePolicy.fetchesAtOpen($0.kind) }.map(\.id)
    XCTAssertEqual(fetched, ["m0", "m2"])
    // Live is shown but never fetched at open: it waits for a tap (a swipe or a grid never wakes a camera).
    for tile in model.tiles where !WatchTilePolicy.fetchesAtOpen(tile.kind) && tile.kind != .live && tile.kind != .gif {
      XCTAssertEqual(WatchTilePolicy.initialState(for: tile.kind), .disabled)
    }
    XCTAssertFalse(WatchTilePolicy.fetchesAtOpen(.live))
    XCTAssertEqual(WatchTilePolicy.initialState(for: .live), .idle)
    XCTAssertEqual(WatchTilePolicy.initialState(for: .still), .idle)
  }

  func testStatusMappingAndRetryRule() {
    XCTAssertEqual(WatchTilePolicy.state(forStatus: 200), .ready)
    XCTAssertEqual(WatchTilePolicy.state(forStatus: 404), .gone)
    XCTAssertEqual(WatchTilePolicy.state(forStatus: 410), .gone)
    XCTAssertEqual(WatchTilePolicy.state(forStatus: 503), .failed)
    XCTAssertTrue(WatchTilePolicy.retries(.failed))
    XCTAssertTrue(WatchTilePolicy.retries(.unreachable))
    XCTAssertFalse(WatchTilePolicy.retries(.gone))
    XCTAssertFalse(WatchTilePolicy.retries(.notPaired))
    XCTAssertFalse(WatchTilePolicy.retries(.disabled))
  }

  func testSceneStateFromTheFetchedTilesOnly() {
    let tiles = WatchLongLook.model(userInfo: info(mixed)).tiles
    func scene(_ s: WatchTileState, _ t: WatchTileState) -> WatchSceneState {
      WatchLongLook.scene(tiles: tiles, states: ["m0": s, "m2": t, "m1": .disabled])
    }
    XCTAssertEqual(scene(.ready, .gone), .normal)
    XCTAssertEqual(scene(.gone, .gone), .noLongerAvailable)
    XCTAssertEqual(scene(.unreachable, .unreachable), .homeUnreachable)
    XCTAssertEqual(scene(.unreachable, .ready), .normal)
    XCTAssertEqual(scene(.notPaired, .ready), .notPaired)
    XCTAssertEqual(WatchLongLook.scene(tiles: [], states: [:]), .normal)
  }

  func testPagerStepsAndClamps() {
    let model = WatchLongLook.model(userInfo: info(mixed, grant: true))
    XCTAssertEqual(WatchLongLook.step(from: "live", in: model, by: -1), "live")
    XCTAssertEqual(WatchLongLook.step(from: "live", in: model, by: 1), "m0")
    XCTAssertEqual(WatchLongLook.step(from: "m2", in: model, by: 1), "m2")
    XCTAssertEqual(WatchLongLook.step(from: nil, in: model, by: 1), "m0")
    XCTAssertNil(WatchLongLook.step(from: nil, in: MediaTileModel.build(items: [], hasLive: false), by: 1))
  }

  func testMissedNeedsBothFactsAndDropsOnlyAnswerButtons() {
    let now = Date(timeIntervalSince1970: 1_000)
    XCTAssertFalse(WatchLongLook.isMissed(sentAt: nil, ttlSeconds: 30, now: now))
    XCTAssertFalse(WatchLongLook.isMissed(sentAt: now, ttlSeconds: nil, now: now))
    XCTAssertFalse(WatchLongLook.isMissed(sentAt: now.addingTimeInterval(-30), ttlSeconds: 30, now: now))
    // Inside the clock-skew margin (ttl + 60 s) it is still not missed.
    XCTAssertFalse(WatchLongLook.isMissed(sentAt: now.addingTimeInterval(-31), ttlSeconds: 30, now: now))
    XCTAssertFalse(WatchLongLook.isMissed(sentAt: now.addingTimeInterval(-90), ttlSeconds: 30, now: now))
    XCTAssertTrue(WatchLongLook.isMissed(sentAt: now.addingTimeInterval(-91), ttlSeconds: 30, now: now))
    XCTAssertFalse(WatchLongLook.keepsAction(.rule, missed: true))
    XCTAssertTrue(WatchLongLook.keepsAction(.rule, missed: false))
    XCTAssertTrue(WatchLongLook.keepsAction(.markAsRead, missed: true))
    let buttons: [[String: Any]] = [
      ["id": "a", "type": "RULE", "title": "Open", "rule": "open"],
      ["id": "b", "type": "MARK_AS_READ", "title": "Read"],
    ]
    let userInfo: [AnyHashable: Any] = [PushKitUserInfo.buttons: buttons]
    XCTAssertEqual(WatchLongLook.droppedActionIdentifiers(userInfo: userInfo, missed: true), ["a"])
    XCTAssertTrue(WatchLongLook.droppedActionIdentifiers(userInfo: userInfo, missed: false).isEmpty)
  }

  /// planning#1557: the system's buttons keep their identifiers, so a duration tapped there is the action it always was.
  func testTheLongLookHidesTheDurationsUntilMuteIsOpen() {
    let userInfo: [AnyHashable: Any] = [
      PushKitUserInfo.buttons: [
        ["id": "pk.0", "type": "MARK_AS_READ", "title": "Mark as read", "typed": true],
        ["id": "pk.1", "type": "SNOOZE", "title": "Mute 30 min", "typed": true, "minutes": 30],
        ["id": "pk.2", "type": "BACKGROUND_CALL", "title": "Mute this subject", "value": "POST::https://hub.example/x"],
        ["id": "pk.3", "type": "SNOOZE", "title": "Mute 2 h", "typed": true, "minutes": 120],
      ]
    ]
    let system = ["pk.0", "pk.1", "pk.2", "pk.3"]
    XCTAssertTrue(WatchLongLook.offersMute(system, userInfo: userInfo))
    XCTAssertEqual(WatchLongLook.systemActions(system, userInfo: userInfo, choosingMute: false), ["pk.0", "pk.2"])
    XCTAssertEqual(WatchLongLook.systemActions(system, userInfo: userInfo, choosingMute: true), ["pk.1", "pk.3"])
    // The system shows no duration for this notification: no Mute button, and nothing is ever hidden.
    XCTAssertFalse(WatchLongLook.offersMute(["pk.0", "pk.2"], userInfo: userInfo))
    for choosing in [false, true] {
      XCTAssertEqual(WatchLongLook.systemActions(["pk.0", "pk.2"], userInfo: userInfo, choosingMute: choosing), ["pk.0", "pk.2"])
    }
  }

  func testTextsInBothLanguages() {
    XCTAssertEqual(WatchText.text(.pairWatch, preferredLanguages: ["it-IT"]), "Abbina l'orologio dall'app su iPhone")
    XCTAssertEqual(WatchText.text(.missed(event: "doorbell"), preferredLanguages: ["en"]), "Missed: doorbell")
    XCTAssertEqual(WatchText.paneNotice(for: .gone, preferredLanguages: ["en"]), "No longer available")
    XCTAssertNil(WatchText.paneNotice(for: .ready))
    XCTAssertEqual(WatchLongLook.ageText(seconds: 5, preferredLanguages: ["en"]), "now")
    XCTAssertEqual(WatchLongLook.ageText(seconds: 7_300, preferredLanguages: ["it"]), "2 h fa")
    XCTAssertEqual(WatchTilePolicy.badge(for: .gif), .gif)
    XCTAssertNil(WatchTilePolicy.badge(for: .still))
  }

  func testMediaRequestCarriesTheBearerAndNamesTheArtifact() throws {
    let hub = URL(string: "https://hub.example.com:8080/base/")!
    let request = try XCTUnwrap(
      WatchHubWire.mediaRequest(hub: hub, token: "tok", path: "artifact:art_rule1.x7", mediaType: "IMAGE"))
    XCTAssertEqual(
      request.url?.absoluteString,
      "https://hub.example.com:8080/base/addon/artifacts/a/art_rule1.x7")
    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer tok")
    XCTAssertEqual(request.httpMethod, "GET")
    XCTAssertNil(request.url?.query)
    XCTAssertNil(WatchHubWire.mediaRequest(hub: hub, token: "t", path: "live/dlv_AbCdEfGhIjKlMnOpQrStUv", mediaType: "IMAGE"))
    XCTAssertNil(WatchHubWire.mediaRequest(hub: hub, token: "t", path: "artifact:../x", mediaType: "IMAGE"))
    XCTAssertNil(WatchHubWire.mediaRequest(hub: hub, token: "t", path: "media/d1/IMAGE", mediaType: "IMAGE"))
  }

  func testNoBearerCallTravelsInTheClear() throws {
    let plain = URL(string: "http://hub.example.com/")!
    XCTAssertNil(WatchHubWire.hubURL("http://hub.example.com"))
    XCTAssertNotNil(WatchHubWire.hubURL("https://hub.example.com"))
    XCTAssertNil(WatchHubWire.mediaRequest(hub: plain, token: "t", path: "artifact:art_IMAGE", mediaType: "IMAGE"))
    XCTAssertNil(WatchHubWire.credentialRequest(hub: plain, token: "t"))
    XCTAssertNil(WatchHubWire.liveSessionRequest(hub: plain, token: "t", cameraId: 1, width: 320, fps: 2))
    XCTAssertNil(WatchHubWire.liveFrameRequest(hub: plain, token: "t", cameraId: 1, sid: "s", after: nil))
    XCTAssertNil(WatchHubWire.liveCloseRequest(hub: plain, token: "t", cameraId: 1, sid: "s"))
    let body = WatchHubWire.ReportBody(
      installationId: "i", atMs: 1, batteryPercent: nil, charging: nil, foreground: true)
    XCTAssertNil(WatchHubWire.reportRequest(hub: plain, token: "t", report: body))
    XCTAssertNil(
      WatchHubWire.pairRequest(
        hub: plain, grant: "g", installationId: "i",
        facts: WatchHubWire.DeviceFacts(name: "n", model: "m", osName: "o", osVersion: "1", appVersion: "1"),
        replaceDeviceId: nil))
  }

  func testBoardClaimsOnceAndAppliesResults() {
    let tiles = WatchLongLook.model(userInfo: info(mixed, grant: true)).tiles
    var board = WatchTileBoard(tiles: tiles)
    XCTAssertTrue(board.begin("m0"))
    XCTAssertEqual(board.state(of: "m0"), .loading)
    XCTAssertFalse(board.begin("m0"), "a second tap while loading is refused")
    XCTAssertFalse(board.begin("m1"), "a disabled tile is never claimed")
    board.finish("m0", .body(status: 200, decodable: false))
    XCTAssertEqual(board.state(of: "m0"), .failed)
    XCTAssertTrue(board.begin("m0"))
    board.finish("m0", .oversize)
    XCTAssertEqual(board.state(of: "m0"), .failed)
    XCTAssertTrue(board.begin("m0"))
    board.finish("m0", .body(status: 200, decodable: true))
    XCTAssertEqual(board.state(of: "m0"), .ready)
    XCTAssertFalse(board.begin("m0"))
    XCTAssertTrue(board.begin("m2"))
    board.finish("m2", .body(status: 410, decodable: false))
    XCTAssertEqual(board.state(of: "m2"), .gone)
    XCTAssertFalse(board.begin("m2"), "a gone tile is never fetched again")
  }

  func testUnpairedMarksOnlyTheFetchableTilesThatAreNotReady() {
    let tiles = WatchLongLook.model(userInfo: info(mixed, grant: true)).tiles
    var board = WatchTileBoard(tiles: tiles)
    board.showLocal("m0")
    XCTAssertTrue(board.begin("m2"))
    board.finish("m2", .unpaired)
    XCTAssertEqual(board.state(of: "m0"), .ready)
    XCTAssertEqual(board.state(of: "m2"), .notPaired)
    XCTAssertEqual(board.state(of: "m1"), .disabled)
    XCTAssertFalse(board.begin("m2"))
    var empty = WatchTileBoard(tiles: tiles)
    XCTAssertTrue(empty.begin("m0"))
    empty.finish("m0", .unreachable)
    XCTAssertEqual(empty.state(of: "m0"), .unreachable)
    XCTAssertTrue(empty.begin("m0"), "unreachable retries on a tap")
  }

  // MARK: payload facts, widths, byte hints, chunked body

  func testMissedReadsTheDeliveryFactsAndAbsentKeysAreNotMissed() {
    let now = Date(timeIntervalSince1970: 2_000)
    XCTAssertFalse(WatchLongLook.isMissed(facts: .unknown, now: now))
    XCTAssertFalse(WatchLongLook.isMissed(facts: DeliveryFacts(sentAt: now.addingTimeInterval(-500)), now: now))
    XCTAssertFalse(WatchLongLook.isMissed(facts: DeliveryFacts(ttlSeconds: 10), now: now))
    let late = DeliveryFacts(sentAt: now.addingTimeInterval(-100), ttlSeconds: 30)
    XCTAssertTrue(WatchLongLook.isMissed(facts: late, now: now))
    // The same facts as they arrive in the mirrored notification's userInfo.
    let info: [AnyHashable: Any] = [PushKitUserInfo.delivery: ["sentAt": 1_900_000.0, "ttl": 30.0]]
    XCTAssertTrue(WatchLongLook.isMissed(facts: DeliveryHandOver.facts(fromUserInfo: info), now: now))
  }

  func testAGifIsShownOnTheWatchFetchedOnSelectionAtThePaneWidth() {
    XCTAssertTrue(WatchTilePolicy.isShownOnWatch(.gif))
    XCTAssertEqual(WatchTilePolicy.initialState(for: .gif), .idle)
    XCTAssertFalse(WatchTilePolicy.fetchesAtOpen(.gif), "a GIF waits for its first selection")
    XCTAssertTrue(WatchTilePolicy.fetchesOnSelection(.gif))
    XCTAssertFalse(WatchTilePolicy.fetchesOnSelection(.still))
    XCTAssertFalse(WatchTilePolicy.fetchesOnSelection(.clip))
    XCTAssertEqual(WatchTilePolicy.openWidth(for: .gif), WatchHubWire.StillWidth.pane)
    XCTAssertFalse(WatchTilePolicy.isShownOnWatch(.clip))
    XCTAssertFalse(WatchTilePolicy.isShownOnWatch(.audio))
  }

  func testGifFramePlanKeepsAnimationsWithinBudgetAndFallsBackToOneFrame() throws {
    let plan = try XCTUnwrap(WatchTilePolicy.gifFramePlan(frameCount: 60, width: 480, height: 270))
    XCTAssertGreaterThan(plan.frameIndices.count, 1)
    XCTAssertLessThanOrEqual(plan.frameIndices.count, WatchTilePolicy.gifMaxFrames)
    XCTAssertLessThanOrEqual(plan.decodedBytes, WatchTilePolicy.gifWatchByteBudget, "thinned until it fits")
    XCTAssertLessThanOrEqual(plan.maxPixelSize, WatchTilePolicy.gifFrameMaxPixels)
    XCTAssertEqual(plan.frameIndices.first, 0)
    XCTAssertEqual(plan.frameIndices, plan.frameIndices.sorted())
    XCTAssertEqual(Set(plan.frameIndices).count, plan.frameIndices.count)
    XCTAssertNil(WatchTilePolicy.gifFramePlan(frameCount: 1, width: 480, height: 270), "one frame is a still")
    XCTAssertNil(WatchTilePolicy.gifFramePlan(frameCount: 0, width: 480, height: 270))
    XCTAssertNil(WatchTilePolicy.gifFramePlan(frameCount: 30, width: 480, height: 270, budget: 100_000))
  }

  func testAGifThatIsTheDefaultOrTheOnlyTileIsFetchedAtOpen() {
    let only = WatchLongLook.model(userInfo: info([("GIF", "artifact:art_GIF")]))
    XCTAssertEqual(WatchTilePolicy.selectedAtOpenFetch(only), "m0")
    let withStill = WatchLongLook.model(userInfo: info(mixed))
    XCTAssertNil(WatchTilePolicy.selectedAtOpenFetch(withStill), "a still default is fetched by the open itself")
    XCTAssertNil(WatchTilePolicy.selectedAtOpenFetch(WatchLongLook.model(userInfo: [:])))
  }

  func testAFailedGifIsRetriedByATapNeverByASelection() {
    XCTAssertTrue(WatchTilePolicy.startsOnSelection(.gif, state: .idle))
    XCTAssertTrue(WatchTilePolicy.startsOnTap(.gif, state: .idle), "tapping a GIF never fetched starts it")
    for state in [WatchTileState.failed, .unreachable] {
      XCTAssertFalse(WatchTilePolicy.startsOnSelection(.gif, state: state), "a swipe back does not refetch")
      XCTAssertTrue(WatchTilePolicy.startsOnTap(.gif, state: state))
    }
    for state in [WatchTileState.loading, .ready, .gone, .notPaired] {
      XCTAssertFalse(WatchTilePolicy.startsOnSelection(.gif, state: state))
      XCTAssertFalse(WatchTilePolicy.startsOnTap(.gif, state: state))
    }
    XCTAssertFalse(WatchTilePolicy.startsOnTap(.still, state: .idle), "only a GIF starts from idle")
    XCTAssertTrue(WatchTilePolicy.startsOnTap(.still, state: .failed))
  }

  func testStillsAskForThePaneWidthAndOtherStillsForAThumbnail() throws {
    XCTAssertEqual(WatchTilePolicy.openWidth(for: .still), 480)
    XCTAssertEqual(WatchTilePolicy.openWidth(for: .otherStill), 96)
    XCTAssertNil(WatchTilePolicy.openWidth(for: .clip))
    let hub = URL(string: "https://hub.example.com/")!
    let request = try XCTUnwrap(WatchHubWire.mediaRequest(hub: hub, token: "t", path: "artifact:art_IMAGE", mediaType: "IMAGE", width: 480))
    XCTAssertEqual(request.url?.absoluteString, "https://hub.example.com/addon/artifacts/a/art_IMAGE?w=480")
    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer t")
    XCTAssertNil(try XCTUnwrap(WatchHubWire.mediaRequest(hub: hub, token: "t", path: "artifact:art_IMAGE", mediaType: "IMAGE")).url?.query)
  }

  func testInvalidWidthIsFailedAndNeverAnAutomaticRetry() {
    XCTAssertEqual(WatchTilePolicy.state(forStatus: 400), .failed)
    var board = WatchTileBoard(tiles: WatchLongLook.model(userInfo: info([("IMAGE", "artifact:art_IMAGE")])).tiles)
    XCTAssertTrue(board.begin("m0"))
    board.finish("m0", .body(status: 400, decodable: false))
    XCTAssertEqual(board.state(of: "m0"), .failed)
  }

  func testAByteHintOverTheCapDisablesAClipWithoutAFetchButNeverAResizedStill() {
    func tile(_ kind: MediaItem.Kind, bytes: Int?) -> MediaTile {
      let model = MediaTileModel.build(items: [MediaItem(kind: kind, path: "artifact:art_\(kind.rawValue)", bytes: bytes)], hasLive: false)
      return model.tiles[0]
    }
    let over = AttachmentPolicy.videoCap + 1
    XCTAssertTrue(WatchTilePolicy.exceedsCap(tile(.video, bytes: over)))
    XCTAssertFalse(WatchTilePolicy.exceedsCap(tile(.video, bytes: nil)))
    XCTAssertFalse(WatchTilePolicy.exceedsCap(tile(.video, bytes: AttachmentPolicy.videoCap)))
    XCTAssertTrue(WatchTilePolicy.exceedsCap(tile(.audio, bytes: AttachmentPolicy.audioCap + 1)))
    // The hub resizes a still or a GIF, so the original's size says nothing about what arrives.
    XCTAssertFalse(WatchTilePolicy.exceedsCap(tile(.image, bytes: AttachmentPolicy.imageCap * 3)))
    XCTAssertFalse(WatchTilePolicy.exceedsCap(tile(.gif, bytes: AttachmentPolicy.imageCap * 3)))
    XCTAssertEqual(WatchTilePolicy.initialState(for: tile(.video, bytes: over)), .disabled)
    XCTAssertEqual(WatchTilePolicy.initialState(for: tile(.image, bytes: nil)), .idle)
    XCTAssertEqual(WatchText.paneNotice(for: .disabled, preferredLanguages: ["en"]), "Plays on iPhone")
  }

  func testTheBodyAccumulatorKeepsUpToTheBoundAcrossChunks() {
    let size = WatchBodyAccumulator.chunkSize * 2 + 5
    var body = WatchBodyAccumulator(bound: size)
    for index in 0..<size { XCTAssertTrue(body.push(UInt8(index % 251))) }
    XCTAssertFalse(body.push(1))
    let data = body.finish()
    XCTAssertEqual(data.count, size)
    XCTAssertEqual(data[WatchBodyAccumulator.chunkSize], UInt8(WatchBodyAccumulator.chunkSize % 251))
    var small = WatchBodyAccumulator(bound: 3)
    XCTAssertTrue(small.push(1) && small.push(2) && small.push(3))
    XCTAssertFalse(small.push(4))
    XCTAssertEqual(Array(small.finish()), [1, 2, 3])
    var empty = WatchBodyAccumulator(bound: 0)
    XCTAssertFalse(empty.push(1))
    XCTAssertEqual(empty.finish().count, 0)
  }

  // MARK: the camera of the linked-device rows (planning#1282)

  private let kinds: [Int: String] = [11: "camera", 12: "lock"]
  private func kindOf(_ id: Int) -> String? { kinds[id] }

  func testASealedDeviceIdNamesTheCameraWithoutAGrant() {
    XCTAssertEqual(
      WatchLongLook.cameraSource(userInfo: [:], delivery: DeliveryFacts(deviceId: 11), kindOf: kindOf), .sealed(11))
  }

  func testAnEmptyOrStaleDeviceListStillTrustsTheSealedId() {
    // The list does not know the id (never synced, or the device is new): only a positive "not a camera" vetoes it.
    XCTAssertEqual(
      WatchLongLook.cameraSource(userInfo: [:], delivery: DeliveryFacts(deviceId: 99), kindOf: { _ in nil }), .sealed(99))
  }

  func testALockTheListNamesIsNotACameraAndTheGrantIsAskedInstead() {
    let grant = info([], grant: true)
    XCTAssertEqual(
      WatchLongLook.cameraSource(userInfo: grant, delivery: DeliveryFacts(deviceId: 12), kindOf: kindOf),
      .exchange(path: "live/dlv_AbCdEfGhIjKlMnOpQrStUv"))
    XCTAssertEqual(WatchLongLook.cameraSource(userInfo: [:], delivery: DeliveryFacts(deviceId: 12), kindOf: kindOf), .none)
  }

  func testATrimmedPushWithoutADeviceIdTakesTheCameraFromTheExchange() {
    XCTAssertEqual(
      WatchLongLook.cameraSource(userInfo: info([], grant: true), delivery: .unknown, kindOf: kindOf),
      .exchange(path: "live/dlv_AbCdEfGhIjKlMnOpQrStUv"))
  }

  func testNoDeviceIdAndNoGrantMeansNoCameraAndNoLiveTile() {
    XCTAssertEqual(WatchLongLook.cameraSource(userInfo: [:], delivery: .unknown, kindOf: kindOf), .none)
    let withGrant = info([("IMAGE", "artifact:art_s")], grant: true)
    XCTAssertTrue(WatchLongLook.model(userInfo: withGrant).tiles.contains { $0.kind == .live })
    XCTAssertFalse(WatchLongLook.model(userInfo: withGrant, live: false).tiles.contains { $0.kind == .live })
  }

  func testTheExchangeRequestAndAnswerOfTheCameraLookup() throws {
    let hub = URL(string: "https://hub.example.com/base/")!
    let request = try XCTUnwrap(WatchHubWire.liveGrantRequest(hub: hub, token: "T", path: "live/dlv_AbCdEfGhIjKlMnOpQrStUv"))
    XCTAssertEqual(request.httpMethod, "GET")
    XCTAssertEqual(request.url?.absoluteString, "https://hub.example.com/base/addon/pipeline-analytics/live/dlv_AbCdEfGhIjKlMnOpQrStUv")
    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer T")
    XCTAssertNil(WatchHubWire.liveGrantRequest(hub: hub, token: "T", path: "live/7/dlv_AbCdEfGhIjKlMnOpQrStUv"))
    XCTAssertEqual(WatchHubWire.decodeLiveGrantCamera(Data(#"{"embedUrl":"https://h/x","token":"S","talk":false,"deviceId":101}"#.utf8)), 101)
    for bad in [#"{"deviceId":0}"#, #"{"deviceId":"7"}"#, #"{"deviceId":1.5}"#, #"{}"#, "nope"] {
      XCTAssertNil(WatchHubWire.decodeLiveGrantCamera(Data(bad.utf8)), bad)
    }
  }
}
