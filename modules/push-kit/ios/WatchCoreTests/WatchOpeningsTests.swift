import XCTest

@testable import PushKitCore
@testable import WatchCore

/// The tap of a widget from the system to its page (planning#1654), across the homes it can outlive: the pairing read at a cold start,
/// the first pairing and a hub switch each replace the home, and a new one starts with nothing.
final class WatchOpeningsTests: XCTestCase {
  /// The home's views, as `WatchHomeView` drives them: one per identity of the root.
  private struct Home {
    let hub: WatchShownHub
    var links = WatchLinkFlow()
    var path: [WatchRoute] = []
    var containers: [WatchContainer]?
    var load = WatchHomeLoad.loading

    init(_ hub: WatchShownHub) { self.hub = hub }

    mutating func take(_ shelf: inout WatchOpenings<String>, now: Double = 1) {
      guard case .link(let link)? = shelf.waiting(on: hub, now: now) else { return }
      links.take(link)
      resolve(&shelf)
    }

    mutating func resolve(_ shelf: inout WatchOpenings<String>) {
      guard let step = links.resolve(containers: containers, load: load, path: path) else { return }
      go(step.path, &shelf)
      if let opened = step.opened { shelf.settle(opened) }
    }

    mutating func go(_ next: [WatchRoute], _ shelf: inout WatchOpenings<String>) {
      path = next
      if let left = links.pathChanged(path) { shelf.settle(left) }
    }

    mutating func listed(_ shelf: inout WatchOpenings<String>) {
      (containers, load) = ([], .loaded)
      resolve(&shelf)
    }
  }

  private let a = WatchShownHub.known("hub-a")
  private let b = WatchShownHub.known("hub-b")
  private let unpaired = WatchShownHub.known(nil)

  private func notification(_ id: String) -> WatchNotificationLink {
    WatchNotificationLink(notificationId: id, choice: .page, deviceId: nil, kind: nil, hub: .hub("hub-a"))
  }

  private func shelf(_ target: WatchDeepLink.Target = .device(5), hub: String? = "hub-a", at now: Double = 0) -> WatchOpenings<String> {
    var shelf = WatchOpenings<String>()
    shelf.offer(target, hub: hub, now: now)
    return shelf
  }

  // MARK: A home rebuilt

  func testATapThatStartsTheAppOutlivesTheHomeRebuiltWhenThePairingIsRead() {
    var shelf = shelf()
    var early = Home(.unknown)
    early.take(&shelf)
    early.listed(&shelf)
    XCTAssertEqual(early.path, [], "about to be replaced: it opens nothing, so nothing is lost with it")
    var home = Home(a)
    home.take(&shelf)
    XCTAssertEqual(home.path, [.linkWait(5)])
    home.listed(&shelf)
    XCTAssertEqual(home.path, [.device(5)])
    var next = Home(a)
    next.take(&shelf)
    XCTAssertEqual(next.path, [], "opened once")
  }

  func testATapOutlivesTheFirstPairing() {
    var shelf = shelf(hub: nil)
    var home = Home(unpaired)
    home.load = .notPaired
    home.take(&shelf)
    XCTAssertEqual(home.path, [.linkWait(5)], "the page that says to pair")
    var paired = Home(a)
    paired.take(&shelf)
    paired.listed(&shelf)
    XCTAssertEqual(paired.path, [.device(5)])
  }

  func testATalkLinkIsHeldTheSameWay() {
    var shelf = shelf(.talk(.device(9)))
    var early = Home(.unknown)
    early.take(&shelf)
    var home = Home(a)
    home.take(&shelf)
    XCTAssertEqual(home.path, [.talk(.device(9))])
    XCTAssertNil(shelf.latest(now: 1))
  }

  // MARK: Another hub, another time

  func testAHubSwitchDropsTheTapForGood() {
    var shelf = shelf()
    var home = Home(a)
    home.take(&shelf)
    var other = Home(b)
    other.take(&shelf)
    other.listed(&shelf)
    XCTAssertEqual(other.path, [], "device 5 of the other hub is another device")
    var back = Home(a)
    back.take(&shelf)
    XCTAssertEqual(back.path, [], "switching back does not replay it")
  }

  func testATapOfAHubThatWasUnpairedIsNotOpenedOnTheNextOne() {
    var shelf = shelf()
    XCTAssertNotNil(shelf.waiting(on: unpaired, now: 1))
    XCTAssertNil(shelf.waiting(on: b, now: 2))
    // One taken by the first hub is that hub's from then on.
    var first = self.shelf(hub: nil)
    XCTAssertNotNil(first.waiting(on: a, now: 1))
    XCTAssertNil(first.waiting(on: b, now: 2))
  }

  func testAnOldTapIsNotOpenedLate() {
    let limit = WatchOpenings<String>.linkLifetime
    var fresh = shelf()
    XCTAssertNotNil(fresh.waiting(on: a, now: limit))
    XCTAssertNil(fresh.waiting(on: a, now: limit + 1))
    XCTAssertNil(fresh.waiting(on: a, now: 1), "dropped")
  }

  func testAPersonWhoStaysOnTheWaitingPageStillGetsTheDevice() {
    var shelf = shelf()
    var home = Home(a)
    home.load = .unreachable(nil)
    home.take(&shelf)
    // Retry, long after the tap.
    XCTAssertNil(shelf.waiting(on: a, now: 10_000))
    home.listed(&shelf)
    XCTAssertEqual(home.path, [.device(5)])
  }

