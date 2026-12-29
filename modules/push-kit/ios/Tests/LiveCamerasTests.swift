import XCTest

@testable import PushKitCore

/// Two live cameras in one opened notification (planning#1249): what the push says, what the strip is made of, and what
/// each camera's tile knows on its own.
final class LiveCamerasTests: XCTestCase {
  private let first = "live/dlv_AbCdEfGhIjKlMnOpQrStUv"
  private lazy var second = "\(first)/2"

  private func parse(_ attachments: [String], live: Any? = nil) throws -> PushPayload {
    var info: [String: Any] = ["att": attachments, "tit": "Door"]
    if let live { info["live"] = live }
    return try PushPayload.parse(userInfo: info) { _ in Data() }
  }

  private func pair(live: Any? = [["name": "Porch"], ["name": "Drive"]]) throws -> PushPayload {
    try parse(
      ["IMAGE:artifact:art_still", "LIVE_GRANT:\(first)", "LIVE_GRANT:\(second)", "CONTROLS_GRANT:controls/dlv_AbCdEfGhIjKlMnOpQrStUv#v1"],
      live: live)
  }

  // MARK: the path

  func testTheSecondCameraIsTheOnlyOrdinalAPathMayCarry() throws {
    XCTAssertEqual(LiveGrant.segments(of: second)?.count, 3)
    for bad in ["\(first)/1", "\(first)/3", "\(first)/02", "\(first)/2/2", "\(first)/", "live/2/dlv_AbCdEfGhIjKlMnOpQrStUv", "live/short/2"] {
      XCTAssertNil(LiveGrant.segments(of: bad), bad)
    }
    let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com/")!, token: "DEVICE-TOKEN")
    let request = try XCTUnwrap(LiveGrant.request(path: second, credentials: credentials))
    XCTAssertEqual(request.url?.absoluteString, "https://hub.example.com/addon/pipeline-analytics/\(second)")
    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer DEVICE-TOKEN")
  }

  // MARK: the push

  func testEachGrantTakesTheNameOfItsOwnPlace() throws {
    XCTAssertEqual(
      try pair().liveCameras, [LiveCamera(path: first, name: "Porch"), LiveCamera(path: second, name: "Drive")])
    XCTAssertEqual(try pair().liveGrantPath, first)
  }

  func testAMissingBlankOrMalformedNameIsNoName() throws {
    let entries: [Any] = [[:] as [String: Any], ["name": "  "], ["name": 7], "Drive", ["name": "\n"]]
    for entry in entries {
      XCTAssertEqual(try pair(live: [["name": "Porch"], entry]).liveCameras.map(\.name), ["Porch", nil])
    }
    XCTAssertEqual(try pair(live: nil).liveCameras.map(\.name), [nil, nil])
    XCTAssertEqual(try pair(live: [["name": "Porch"]]).liveCameras.map(\.name), ["Porch", nil])
    XCTAssertEqual(try pair(live: "Porch").liveCameras.map(\.name), [nil, nil])
  }

  func testANameIsOneLineOfAtMostSixtyCharacters() throws {
    let names = try pair(live: [["name": " Side\ngate "], ["name": String(repeating: "a", count: 75)]]).liveCameras.map(\.name)
    XCTAssertEqual(names, ["Side gate", String(repeating: "a", count: 60)])
  }

  func testWithOneCameraNothingIsNamed() throws {
    // The hub cut the second grant to fit the push and left the list with one entry.
    let one = try parse(["IMAGE:artifact:art_still", "LIVE_GRANT:\(first)"], live: [["name": "Porch"]])
    XCTAssertEqual(one.liveCameras, [LiveCamera(path: first, name: nil)])
    XCTAssertNil(LiveHandOver.camerasUserInfoValue(for: one), "today's hand-over is all there is")
    XCTAssertEqual(LiveHandOver.grantUserInfoValue(for: one), first)
    XCTAssertEqual(try parse(["IMAGE:artifact:art_still"], live: [["name": "Porch"]]).liveCameras, [])
  }

