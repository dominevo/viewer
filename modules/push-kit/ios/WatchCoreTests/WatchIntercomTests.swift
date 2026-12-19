import XCTest

@testable import PushKitCore
@testable import WatchCore

final class WatchIntercomTests: XCTestCase {
  private let en = ["en"]

  // MARK: key

  func testKeyRoundTrips() {
    XCTAssertEqual(WatchTalkKey.decode(WatchTalkKey.encode(.device(12))), .device(12))
    XCTAssertEqual(WatchTalkKey.decode(WatchTalkKey.encode(.group("kitchen:1"))), .group("kitchen:1"))
  }

  func testMalformedKeysNameNothing() {
    for key in ["", "d:", "g:", "d:0", "d:-3", "d:x", "d:012", "x:5", "12"] {
      XCTAssertNil(WatchTalkKey.decode(key), key)
    }
  }

  // MARK: link

  func testTalkLinkRoundTripsForADeviceAndAnAwkwardGroupId() {
    for target in [WalkieTarget.device(7), .group("a b/c?d#é")] {
      XCTAssertEqual(WatchDeepLink.parse(WatchDeepLink.url(for: .talk(target))), .talk(target))
    }
  }

  func testMalformedTalkLinksLandOnTheHome() {
    for text in ["talk", "talk/device/0", "talk/device/x", "talk/room/4", "talk/group", "talk/device/1/2"] {
      XCTAssertEqual(WatchDeepLink.parse(URL(string: "dominevo-watch://\(text)")!), .home, text)
    }
  }

  func testATalkLinkNeedsNoTileAndNeverWaits() {
    XCTAssertEqual(
      WatchDeepLink.resolve(.talk(.device(9)), pool: WatchTilePool(), load: .loading), .talk(.device(9)))
  }

  // MARK: snapshot

  func testSnapshotKeepsTalkTargetsAndReadsAFileWithoutThem() throws {
    var snapshot = WatchComplicationSnapshot()
    XCTAssertTrue(snapshot.setTalkTargets([WatchTalkTarget(target: .group("g1"), name: "House")]))
    XCTAssertFalse(snapshot.setTalkTargets([WatchTalkTarget(target: .group("g1"), name: "House")]))
    let decoded = WatchComplicationSnapshot.decode(try XCTUnwrap(snapshot.encode()))
    XCTAssertEqual(decoded?.talkTarget("g:g1")?.name, "House")
    let old = Data(#"{"v":1,"devices":[],"favourites":[3],"listed":[]}"#.utf8)
    XCTAssertEqual(WatchComplicationSnapshot.decode(old)?.favourites, [3])
    XCTAssertEqual(WatchComplicationSnapshot.decode(old)?.talkTargets, [])
  }

  // MARK: look

  func testLookNamesTheTargetAndAUnknownOneFallsBackToTheGenericName() {
    var snapshot = WatchComplicationSnapshot()
    snapshot.setTalkTargets([WatchTalkTarget(target: .device(4), name: "Hall")])
    let known = WatchTalkLook.make(key: "d:4", snapshot: snapshot, preferredLanguages: en)
    XCTAssertEqual(known.title, "Hall")
    XCTAssertEqual(known.symbol, "mic.fill")
    let missing = WatchTalkLook.make(key: "g:gone", snapshot: snapshot, preferredLanguages: en)
    XCTAssertEqual(missing.title, WatchComplicationText.text(.talkFallbackName, preferredLanguages: en))
    XCTAssertEqual(missing.symbol, "person.2.fill")
  }

  func testUnconfiguredComplicationAsksAndOpensTheHome() {
    let look = WatchTalkLook.make(key: nil, snapshot: WatchComplicationSnapshot(), preferredLanguages: en)
    XCTAssertEqual(look.stateLine, "Choose who to talk to")
    XCTAssertEqual(WatchTalkLook.url(key: nil), WatchDeepLink.url(for: .home))
    XCTAssertEqual(WatchTalkLook.url(key: "d:4"), WatchDeepLink.url(for: .talk(.device(4))))
  }
}
