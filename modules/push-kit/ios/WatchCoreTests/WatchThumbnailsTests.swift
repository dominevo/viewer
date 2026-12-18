import XCTest

@testable import PushKitCore
@testable import WatchCore

final class WatchThumbnailsTests: XCTestCase {
  private let hub = URL(string: "https://hub.example.com/base/")!
  private let key = WatchThumbnailKey(deviceId: 12, width: 160)

  func testRequestIsAlwaysCacheOnlyWithTheWidthAndTheBearer() throws {
    let request = try XCTUnwrap(WatchThumbnailWire.request(hub: hub, token: "tok", key: key, ifNoneMatch: nil))
    XCTAssertEqual(request.httpMethod, "GET")
    let url = try XCTUnwrap(request.url)
    XCTAssertEqual(url.path, "/base/addon/snapshot/media/12.jpg")
    let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
    XCTAssertEqual(items.first { $0.name == "cached" }?.value, "1")
    XCTAssertEqual(items.first { $0.name == "w" }?.value, "160")
    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer tok")
    XCTAssertNil(request.value(forHTTPHeaderField: "If-None-Match"))
    XCTAssertFalse(url.absoluteString.contains("force"))
  }

  func testRequestCarriesTheHeldEtag() throws {
    let request = try XCTUnwrap(WatchThumbnailWire.request(hub: hub, token: "t", key: key, ifNoneMatch: "\"12-5-w160\""))
    XCTAssertEqual(request.value(forHTTPHeaderField: "If-None-Match"), "\"12-5-w160\"")
  }

  func testRequestRefusesAWidthOffTheLadderAndABadId() {
    XCTAssertNil(WatchThumbnailWire.request(hub: hub, token: "t", key: WatchThumbnailKey(deviceId: 12, width: 480), ifNoneMatch: nil))
    XCTAssertNil(WatchThumbnailWire.request(hub: hub, token: "t", key: WatchThumbnailKey(deviceId: 0, width: 160), ifNoneMatch: nil))
    XCTAssertNil(WatchThumbnailWire.request(hub: URL(string: "http://hub.example.com")!, token: "t", key: key, ifNoneMatch: nil))
  }

  func testWidthFollowsTheDisplaySize() {
    XCTAssertEqual(WatchThumbnailWire.width(points: 40, scale: 2), 160)
    XCTAssertEqual(WatchThumbnailWire.width(points: 40, scale: 3), 160)
    XCTAssertEqual(WatchThumbnailWire.width(points: 90, scale: 2), 240)
    XCTAssertEqual(WatchThumbnailWire.width(points: 150, scale: 2), 320)
    XCTAssertEqual(WatchThumbnailWire.width(points: 400, scale: 2), 320)
  }

  func testAnswerMeaning() {
    XCTAssertEqual(WatchThumbnailWire.decode(status: 200, etag: "\"a\"", hasBody: true), .image(etag: "\"a\""))
    XCTAssertEqual(WatchThumbnailWire.decode(status: 200, etag: nil, hasBody: true), .image(etag: nil))
    XCTAssertEqual(WatchThumbnailWire.decode(status: 200, etag: "\"a\"", hasBody: false), .failed)
    XCTAssertEqual(WatchThumbnailWire.decode(status: 304, etag: nil, hasBody: false), .notModified)
    XCTAssertEqual(WatchThumbnailWire.decode(status: 204, etag: nil, hasBody: false), .none)
    XCTAssertEqual(WatchThumbnailWire.decode(status: 404, etag: nil, hasBody: false), .none)
    XCTAssertEqual(WatchThumbnailWire.decode(status: 403, etag: nil, hasBody: false), .unauthorized)
    XCTAssertEqual(WatchThumbnailWire.decode(status: 500, etag: nil, hasBody: false), .failed)
  }

  func testOneAskPerEpochSoARenderLoopIsNotARetryStorm() {
    var board = WatchThumbnailBoard()
    XCTAssertEqual(board.begin(key, epoch: 1), .fetch(ifNoneMatch: nil))
    XCTAssertEqual(board.begin(key, epoch: 1), .skip)
    _ = board.finish(key, .none)
    XCTAssertEqual(board.begin(key, epoch: 1), .skip)
    XCTAssertEqual(board.begin(key, epoch: 2), .fetch(ifNoneMatch: nil))
  }

  func testAFailureIsNotRetriedInTheSameEpoch() {
    var board = WatchThumbnailBoard()
    _ = board.begin(key, epoch: 1)
    XCTAssertEqual(board.finish(key, .failed), .keep)
    XCTAssertEqual(board.begin(key, epoch: 1), .skip)
    XCTAssertEqual(board.look(key), .unknown)
  }