  func testLeavingTheWaitingPageGivesTheTapUpInEveryHome() {
    var shelf = shelf()
    var home = Home(a)
    home.take(&shelf)
    home.go([], &shelf)
    home.listed(&shelf)
    XCTAssertEqual(home.path, [])
    var next = Home(a)
    next.take(&shelf)
    XCTAssertEqual(next.path, [])
  }

  // MARK: The latest action wins

  func testATapAfterANotificationReplacesIt() {
    var shelf = WatchOpenings<String>()
    shelf.offer(notification("n-1"), content: "A", now: 0)
    shelf.offer(.device(5), hub: "hub-a", now: 1)
    guard case .link(let link)? = shelf.waiting(on: a, now: 2) else { return XCTFail("the tap") }
    XCTAssertEqual(link.target, .device(5))
    XCTAssertFalse(shelf.claim(notification("n-1")), "a lookup that ends late lands nothing")
    shelf.settle(link)
    XCTAssertNil(shelf.waiting(on: a, now: 2), "the notification does not come back")
    XCTAssertEqual(shelf.content(for: "n-1"), "A", "a page already open keeps its content")
  }

  func testANotificationAfterATapReplacesIt() {
    var shelf = shelf()
    var home = Home(a)
    home.take(&shelf)
    shelf.offer(notification("n-1"), content: "A", now: 1)
    XCTAssertEqual(shelf.latest(now: 1), .notification(notification("n-1")))
    XCTAssertEqual(shelf.waiting(on: a, now: 2), .notification(notification("n-1")))
    home.links.giveUp()
    home.listed(&shelf)
    XCTAssertEqual(home.path, [.linkWait(5)], "the list opens nothing over the notification")
    XCTAssertTrue(shelf.claim(notification("n-1")))
    XCTAssertNil(shelf.waiting(on: a, now: 2), "the tap does not come back")
  }

  func testANotificationNamesItsOwnHubSoASwitchKeepsIt() {
    var shelf = WatchOpenings<String>()
    shelf.offer(notification("n-1"), content: nil, now: 0)
    XCTAssertNil(shelf.waiting(on: .unknown, now: 1), "that home is about to be replaced")
    XCTAssertEqual(shelf.waiting(on: b, now: 1), .notification(notification("n-1")))
  }

  func testTheSameWidgetTappedAgainIsANewTap() throws {
    var shelf = shelf()
    let first = shelf.latest(now: 1)
    shelf.offer(.device(5), hub: "hub-a", now: 1)
    XCTAssertNotEqual(shelf.latest(now: 1), first)
    // What ends the first tap leaves the second.
    guard case .link(let old)? = first else { return XCTFail("the first tap") }
    shelf.settle(old)
    XCTAssertNotNil(shelf.latest(now: 1))
  }

  // MARK: The page a link opened

  func testAHomeLinkNeverClosesAPageOpenedByHandAfterBack() {
    var shelf = shelf()
    var home = Home(a)
    (home.containers, home.load) = ([], .loaded)
    home.take(&shelf)
    XCTAssertEqual(home.path, [.device(5)])
    home.go([], &shelf)
    home.go([.section(.devices), .device(5)], &shelf)
    shelf.offer(.home, hub: "hub-a", now: 1)
    home.take(&shelf)
    XCTAssertEqual(home.path, [.section(.devices), .device(5)])
  }

  func testAHomeLinkStillClosesThePageALinkOpened() {
    var shelf = shelf()
    var home = Home(a)
    (home.containers, home.load) = ([], .loaded)
    home.take(&shelf)
    shelf.offer(.home, hub: "hub-a", now: 1)
    home.take(&shelf)
    XCTAssertEqual(home.path, [])
  }

  func testATalkPageAlreadyOpenedByHandStaysThePersons() {
    var shelf = shelf(.talk(.device(9)))
    var home = Home(a)
    home.path = [.walkie, .talk(.device(9))]
    home.take(&shelf)
    shelf.offer(.home, hub: "hub-a", now: 1)
    home.take(&shelf)
    XCTAssertEqual(home.path, [.walkie, .talk(.device(9))])
  }

  // MARK: The wiring

  /// The app compiles only for the watch. The tap is taken outside the identity that rebuilds the home, and every rebuilt home asks for it.
  func testTheTapIsTakenOutsideTheHomeThatIsRebuilt() throws {
    let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    func source(_ path: String) throws -> String { try String(contentsOf: root.appendingPathComponent(path), encoding: .utf8) }
    let app = try source("Watch/DominevoWatchApp.swift")
    let order = try ["WatchHomeView(hub: pairing.shown).id(pairing.shown)", ".onOpenURL { WatchNotificationInbox.shared.open($0) }"]
      .map { try XCTUnwrap(app.range(of: $0), $0).lowerBound }
    XCTAssertEqual(order, order.sorted())
    let home = try source("Watch/WatchHomeView.swift")
    XCTAssertFalse(home.contains(".onOpenURL"))
    let appear = try XCTUnwrap(home.range(of: "    .onAppear {\n      model.controller"))
    let taken = try XCTUnwrap(home.range(of: "      takeOpening()\n    }\n    .onChange(of: inbox.pending) { takeOpening() }"))
    XCTAssertLessThan(appear.lowerBound, taken.lowerBound)
    XCTAssertTrue(home.contains("switch inbox.current(on: hub)"))
    XCTAssertTrue(home.contains(".onChange(of: path) { pathChanged() }"))
    XCTAssertTrue(try source("Watch/WatchHub.swift").contains("shown = .known(book.activeHubId)"))
  }
}
