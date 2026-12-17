import XCTest

@testable import PushKitCore
@testable import WatchCore

final class WatchLongLookTests: XCTestCase {
  private func info(_ kinds: [(String, String)], grant: Bool = false) -> [AnyHashable: Any] {
    var value: [AnyHashable: Any] = [PushKitUserInfo.media: kinds.map { ["kind": $0.0, "path": $0.1] }]
    if grant { value[PushKitUserInfo.liveGrantPath] = "live/7/d1" }
    return value
  }

  private let mixed: [(String, String)] = [
    ("IMAGE", "media/d1/IMAGE"), ("VIDEO", "media/d1/VIDEO"), ("IMAGE", "media/d1/IMAGE/1"), ("GIF", "media/d1/GIF"),
    ("AUDIO", "media/d1/AUDIO"),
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
    let one = WatchLongLook.model(userInfo: info([("IMAGE", "media/d1/IMAGE")]))
    XCTAssertEqual(one.tiles.map(\.kind), [.still])
    XCTAssertFalse(one.showsStrip)
    XCTAssertTrue(WatchLongLook.model(userInfo: [:]).tiles.isEmpty)
  }

  func testOnlyStillsAreFetchedAtOpenAndTheRestAreDisabled() {
    let model = WatchLongLook.model(userInfo: info(mixed, grant: true))
    let fetched = model.tiles.filter { WatchTilePolicy.fetchesAtOpen($0.kind) }.map(\.id)
    XCTAssertEqual(fetched, ["m0", "m2"])
    for tile in model.tiles where !WatchTilePolicy.fetchesAtOpen(tile.kind) {
      XCTAssertEqual(WatchTilePolicy.initialState(for: tile.kind), .disabled)
    }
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
    XCTAssertTrue(WatchLongLook.isMissed(sentAt: now.addingTimeInterval(-31), ttlSeconds: 30, now: now))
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

  func testMediaRequestCarriesTheBearerAndEncodesTheDeliveryId() throws {
    let hub = URL(string: "http://hub.example.com:8080/base/")!
    let request = try XCTUnwrap(
      WatchHubWire.mediaRequest(hub: hub, token: "tok", path: "media/rule1:ref@7:99/IMAGE"))
    XCTAssertEqual(
      request.url?.absoluteString,
      "http://hub.example.com:8080/base/addon/pipeline-analytics/media/rule1%3Aref%407%3A99/IMAGE")
    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer tok")
    XCTAssertEqual(request.httpMethod, "GET")
    XCTAssertNil(request.url?.query)
    XCTAssertNil(WatchHubWire.mediaRequest(hub: hub, token: "t", path: "live/7/d1"))
    XCTAssertNil(WatchHubWire.mediaRequest(hub: hub, token: "t", path: "media/../x/IMAGE"))
  }
}
