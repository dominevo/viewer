import XCTest

@testable import PushKitCore

final class BucketImageStoreTests: XCTestCase {
  private let png = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00])
  private let bid = "5a7b0c1e-0000-4000-8000-000000000001"

  private func store() -> BucketImageStore {
    BucketImageStore(
      directory: FileManager.default.temporaryDirectory.appendingPathComponent("group-images-\(UUID().uuidString)"))
  }

  func testIdShapeIsAFileSafeArtifactId() {
    XCTAssertTrue(BucketImageStore.isValidId("art_0123-AB"))
    for bad in ["", ".", "..", "../../etc/pw", "a/b", "a.b", "a b", "a?w=1", String(repeating: "a", count: 129)] {
      XCTAssertFalse(BucketImageStore.isValidId(bad), bad)
    }
  }

  func testWriteThenReadBack() throws {
    let images = store()
    XCTAssertNil(images.url(for: "art_AAAAAAAAAAAAAAAAAAAAAA"))
    try images.write(png, id: "art_AAAAAAAAAAAAAAAAAAAAAA")
    XCTAssertEqual(try Data(contentsOf: try XCTUnwrap(images.url(for: "art_AAAAAAAAAAAAAAAAAAAAAA"))), png)
    try images.write(Data([0xFF, 0xD8, 0xFF, 0xE0]), id: "art_BBBBBBBBBBBBBBBBBBBBBB")
    XCTAssertNotNil(images.url(for: "art_BBBBBBBBBBBBBBBBBBBBBB"))
  }

  func testRefusesWhatIsNotOurs() {
    let images = store()
    XCTAssertThrowsError(try images.write(png, id: "../x")) { XCTAssertEqual($0 as? BucketImageError, .invalidId) }
    XCTAssertThrowsError(try images.write(Data("<html>".utf8), id: "art_AAAAAAAAAAAAAAAAAAAAAA")) {
      XCTAssertEqual($0 as? BucketImageError, .notAnImage)
    }
    XCTAssertThrowsError(try images.write(png + Data(count: BucketImageStore.maxBytes), id: "art_AAAAAAAAAAAAAAAAAAAAAA")) {
      XCTAssertEqual($0 as? BucketImageError, .tooLarge)
    }
    XCTAssertNil(images.url(for: "art_AAAAAAAAAAAAAAAAAAAAAA"))
    XCTAssertNil(images.url(for: "../x"))
  }

  func testEachImageFormatIsAccepted() throws {
    let images = store()
    let webp = Data("RIFF".utf8) + Data([0, 0, 0, 0]) + Data("WEBP".utf8) + Data([0x56, 0x50])
    try images.write(png, id: "art_PPPPPPPPPPPPPPPPPPPPPP")
    try images.write(webp, id: "art_WWWWWWWWWWWWWWWWWWWWWW")
    XCTAssertEqual(try Data(contentsOf: try XCTUnwrap(images.url(for: "art_WWWWWWWWWWWWWWWWWWWWWW"))), webp)
    XCTAssertNotNil(images.url(for: "art_PPPPPPPPPPPPPPPPPPPPPP"))
  }

  func testTheSizeCeilingIsExactlyFiveHundredTwelveKiB() throws {
    let images = store()
    let id = "art_SSSSSSSSSSSSSSSSSSSSSS"
    let atLimit = png + Data(count: BucketImageStore.maxBytes - png.count)
    XCTAssertEqual(atLimit.count, 512 * 1024)
    XCTAssertNoThrow(try images.write(atLimit, id: id))
    XCTAssertThrowsError(try images.write(atLimit + Data([0]), id: "art_TTTTTTTTTTTTTTTTTTTTTT")) {
      XCTAssertEqual($0 as? BucketImageError, .tooLarge)
    }
  }

  func testNonImageBytesAreRefused() {
    for bytes in [Data("<html>".utf8), Data(), Data("RIFF....WAVE....".utf8)] {
      XCTAssertThrowsError(try store().write(bytes, id: "art_NNNNNNNNNNNNNNNNNNNNNN")) {
        XCTAssertEqual($0 as? BucketImageError, .notAnImage)
      }
    }
  }

  func testArtifactIconParsing() throws {
    XCTAssertEqual(BucketArtifactIcon.id(icon: "artifact:art_Cd-_Ef0123456789abcdef"), "art_Cd-_Ef0123456789abcdef")
    for junk in ["asset:0123456789ab", "glyph:home", "artifact:", "artifact:../x", "artifact:a/b", "https://h.example.test/i.png", nil] {
      XCTAssertNil(BucketArtifactIcon.id(icon: junk), junk ?? "nil")
    }
    let fromPush = SealedBucket(id: bid, name: "CI", icon: "artifact:art_Cd-_Ef0123456789abcdef", color: "#24292f")
    let identity = try XCTUnwrap(fromPush.resolve())
    XCTAssertEqual(identity.imageId, "art_Cd-_Ef0123456789abcdef")
    XCTAssertNil(identity.glyph)
    XCTAssertEqual(BucketIdentity(userInfo: ["pushKitBucket": identity.userInfoValue])?.imageId, "art_Cd-_Ef0123456789abcdef")
    let glyph = try XCTUnwrap(SealedBucket(id: bid, name: "CI", icon: "glyph:home", color: nil).resolve())
    XCTAssertEqual(glyph.glyph, .home)
    XCTAssertNil(glyph.imageId)
    let old = try XCTUnwrap(SealedBucket(id: bid, name: "CI", icon: "asset:0123456789ab", color: nil).resolve())
    XCTAssertNil(old.imageId)
    XCTAssertNil(old.glyph)
  }
}
