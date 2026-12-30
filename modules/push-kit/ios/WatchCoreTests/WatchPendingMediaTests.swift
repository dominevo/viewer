import XCTest

@testable import PushKitCore
@testable import WatchCore

/// A media item the hub is still making, on the watch (planning#1754).
final class WatchPendingMediaTests: XCTestCase {
  private func model(_ kinds: [(String, String)]) -> MediaTileModel {
    WatchLongLook.model(userInfo: [PushKitUserInfo.media: kinds.map { ["kind": $0.0, "path": "artifact:\($0.1)"] }])
  }
  private lazy var doorbell = model([("IMAGE", "s"), ("GIF_PENDING", "g")])

  func testThePendingTileIsLoadingFromTheStartAndNoTapOrSwipeFetchesIt() {
    var board = WatchTileBoard(tiles: doorbell.tiles)
    XCTAssertEqual(board.state(of: "m1"), .loading)
    XCTAssertFalse(board.begin("m1"))
    XCTAssertEqual(doorbell.tiles.filter { WatchTilePolicy.fetchesAtOpen($0) }.map(\.id), ["m0"])
    XCTAssertNil(WatchTilePolicy.selectedAtOpenFetch(model([("GIF_PENDING", "g")])))
    XCTAssertEqual(WatchTilePolicy.selectedAtOpenFetch(model([("GIF", "g")])), "m0", "a GIF that is there is fetched as before")
  }

  func testAPendingPictureDoesNotSpeakForTheScene() {
    let late = model([("IMAGE_PENDING", "p")])
    XCTAssertEqual(WatchLongLook.scene(tiles: late.tiles, states: ["m0": .gone]), .normal, "the tile itself says it, once")
    XCTAssertFalse(late.tiles.contains { WatchTilePolicy.fetchesAtOpen($0) })
  }

  func testWhatEachFetchMeansForAPendingItem() {
    let making = MediaMaking(body: Data(), retryAfter: "2", date: nil)
    XCTAssertEqual(WatchPendingMedia.answer(.body(status: 200, decodable: true), making: making), .ready)
    XCTAssertEqual(WatchPendingMedia.answer(.body(status: 425, decodable: false), making: making), .making(making))
    XCTAssertEqual(WatchPendingMedia.answer(.body(status: 410, decodable: false), making: making), .gone)
    XCTAssertEqual(WatchPendingMedia.answer(.body(status: 404, decodable: false), making: making), .gone)
    XCTAssertEqual(WatchPendingMedia.answer(.body(status: 401, decodable: false), making: making), .refused)
    XCTAssertEqual(WatchPendingMedia.answer(.body(status: 400, decodable: false), making: making), .failed(final: true))
    XCTAssertEqual(WatchPendingMedia.answer(.body(status: 503, decodable: false), making: making), .failed(final: false))
    XCTAssertEqual(WatchPendingMedia.answer(.unreachable, making: making), .failed(final: false))
    XCTAssertEqual(WatchPendingMedia.answer(.oversize, making: making), .failed(final: true))
    XCTAssertEqual(WatchPendingMedia.answer(.unpaired, making: making), .refused)
  }

  func testTheEndOfAWaitLeavesTheTileInItsExistingStates() {
    func end(_ outcome: PendingMediaOutcome, _ last: WatchFetchResult) -> WatchTileState {
      var board = WatchTileBoard(tiles: doorbell.tiles)
      board.endPending("m1", outcome, last: last)
      return board.state(of: "m1")
    }
    XCTAssertEqual(end(.ready, .body(status: 200, decodable: true)), .ready)
    XCTAssertEqual(end(.ready, .body(status: 200, decodable: false)), .failed)
    XCTAssertEqual(end(.gone, .body(status: 410, decodable: false)), .gone)
    XCTAssertEqual(end(.gaveUp, .body(status: 425, decodable: false)), .gone)
    XCTAssertEqual(end(.failed, .unreachable), .unreachable)
    XCTAssertEqual(end(.failed, .oversize), .failed)
    XCTAssertEqual(end(.refused, .unpaired), .notPaired)
    XCTAssertEqual(end(.refused, .body(status: 401, decodable: false)), .failed, "as any other picture")
  }

  func testATapAsksAgainForOneThatFailed() {
    var board = WatchTileBoard(tiles: doorbell.tiles)
    board.endPending("m1", .failed, last: .unreachable)
    XCTAssertTrue(WatchTilePolicy.startsOnTap(.gif, state: board.state(of: "m1")))
    XCTAssertTrue(board.begin("m1"))
  }

  func testAGifIsDecodedOnArrivalOnlyForThePane() {
    let strip = MediaTileModel.build(
      items: [MediaItem(kind: .image, path: "artifact:s"), MediaItem(kind: .gif, path: "artifact:g", pending: true)], hasLive: true
    ).arrived("m1")
    func decodes(_ selected: String?, picked: Bool) -> Bool {
      WatchPendingMedia.decodesOnArrival("m1", in: strip, selected: selected, picked: picked)
    }
    XCTAssertTrue(decodes("m1", picked: true), "the person waits on it")
    XCTAssertTrue(decodes("m0", picked: false), "it is about to take the pane")
    XCTAssertFalse(decodes("m0", picked: true))
    XCTAssertFalse(decodes("live", picked: false), "the live view keeps its memory")
    XCTAssertFalse(decodes("live", picked: true))
  }

  func testAGifNotDecodedYetStartsWhenItIsSelected() {
    var board = WatchTileBoard(tiles: doorbell.tiles)
    XCTAssertFalse(WatchTilePolicy.startsOnSelection(.gif, state: board.state(of: "m1")))
    board.arrivedUndecoded("m1")
    XCTAssertTrue(WatchTilePolicy.startsOnSelection(.gif, state: board.state(of: "m1")))
    XCTAssertTrue(board.begin("m1"))
  }

  func testAKeptGifIsReadBackAndItsFileGoesWithIt() throws {
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: folder) }
    func files() throws -> Int { try FileManager.default.contentsOfDirectory(atPath: folder.path).count }
    var kept = WatchKeptBody(Data("gif".utf8), in: folder)
    XCTAssertEqual(kept?.read(), Data("gif".utf8))
    XCTAssertEqual(try files(), 1)
    kept = nil
    XCTAssertEqual(try files(), 0)
    XCTAssertNil(WatchKeptBody(Data(), in: folder.appendingPathComponent("missing")), "then it is fetched again")
    XCTAssertNil(kept)
  }
}
