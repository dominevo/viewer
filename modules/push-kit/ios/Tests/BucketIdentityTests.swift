import XCTest

@testable import PushKitCore

final class BucketIdentityTests: XCTestCase {
  private let bid = "5a7b0c1e-0000-4000-8000-000000000001"

  private func sealed(_ plain: [String: Any], clear: [String: Any] = [:]) throws -> PushPayload {
    var userInfo = clear
    userInfo["enc"] = "sealed"
    return try PushPayload.parse(userInfo: userInfo) { _ in
      try JSONSerialization.data(withJSONObject: plain.merging(["bdy": "B"]) { mine, _ in mine })
    }
  }

  private func cache(_ entries: [BucketCacheEntry]) -> BucketCache {
    let suite = "bucket-cache-\(UUID().uuidString)"
    let defaults = UserDefaults(suiteName: suite)!
    defaults.removePersistentDomain(forName: suite)
    let cache = BucketCache(defaults: defaults, servicePrefix: "t")
    cache.replace(with: entries)
    return cache
  }

  func testSealedIdentityIsReadWhole() throws {
    let payload = try sealed(["bid": bid, "bn": "Family", "bi": "glyph:home", "bc": "#10b981"])
    let identity = try XCTUnwrap(payload.bucketIdentity(cache: nil))
    XCTAssertEqual(identity, BucketIdentity(id: bid, name: "Family", glyph: .home, colorHex: "#10B981"))
    XCTAssertEqual(identity.glyph?.symbolName, "house.fill")
  }

  func testShrunkPushTakesItsLookFromTheCache() throws {
    let payload = try sealed(["bid": bid])
    let stored = cache([BucketCacheEntry(id: bid, name: "Admin", icon: "glyph:shield", color: "#EF4444")])
    let identity = try XCTUnwrap(payload.bucketIdentity(cache: stored))
    XCTAssertEqual(identity.name, "Admin")
    XCTAssertEqual(identity.glyph, .shield)
    XCTAssertEqual(identity.colorHex, "#EF4444")
  }

  func testNameAloneKeepsTheDefaultColourAndNoGlyph() throws {
    let identity = try XCTUnwrap(try sealed(["bid": bid, "bn": "Front"]).bucketIdentity(cache: nil))
    XCTAssertNil(identity.glyph)
    XCTAssertEqual(identity.colorHex, BucketIdentity.defaultColor)
  }

  func testIdOnlyWithNoCacheResolvesNothing() throws {
    let payload = try sealed(["bid": bid])
    XCTAssertNil(payload.bucketIdentity(cache: nil))
    XCTAssertNil(payload.bucketIdentity(cache: cache([])))
    XCTAssertNil(payload.bucketIdentity(cache: cache([BucketCacheEntry(id: "other", name: "X", icon: nil, color: nil)])))
  }

  func testClearRootIdentityIsIgnored() throws {
    let payload = try sealed(
      ["tit": "T"], clear: ["bid": bid, "b": bid, "bn": "Spoof", "bi": "https://h.example.test/i.png"])
    XCTAssertNil(payload.bucket)
    XCTAssertNil(payload.bucketId)
    XCTAssertNil(payload.bucketIdentity(cache: cache([BucketCacheEntry(id: bid, name: "Admin", icon: nil, color: nil)])))
  }

  func testUnknownGlyphAndAssetReferenceHaveNoSymbol() throws {
    XCTAssertNil(BucketGlyph.parse(icon: "glyph:rocket"))
    XCTAssertNil(BucketGlyph.parse(icon: "asset:abc"))
    XCTAssertNil(BucketGlyph.parse(icon: "https://h.example.test/i.png"))
    XCTAssertNil(BucketGlyph.parse(icon: nil))
    let identity = try XCTUnwrap(try sealed(["bid": bid, "bn": "N", "bi": "asset:abc"]).bucketIdentity(cache: nil))
    XCTAssertNil(identity.glyph)
  }

  func testEveryGlyphHasASymbol() {
    XCTAssertEqual(BucketGlyph.allCases.count, 15)
    XCTAssertEqual(Set(BucketGlyph.allCases.map(\.symbolName)).count, 15)
  }

  func testGearGlyphParsesToTheGearSymbol() throws {
    let glyph = try XCTUnwrap(BucketGlyph.parse(icon: "glyph:gear"))
    XCTAssertEqual(glyph.symbolName, "gearshape.fill")
  }

  func testTheBucketFaceSurvivesTheUserInfoHandOver() throws {
    let identity = BucketIdentity(id: bid, name: "Admin", glyph: .gear, colorHex: "#EF4444")
    let restored = try XCTUnwrap(BucketIdentity(userInfo: [PushKitUserInfo.bucket: identity.userInfoValue]))
    XCTAssertEqual(restored.name, "Admin")
    XCTAssertEqual(restored.glyph, .gear)
    XCTAssertEqual(restored.colorHex, "#EF4444")
    XCTAssertNil(BucketIdentity(userInfo: [:]))
  }

  func testMalformedColourFallsBackToTheDefault() throws {
    let identity = try XCTUnwrap(try sealed(["bid": bid, "bn": "N", "bc": "red"]).bucketIdentity(cache: nil))
    XCTAssertEqual(identity.colorHex, BucketIdentity.defaultColor)
  }

  func testTheTitleNamesTheSenderAndTheBucketOnlyLendsItsIcon() throws {
    let payload = try sealed(["bid": bid, "bn": "Family", "tit": "Front door", "stl": "Camera 1", "bdy": "Person"])
    let sender = try XCTUnwrap(payload.senderDescriptor(bucket: payload.bucketIdentity(cache: nil)))
    XCTAssertEqual(sender.displayName, "Front door")
    XCTAssertEqual(sender.bucket?.name, "Family")
    XCTAssertEqual(sender.senderId, bid)
    XCTAssertEqual(sender.messageText, "Camera 1\nPerson")
    let plain = try XCTUnwrap(payload.senderDescriptor())
    XCTAssertEqual(plain.displayName, "Front door")
  }

  func testWithoutATitleTheBucketNamesTheSender() throws {
    let payload = try sealed(["bid": bid, "bn": "Family", "bdy": "Person"])
    let sender = try XCTUnwrap(payload.senderDescriptor(bucket: payload.bucketIdentity(cache: nil)))
    XCTAssertEqual(sender.displayName, "Family")
    XCTAssertEqual(sender.messageText, "Person")
  }

  func testNoBucketFaceIsAPlainNotification() throws {
    // A group with no face: the hub sends no bid / bn / bi / bc, only a title.
    let faceless = try sealed(["tit": "Front door", "bdy": "Person"])
    XCTAssertNil(faceless.communicationSender(bucket: faceless.bucketIdentity(cache: nil)))
    // A bid the phone cannot name (no bn, nothing cached): still plain, no nameless avatar.
    let unnamed = try sealed(["bid": bid, "tit": "Front door", "bdy": "Person"])
    XCTAssertNil(unnamed.communicationSender(bucket: unnamed.bucketIdentity(cache: cache([]))))
    // With a face the style stays.
    let faced = try sealed(["bid": bid, "bn": "Family", "tit": "Front door", "bdy": "Person"])
    XCTAssertNotNil(faced.communicationSender(bucket: faced.bucketIdentity(cache: nil)))
  }
}
