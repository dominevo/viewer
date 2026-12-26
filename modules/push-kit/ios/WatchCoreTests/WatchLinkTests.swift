import XCTest

@testable import PushKitCore
@testable import WatchCore

/// Where the tap of a widget on the face lands (planning#1654): the device's own page, a container's page, or the words
/// that say why neither can be shown.
final class WatchLinkTests: XCTestCase {
  private let ac = WatchContainer(id: 100, primaryChildId: 11, childIds: [10, 11, 12])

  // MARK: What a link opens

  func testADeviceLinkOpensTheDevicesOwnPage() {
    XCTAssertEqual(WatchDeepLink.resolve(.device(5), containers: [ac], load: .loaded), .open(.device(5)))
    // A child of a container, the primary included, is a device like any other.
    XCTAssertEqual(WatchDeepLink.resolve(.device(11), containers: [ac], load: .loaded), .open(.device(11)))
  }

  func testAContainerLinkOpensItsContainerPage() {
    XCTAssertEqual(WatchDeepLink.resolve(.device(100), containers: [ac], load: .loaded), .open(.container(100)))
  }

  func testADeviceTheHomeDoesNotListStillOpensItsPageWhichSaysItIsNotAvailable() {
    XCTAssertEqual(WatchDeepLink.resolve(.device(999), containers: [], load: .loaded), .open(.device(999)))
    XCTAssertEqual(WatchDeepLink.resolve(.device(999), containers: nil, load: .loaded), .open(.device(999)))
  }

  func testUntilTheHubListedItsDevicesTheLinkWaitsOnItsOwnPage() {
    // Whether the id is a container is not known yet.
    XCTAssertEqual(WatchDeepLink.resolve(.device(5), containers: nil, load: .loading), .wait(5))
    XCTAssertEqual(WatchDeepLink.resolve(.device(5), containers: nil, load: .unreachable(nil)), .wait(5))
  }

  func testAHomeAlreadyReadOpensThePageWhateverItsLastRefreshDid() {
    XCTAssertEqual(WatchDeepLink.resolve(.device(5), containers: [ac], load: .loading), .open(.device(5)))
    XCTAssertEqual(WatchDeepLink.resolve(.device(5), containers: [ac], load: .unreachable(nil)), .open(.device(5)))
  }

  func testAWatchWithNoAccessSaysSoInsteadOfOpening() {
    for load in [WatchHomeLoad.unauthorized, .notPaired] {
      XCTAssertEqual(WatchDeepLink.resolve(.device(5), containers: [ac], load: load), .wait(5), "\(load)")
      XCTAssertEqual(WatchDeepLink.resolve(.device(5), containers: nil, load: load), .wait(5), "\(load)")
    }
  }

  func testTheHomeLinkIsTheHome() {
    XCTAssertEqual(WatchDeepLink.resolve(.home, containers: nil, load: .loading), .home)
  }

  // MARK: What the waiting page says

  func testTheWaitingPageSpinsOrSaysWhyAndNeverLooksEmpty() {
    let failure = WatchNetFailure(kind: .timeout, domain: NSURLErrorDomain, code: -1001, pathStatus: "satisfied")
    XCTAssertEqual(WatchLinkPath.waitState(load: .loading), .loading)
    XCTAssertEqual(WatchLinkPath.waitState(load: .loaded), .loading)
    XCTAssertEqual(WatchLinkPath.waitState(load: .unreachable(failure)), .unreachable(failure))
    XCTAssertEqual(WatchLinkPath.waitState(load: .unauthorized), .unauthorized)
    XCTAssertEqual(WatchLinkPath.waitState(load: .notPaired), .notPaired)
  }

  // MARK: The path

  func testALinkedPageSitsOnTheHomeSoBackReturnsThere() {
    let deep: [WatchRoute] = [.section(.devices), .container(100), .device(10)]
    XCTAssertEqual(WatchLinkPath.landing(.open(.device(5)), path: deep), [.device(5)])
    XCTAssertEqual(WatchLinkPath.landing(.open(.container(100)), path: []), [.container(100)])
    XCTAssertEqual(WatchLinkPath.landing(.wait(5), path: deep), [.linkWait(5)])
  }

  func testTheWaitingPageGivesItsPlaceToTheDevicesPage() {
    XCTAssertEqual(WatchLinkPath.landing(.open(.device(5)), path: [.linkWait(5)]), [.device(5)])
  }

  func testTheSameLinkTwiceIsOnePage() {
    XCTAssertEqual(WatchLinkPath.landing(.open(.device(5)), path: [.device(5)]), [.device(5)])
  }

  func testATalkLinkIsPushedOnceWhereThePersonIs() {
    let talk = WatchRoute.talk(.device(9))
    XCTAssertEqual(WatchLinkPath.landing(.talk(.device(9)), path: [.walkie]), [.walkie, talk])
    XCTAssertEqual(WatchLinkPath.landing(.talk(.device(9)), path: [.walkie, talk]), [.walkie, talk])
    XCTAssertEqual(WatchLinkPath.landing(.talk(.device(9)), path: [.linkWait(5)]), [talk], "Back never shows a wait that cannot end")
  }

  func testAHomeLinkClosesOnlyThePageALinkOpened() {
    XCTAssertEqual(WatchLinkPath.landing(.home, path: [.device(5)], linked: .device(5)), [])
    XCTAssertEqual(WatchLinkPath.landing(.home, path: [.linkWait(5)], linked: .linkWait(5)), [])
    XCTAssertEqual(WatchLinkPath.landing(.home, path: [.walkie, .talk(.device(9))], linked: .talk(.device(9))), [.walkie])
    // A page the person opened stays, as it always did.
    XCTAssertEqual(WatchLinkPath.landing(.home, path: [.section(.devices), .device(5)]), [.section(.devices), .device(5)])
    XCTAssertEqual(
      WatchLinkPath.landing(.home, path: [.section(.devices), .device(6)], linked: .device(5)), [.section(.devices), .device(6)])
  }

  func testLeavingTheWaitingPageGivesTheLinkUp() {
    XCTAssertTrue(WatchLinkPath.waits(for: 5, path: [.linkWait(5)]))
    XCTAssertFalse(WatchLinkPath.waits(for: 5, path: []))
    XCTAssertFalse(WatchLinkPath.waits(for: 5, path: [.section(.devices)]))
    XCTAssertFalse(WatchLinkPath.waits(for: 5, path: [.linkWait(6)]))
  }
}
