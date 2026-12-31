import XCTest

@testable import PushKitCore

/// The one notification of an answered call that failed (planning#1756).
final class RingFailureNoticeTests: XCTestCase {
  private var defaults: UserDefaults!

  override func setUp() {
    defaults = UserDefaults(suiteName: "ring-failure-tests")
    defaults.removePersistentDomain(forName: "ring-failure-tests")
  }

  private func notice(hubKey: String?) -> RingFailureNotice? {
    RingFailureNotice(
      callId: "cid-1", camera: 7, cameraName: "Door", hubKey: hubKey, failure: "not-connected",
      onScreen: RingHubOnScreen(defaults: defaults), barrier: RingBarrier(defaults: defaults), preferredLanguages: ["en"])
  }

  func testOnlyTheHubOnScreenWithSomebodySignedInIsSaid() {
    let home = PushSlot.hub(key: "home")
    XCTAssertNil(notice(hubKey: home.id), "nobody signed in")
    XCTAssertTrue(RingHubOnScreen(defaults: defaults).set(isSignedIn: true, hubKey: "home"))
    XCTAssertNotNil(notice(hubKey: home.id))
    XCTAssertNil(notice(hubKey: PushSlot.hub(key: "work").id), "another server")
    XCTAssertNil(notice(hubKey: nil), "a ring that names no hub")
    RingBarrier(defaults: defaults).setRinging(false, slot: home)
    XCTAssertNil(notice(hubKey: home.id), "silenced")
  }

  func testTheOneSlotOfAnEarlierBuildIsAHubToo() {
    RingHubOnScreen(defaults: defaults).set(isSignedIn: true, hubKey: nil)
    XCTAssertNotNil(notice(hubKey: PushSlot.legacy.id))
    XCTAssertNil(notice(hubKey: PushSlot.hub(key: "home").id))
  }

  func testAChangeOfWhatIsOnScreenIsSaid() {
    let onScreen = RingHubOnScreen(defaults: defaults)
    XCTAssertTrue(onScreen.set(isSignedIn: true, hubKey: "home"))
    XCTAssertFalse(onScreen.set(isSignedIn: true, hubKey: "home"))
    XCTAssertTrue(onScreen.set(isSignedIn: false, hubKey: "home"))
  }

  func testItCarriesTheCameraNameOneSentenceAndTheLinkToTheCamera() {
    RingHubOnScreen(defaults: defaults).set(isSignedIn: true, hubKey: "home")
    let slot = PushSlot.hub(key: "home").id
    let said = notice(hubKey: slot)
    XCTAssertEqual(said?.identifier, "push-kit.ring.failed.cid-1")
    XCTAssertEqual(said?.title, "Door")
    XCTAssertEqual(said?.body, "Could not connect to the doorbell.")
    XCTAssertEqual(said?.userInfo, [PushKitUserInfo.tapURL: "dominevo://camera/7"])
    let lost = RingFailureNotice(
      callId: "cid-1", camera: 7, cameraName: "Door", hubKey: slot, failure: "lost",
      onScreen: RingHubOnScreen(defaults: defaults), barrier: RingBarrier(defaults: defaults), preferredLanguages: ["it"])
    XCTAssertEqual(lost?.body, "La connessione si è interrotta.")
  }

  func testWithoutThePermissionNothingIsPosted() {
    RingHubOnScreen(defaults: defaults).set(isSignedIn: true, hubKey: "home")
    let said = notice(hubKey: PushSlot.hub(key: "home").id)!
    for (allowed, count) in [(false, 0), (true, 1)] {
      let center = FakeNoticeCenter(allowed: allowed)
      said.post(to: center)
      XCTAssertEqual(center.added.count, count)
    }
  }
}

private final class FakeNoticeCenter: RingNoticeCenter {
  private let allowed: Bool
  private(set) var added: [RingFailureNotice] = []
  private(set) var removals = 0

  init(allowed: Bool) { self.allowed = allowed }

  func isAllowed(_ answer: @escaping (Bool) -> Void) { answer(allowed) }
  func add(_ notice: RingFailureNotice) { added.append(notice) }
  func removeAll(prefix: String) { removals += 1 }
}