  func testAThirdCameraIsIgnoredAndARefusedOrRepeatedPathKeepsItsPlace() throws {
    let other = "live/dlv_ZbCdEfGhIjKlMnOpQrStUv"
    let names = [["name": "Porch"], ["name": "Drive"], ["name": "Garden"]]
    let three = try parse(["LIVE_GRANT:\(first)", "LIVE_GRANT:\(second)", "LIVE_GRANT:\(other)"], live: names)
    XCTAssertEqual(three.liveCameras.map(\.path), [first, second])
    let malformed = try parse(["LIVE_GRANT:\(first)", "LIVE_GRANT:https://hub.example.com/x", "LIVE_GRANT:\(other)"], live: names)
    XCTAssertEqual(malformed.liveCameras, [LiveCamera(path: first, name: "Porch"), LiveCamera(path: other, name: "Garden")])
    let repeated = try parse(["LIVE_GRANT:\(first)", "LIVE_GRANT:\(first)"], live: names)
    XCTAssertEqual(repeated.liveCameras, [LiveCamera(path: first, name: nil)])
  }

  func testNamesStayWithTheAttachmentsOfTheirOwnPayload() throws {
    let trimmed = try pair()
    let full = try parse(["LIVE_GRANT:\(first)", "LIVE_GRANT:\(second)"])
    XCTAssertEqual(full.inheritingHubAccess(from: trimmed).liveCameras.map(\.name), [nil, nil])
    XCTAssertEqual(trimmed.inheritingHubAccess(from: full).liveCameras.map(\.name), ["Porch", "Drive"])
  }

  // MARK: the hand-over

  func testTheHandOverRoundTripsAndThePrimaryStaysWhereTheWatchReadsIt() throws {
    let payload = try pair()
    var info: [AnyHashable: Any] = [PushKitUserInfo.liveGrantPath: try XCTUnwrap(LiveHandOver.grantUserInfoValue(for: payload))]
    info[PushKitUserInfo.liveCameras] = try XCTUnwrap(LiveHandOver.camerasUserInfoValue(for: payload))
    XCTAssertEqual(info[PushKitUserInfo.liveGrantPath] as? String, first)
    XCTAssertEqual(LiveHandOver.cameras(fromUserInfo: info), payload.liveCameras)
    let unnamed = try pair(live: nil)
    info[PushKitUserInfo.liveCameras] = LiveHandOver.camerasUserInfoValue(for: unnamed)
    XCTAssertEqual(LiveHandOver.cameras(fromUserInfo: info), unnamed.liveCameras)
  }

  func testAHandOverThatDoesNotHoldFallsBackToThePrimaryAlone() {
    let alone = [LiveCamera(path: first, name: nil)]
    let bad: [Any] = [
      "x", [["path": first, "name": "Porch"]], [["path": second], ["path": first]], [["path": first], ["path": "https://hub.example.com/x"]],
      [["path": first], ["path": first]],
    ]
    for value in bad {
      let info: [AnyHashable: Any] = [PushKitUserInfo.liveGrantPath: first, PushKitUserInfo.liveCameras: value]
      XCTAssertEqual(LiveHandOver.cameras(fromUserInfo: info), alone, "\(value)")
    }
    XCTAssertEqual(LiveHandOver.cameras(fromUserInfo: [PushKitUserInfo.liveCameras: [["path": first], ["path": second]]]), [])
    XCTAssertEqual(LiveHandOver.cameras(fromUserInfo: [:]), [])
  }

  // MARK: the strip

  private let items = [MediaItem(kind: .image, path: "artifact:a"), MediaItem(kind: .video, path: "artifact:v")]

  func testEachCameraHasItsTileBeforeThePictures() {
    let model = MediaTileModel.build(items: items, liveNames: ["Porch", "Drive"])
    XCTAssertEqual(model.tiles.map(\.id), ["live", "live2", "m0", "m1"])
    XCTAssertEqual(model.tiles.map(\.name), ["Porch", "Drive", nil, nil])
    XCTAssertEqual(model.tiles.map(\.kind), [.live, .live, .still, .clip])
    // The still is the primary's picture: under the other camera it would say the wrong place.
    XCTAssertEqual(model.tiles.map(\.posterID), ["m0", nil, nil, "m0"])
  }

