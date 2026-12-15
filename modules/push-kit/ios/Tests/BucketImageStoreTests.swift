import XCTest

@testable import PushKitCore

final class BucketImageStoreTests: XCTestCase {
  private let png = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00])
  private let bid = "5a7b0c1e-0000-4000-8000-000000000001"

  private func store() -> BucketImageStore {
    BucketImageStore(
      directory: FileManager.default.temporaryDirectory.appendingPathComponent("bucket-images-\(UUID().uuidString)"))
  }

  func testHashShapeIsTwelveLowercaseHex() {
    XCTAssertTrue(BucketImageStore.isValidHash("0123456789ab"))
    for bad in ["", "0123456789A", "0123456789abc", "0123456789AB", "../../etc/pw", "0123456789ag"] {
      XCTAssertFalse(BucketImageStore.isValidHash(bad), bad)
    }
  }

  func testWriteThenReadBack() throws {
    let images = store()
    XCTAssertNil(images.url(for: "0123456789ab"))
    try images.write(png, hash: "0123456789ab")
    let file = try XCTUnwrap(images.url(for: "0123456789ab"))
    XCTAssertEqual(try Data(contentsOf: file), png)
    XCTAssertEqual(images.hashes(), ["0123456789ab"])
  }

  func testRefusesWhatIsNotOurs() {
    let images = store()
    XCTAssertThrowsError(try images.write(png, hash: "../x")) { XCTAssertEqual($0 as? BucketImageError, .invalidHash) }
    XCTAssertThrowsError(try images.write(Data("GIF89a".utf8), hash: "0123456789ab")) {
      XCTAssertEqual($0 as? BucketImageError, .notPNG)
    }
    let huge = png + Data(count: BucketImageStore.maxBytes)
    XCTAssertThrowsError(try images.write(huge, hash: "0123456789ab")) {
      XCTAssertEqual($0 as? BucketImageError, .tooLarge)
    }
    XCTAssertEqual(images.hashes(), [])
  }

  func testPruneKeepsOnlyTheNamedHashes() throws {
    let images = store()
    for hash in ["aaaaaaaaaaaa", "bbbbbbbbbbbb", "cccccccccccc"] { try images.write(png, hash: hash) }
    XCTAssertEqual(images.prune(keeping: ["bbbbbbbbbbbb"]), 2)
    XCTAssertEqual(images.hashes(), ["bbbbbbbbbbbb"])
  }

  func testAssetIconResolvesFromThePushAndFromTheCache() throws {
    XCTAssertEqual(BucketAssetIcon.hash(icon: "asset:0123456789ab"), "0123456789ab")
    XCTAssertNil(BucketAssetIcon.hash(icon: "asset:nothex"))
    XCTAssertNil(BucketAssetIcon.hash(icon: "glyph:home"))
    let fromPush = SealedBucket(id: bid, name: "CI", icon: "asset:0123456789ab", color: "#24292f")
    let identity = try XCTUnwrap(fromPush.resolve(cache: nil))
    XCTAssertEqual(identity.assetHash, "0123456789ab")
    XCTAssertNil(identity.glyph)
    XCTAssertEqual(BucketIdentity(userInfo: ["pushKitBucket": identity.userInfoValue])?.assetHash, "0123456789ab")
  }

  func testAShrunkPushTakesTheAssetFromTheCache() throws {
    let suite = "bucket-cache-\(UUID().uuidString)"
    let defaults = UserDefaults(suiteName: suite)!
    defaults.removePersistentDomain(forName: suite)
    let cache = BucketCache(defaults: defaults, servicePrefix: "t")
    cache.replace(with: [BucketCacheEntry(id: bid, name: "CI", icon: "asset:0123456789ab", color: nil)])
    let identity = try XCTUnwrap(SealedBucket(id: bid, name: nil, icon: nil, color: nil).resolve(cache: cache))
    XCTAssertEqual(identity.assetHash, "0123456789ab")
  }
}
