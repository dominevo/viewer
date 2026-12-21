import XCTest

@testable import PushKitCore

final class BucketImageStoreTests: XCTestCase {
  private let png = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00])
  private let bid = "5a7b0c1e-0000-4000-8000-000000000001"

  private func store() -> BucketImageStore {
    BucketImageStore(
      directory: FileManager.default.temporaryDirectory.appendingPathComponent("bucket-images-\(UUID().uuidString)"))
  }

  func testIdShapeIsAFileSafeArtifactId() {
    XCTAssertTrue(BucketImageStore.isValidId("art_0123-AB"))
    for bad in ["", ".", "..", "../../etc/pw", "a/b", "a.b", "a b", "a?w=1", String(repeating: "a", count: 129)] {
      XCTAssertFalse(BucketImageStore.isValidId(bad), bad)
    }
  }

  func testWriteThenReadBack() throws {
    let images = store()
    XCTAssertNil(images.url(for: "art1"))
    try images.write(png, id: "art1")
    XCTAssertEqual(try Data(contentsOf: try XCTUnwrap(images.url(for: "art1"))), png)
    try images.write(Data([0xFF, 0xD8, 0xFF, 0xE0]), id: "art2")
    XCTAssertNotNil(images.url(for: "art2"))
  }

  func testRefusesWhatIsNotOurs() {
    let images = store()
    XCTAssertThrowsError(try images.write(png, id: "../x")) { XCTAssertEqual($0 as? BucketImageError, .invalidId) }
    XCTAssertThrowsError(try images.write(Data("<html>".utf8), id: "art1")) {
      XCTAssertEqual($0 as? BucketImageError, .notAnImage)
    }
    XCTAssertThrowsError(try images.write(png + Data(count: BucketImageStore.maxBytes), id: "art1")) {
      XCTAssertEqual($0 as? BucketImageError, .tooLarge)
    }
    XCTAssertNil(images.url(for: "art1"))
    XCTAssertNil(images.url(for: "../x"))
  }

  func testArtifactIconParsing() throws {
    XCTAssertEqual(BucketArtifactIcon.id(icon: "artifact:art_01"), "art_01")
    for junk in ["asset:0123456789ab", "glyph:home", "artifact:", "artifact:../x", "artifact:a/b", "https://h.example.test/i.png", nil] {
      XCTAssertNil(BucketArtifactIcon.id(icon: junk), junk ?? "nil")
    }
    let fromPush = SealedBucket(id: bid, name: "CI", icon: "artifact:art_01", color: "#24292f")
    let identity = try XCTUnwrap(fromPush.resolve())
    XCTAssertEqual(identity.imageId, "art_01")
    XCTAssertNil(identity.glyph)
    XCTAssertEqual(BucketIdentity(userInfo: ["pushKitBucket": identity.userInfoValue])?.imageId, "art_01")
    let glyph = try XCTUnwrap(SealedBucket(id: bid, name: "CI", icon: "glyph:home", color: nil).resolve())
    XCTAssertEqual(glyph.glyph, .home)
    XCTAssertNil(glyph.imageId)
    let old = try XCTUnwrap(SealedBucket(id: bid, name: "CI", icon: "asset:0123456789ab", color: nil).resolve())
    XCTAssertNil(old.imageId)
    XCTAssertNil(old.glyph)
  }
}