  func testOneCameraIsTheStripOfToday() {
    XCTAssertEqual(MediaTileModel.build(items: items, liveNames: [nil]), MediaTileModel.build(items: items, hasLive: true))
    XCTAssertEqual(MediaTileModel.build(items: items, liveNames: []), MediaTileModel.build(items: items, hasLive: false))
    XCTAssertEqual(MediaTileModel.build(items: items, liveNames: ["Porch", nil, "Garden"]).tiles.map(\.id), ["live", "live2", "m0", "m1"])
  }

  func testThePrimaryIsTheLiveThatOpens() {
    XCTAssertEqual(MediaTileModel.build(items: items, liveNames: ["Porch", "Drive"]).defaultID, "m0")
    let bare = MediaTileModel.build(items: [], liveNames: ["Porch", "Drive"])
    XCTAssertEqual(bare.defaultID, "live")
    XCTAssertTrue(bare.showsStrip, "the other camera is one tap away")
  }

  func testAnAnswerIsShownOnlyOnItsOwnCamera() {
    XCTAssertTrue(MediaTileModel.liveAnswerIsShown(of: "live2", selected: "live2"))
    XCTAssertFalse(MediaTileModel.liveAnswerIsShown(of: "live", selected: "live2"))
    XCTAssertFalse(MediaTileModel.liveAnswerIsShown(of: "live2", selected: "live"))
    XCTAssertFalse(MediaTileModel.liveAnswerIsShown(of: "live2", selected: "m0"))
  }

  /// A still that lands after the live view started shows the selected tile again: the player is left alone. The other camera,
  /// a view still waiting for its pass, and one that was ended are opened.
  func testShowingTheLiveTileAgainLeavesTheViewThatIsThere() {
    XCTAssertTrue(MediaTileModel.keepsLiveView(of: "live", open: "live", attached: true))
    XCTAssertTrue(MediaTileModel.keepsLiveView(of: "live2", open: "live2", attached: true))
    XCTAssertFalse(MediaTileModel.keepsLiveView(of: "live2", open: "live", attached: true), "the other camera is asked for")
    XCTAssertFalse(MediaTileModel.keepsLiveView(of: "live", open: "live", attached: false), "its pass is still on the way")
    XCTAssertFalse(MediaTileModel.keepsLiveView(of: "live", open: nil, attached: false), "a retry ended the open first")
  }

  // MARK: what each tile knows

  func testEachTileHasItsOwnPassAndThePrimaryKeepsTodaysKey() {
    let cameras = LiveCameras([LiveCamera(path: first, name: "Porch"), LiveCamera(path: second, name: "Drive")], device: 5)
    XCTAssertTrue(cameras.isPair)
    XCTAssertEqual(cameras.path(of: "live"), first)
    XCTAssertEqual(cameras.path(of: "live2"), second)
    XCTAssertNil(cameras.path(of: "m0"))
    XCTAssertEqual(LiveCameras.passID(notification: "n1", tile: "live"), "n1")
    XCTAssertNotEqual(LiveCameras.passID(notification: "n1", tile: "live2"), "n1")
    let one = LiveCameras([LiveCamera(path: first, name: nil)], device: 5)
    XCTAssertFalse(one.isPair)
    XCTAssertNil(one.path(of: "live2"))
  }

  func testALineAboutTheSecondCameraNeverCarriesTheFirstOnesDevice() {
    var cameras = LiveCameras([LiveCamera(path: first, name: nil), LiveCamera(path: second, name: nil)], device: 5)
    XCTAssertEqual(cameras.device(of: "live"), 5)
    XCTAssertNil(cameras.device(of: "live2"), "not known until the hub answers")
    cameras.learned(device: 9, of: "live2")
    XCTAssertEqual(cameras.device(of: "live2"), 9)
    XCTAssertEqual(cameras.device(of: "live"), 5)
    cameras.learned(device: nil, of: "live2")
    XCTAssertEqual(cameras.device(of: "live2"), 9)
  }