  func testTheNextRefreshAsksWithTheEtagAndA304KeepsThePicture() {
    var board = WatchThumbnailBoard()
    _ = board.begin(key, epoch: 1)
    XCTAssertEqual(board.finish(key, .image(etag: "\"a\"")), .store(etag: "\"a\""))
    XCTAssertEqual(board.look(key), .image)
    XCTAssertEqual(board.begin(key, epoch: 2), .fetch(ifNoneMatch: "\"a\""))
    XCTAssertEqual(board.finish(key, .notModified), .keep)
    XCTAssertEqual(board.look(key), .image)
    XCTAssertEqual(board.begin(key, epoch: 3), .fetch(ifNoneMatch: "\"a\""))
  }

  func testNoFrameDrawsThePlaceholderAndDropsTheHeldPicture() {
    var board = WatchThumbnailBoard()
    _ = board.begin(key, epoch: 1)
    _ = board.finish(key, .image(etag: "\"a\""))
    _ = board.begin(key, epoch: 2)
    XCTAssertEqual(board.finish(key, .none), .drop)
    XCTAssertEqual(board.look(key), .placeholder)
    // The dropped picture's tag is not sent again: the hub would answer 304 for bytes nobody holds.
    XCTAssertEqual(board.begin(key, epoch: 3), .fetch(ifNoneMatch: nil))
  }

  func testAFailureKeepsAHeldPictureAndSeedingResumesFromDisk() {
    var board = WatchThumbnailBoard()
    board.seed(key, etag: "\"disk\"")
    XCTAssertEqual(board.look(key), .image)
    XCTAssertEqual(board.begin(key, epoch: 1), .fetch(ifNoneMatch: "\"disk\""))
    XCTAssertEqual(board.finish(key, .failed), .keep)
    XCTAssertEqual(board.look(key), .image)
  }

  func testWidthsAreSeparateVariants() {
    var board = WatchThumbnailBoard()
    let other = WatchThumbnailKey(deviceId: 12, width: 240)
    _ = board.begin(key, epoch: 1)
    _ = board.finish(key, .image(etag: "\"s\""))
    XCTAssertEqual(board.begin(other, epoch: 1), .fetch(ifNoneMatch: nil))
  }

  func testDiskKeepsAtMostTheLimitAndEvictsTheOldest() {
    let entries = (0..<(WatchThumbnailPolicy.maxEntries + 3)).map {
      (key: WatchThumbnailKey(deviceId: $0 + 1, width: 160), lastUsed: Double($0))
    }
    let out = WatchThumbnailPolicy.evictions(entries)
    XCTAssertEqual(out.map(\.deviceId), [1, 2, 3])
    XCTAssertTrue(WatchThumbnailPolicy.evictions(Array(entries.prefix(WatchThumbnailPolicy.maxEntries))).isEmpty)
  }

  func testFilesLeftFromAPreviousRunAreEvictedWhenTheCapIsExceeded() {
    // Nothing in memory (`used` empty): only the folder listing is known, as after a restart.
    let total = WatchThumbnailPolicy.maxEntries + 2
    let files = (0..<total).flatMap { index -> [(name: String, modified: Double)] in
      [("\(index + 1)-160.jpg", Double(index)), ("\(index + 1)-160.etag", Double(index))]
    }
    let out = WatchThumbnailPolicy.evictions(files: files)
    XCTAssertEqual(Set(out), ["1-160.jpg", "1-160.etag", "2-160.jpg", "2-160.etag"])
  }

  func testMemoryUseKeepsAFileWhoseModificationDateIsOld() {
    let files = (0..<(WatchThumbnailPolicy.maxEntries + 1)).map { (name: "\($0 + 1)-160.jpg", modified: Double($0)) }
    let used = [WatchThumbnailKey(deviceId: 1, width: 160): 1000.0]
    XCTAssertEqual(WatchThumbnailPolicy.evictions(files: files, used: used), ["2-160.jpg"])
  }

  func testForeignFilesAreNeverEvictedAndAtTheCapNothingGoes() {
    let files = (0..<WatchThumbnailPolicy.maxEntries).map { (name: "\($0 + 1)-240.jpg", modified: Double($0)) }
    XCTAssertTrue(WatchThumbnailPolicy.evictions(files: files + [("notes.txt", -1), ("x-y.jpg", -1)]).isEmpty)
    XCTAssertNil(WatchThumbnailPolicy.key(fileName: "12-160.png"))
    XCTAssertEqual(WatchThumbnailPolicy.key(fileName: "12-160.etag"), WatchThumbnailKey(deviceId: 12, width: 160))
  }

  func testDirectoryNameNeverEscapes() {
    XCTAssertEqual(WatchThumbnailPolicy.directoryName(hubId: "../etc/x"), "___etc_x")
    XCTAssertEqual(WatchThumbnailPolicy.directoryName(hubId: ""), "hub")
  }
}