  func testWhatOneCameraDecidedAboutItsPlayerIsNotTheOthers() {
    var cameras = LiveCameras([LiveCamera(path: first, name: nil), LiveCamera(path: second, name: nil)], device: 5)
    _ = cameras.withUse(of: "live") { $0.tapped() }
    _ = cameras.withUse(of: "live") { $0.fellBack(reason: "deadline", intent: .play) }
    XCTAssertTrue(cameras.use(of: "live").latched)
    XCTAssertFalse(cameras.use(of: "live2").latched)
    XCTAssertEqual(cameras.use(of: "live2").intent, .glance)
  }

  func testARefusalStaysOnItsTile() {
    func end(_ status: Int?, _ body: String = "{}") -> LiveEnd? {
      LiveEnd(LiveGrant.outcome(for: .init(status: status, body: Data(body.utf8))))
    }
    XCTAssertEqual(end(403, #"{"reason":"no-access"}"#), .denied)
    XCTAssertEqual(end(401, #"{"reason":"revoked"}"#), .denied)
    XCTAssertEqual(end(404, #"{"reason":"unknown"}"#), .gone)
    XCTAssertEqual(end(503), .failed)
    XCTAssertEqual(end(nil), .failed)
    XCTAssertNil(LiveEnd(LiveGrant.Outcome(liveURL: URL(string: "https://hub.example.com/l"), failure: nil, logLine: "")))

    var cameras = LiveCameras([LiveCamera(path: first, name: nil), LiveCamera(path: second, name: nil)], device: 5)
    cameras.ended(.denied, of: "live2")
    XCTAssertEqual(cameras.end(of: "live2"), .denied)
    XCTAssertNil(cameras.end(of: "live"))
    XCTAssertFalse(LiveEnd.denied.mayRetry)
    XCTAssertFalse(LiveEnd.gone.mayRetry)
    XCTAssertTrue(LiveEnd.failed.mayRetry)
    cameras.retried("live2")
    XCTAssertNil(cameras.end(of: "live2"))
  }

  func testTheBrokerAsksOncePerCameraAndGoneIsOnlyThatCamera() {
    let transport = CountingLiveTransport { request in
      request.url?.path.hasSuffix("/2") == true ? .init(status: 404, body: Data(#"{"reason":"unknown"}"#.utf8)) : .init(status: 503, body: Data())
    }
    let broker = LivePassBroker(cache: nil, transport: transport)
    let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com/")!, token: "T")
    func ask(_ tile: String, _ path: String) -> LiveGrant.Failure? {
      var found: LiveGrant.Failure?
      broker.pass(id: LiveCameras.passID(notification: "n1", tile: tile), path: path, credentials: credentials) { found = $0.failure }
      return found
    }
    XCTAssertEqual(ask("live2", second), .gone)
    XCTAssertEqual(ask("live", first), .unavailable)
    XCTAssertEqual(ask("live2", second), .gone)
    XCTAssertEqual(transport.paths, ["/addon/pipeline-analytics/\(second)", "/addon/pipeline-analytics/\(first)"])
  }

  // MARK: the wiring of the extension, which `swift test` does not compile

  private func source(_ name: String) throws -> String {
    let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    return try String(contentsOf: root.appendingPathComponent(name), encoding: .utf8)
  }

  func testTheFirstViewIsReleasedBeforeTheSecondIsAskedFor() throws {
    let controller = try source("ContentExtension/NotificationViewController.swift")
    let start = try XCTUnwrap(controller.range(of: "private func startLive("))
    let body = String(controller[start.lowerBound...].prefix(1800))
    let released = try XCTUnwrap(body.range(of: "mediaView.showLoading("))
    let asked = try XCTUnwrap(body.range(of: "acquirePass("))
    XCTAssertLessThan(released.lowerBound, asked.lowerBound)
    let service = try source("ServiceExtension/NotificationService.swift")
    XCTAssertTrue(service.contains("content.userInfo[PushKitUserInfo.liveCameras]"))
  }
}

private final class CountingLiveTransport: LiveGrant.Transport {
  private(set) var paths: [String] = []
  private let answer: (URLRequest) -> LiveGrant.Response

  init(answer: @escaping (URLRequest) -> LiveGrant.Response) { self.answer = answer }

  func get(_ request: URLRequest, completion: @escaping (LiveGrant.Response) -> Void) {
    paths.append(request.url?.path ?? "")
    completion(answer(request))
  }
}
