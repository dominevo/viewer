import XCTest

@testable import PushKitCore
@testable import WatchCore

/// planning#1634: "Review" in the long look, link by link up to the page that shows it. The choice crosses two scenes of the app
/// (the long look, then the app the system opens), so each hand-over is one that could lose it.
final class WatchReviewOpeningTests: XCTestCase {
  private let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
  private let id = "request-1"
  private let push: [AnyHashable: Any] = [PushKitUserInfo.reviewPath: "review/dlv_AbCdEfGhIjKlMnOpQrStUv"]

  private func defaults() throws -> UserDefaults { try XCTUnwrap(UserDefaults(suiteName: "WatchReviewOpening.\(UUID().uuidString)")) }

  private func link(_ hub: WatchHubTarget = .hub("hub-a")) -> WatchNotificationLink {
    WatchNotificationLink(notificationId: id, choice: .review, deviceId: nil, kind: nil, hub: hub)
  }

  /// Every pure link with the real types, one feeding the next: record, take, shelf, resolve, claim, path, content.
  func testTheChoiceReachesTheReviewPageWithTheNotificationItWasMadeOn() throws {
    XCTAssertTrue(WatchNotificationOpen.offersReview(userInfo: push))
    let shared = try defaults()
    // Two stores over one place: the long look writes, the app reads.
    XCTAssertTrue(WatchNotificationChoiceStore(defaults: shared).record(WatchNotificationRecord(link: link(), at: 1_000)))
    let taken = try XCTUnwrap(WatchNotificationChoiceStore(defaults: shared).take(for: id, now: 1_020)?.link)
    var shelf = WatchNotificationShelf<[AnyHashable: Any]>()
    shelf.offer(taken, content: push, now: 1_020)
    let pending = try XCTUnwrap(shelf.pending(now: 1_050))
    guard case .notification(let opening) = WatchDeepLink.resolve(.notification(pending), pool: WatchTilePool(), load: .loading) else {
      return XCTFail("a review waits for no device list")
    }
    XCTAssertTrue(shelf.claim(pending))
    XCTAssertEqual(WatchNotificationOpen.plan(opening, liveUp: false).path, [.notification(id), .notificationReview(id)])
    XCTAssertEqual(shelf.content(for: id).flatMap(ReviewHandOver.path(fromUserInfo:)), "review/dlv_AbCdEfGhIjKlMnOpQrStUv", "claimed, still readable")
  }

  /// A slow opening is not a lost one: the watch app can start cold.
  func testAColdStartKeepsTheChoice() throws {
    let store = WatchNotificationChoiceStore(defaults: try defaults())
    store.record(WatchNotificationRecord(link: link(), at: 1_000))
    XCTAssertEqual(store.take(for: id, now: 1_000 + WatchNotificationOpen.choiceLifetime)?.link.choice, .review)
  }

  /// A notification whose hub the watch does not hold keeps its choice too: the review then says why it is not there.
  func testAChoiceForAHubTheWatchDoesNotHoldIsStillAReview() throws {
    let store = WatchNotificationChoiceStore(defaults: try defaults())
    XCTAssertTrue(store.record(WatchNotificationRecord(link: link(.none), at: 1_000)))
    XCTAssertEqual(store.take(for: id, now: 1_001)?.link, link(.none))
  }

  /// The one way the choice is dropped is a hub that is only "the active one", so the long look never hands that over.
  func testTheLongLookNamesAHubBeforeAnythingCanBeTapped() throws {
    func source(_ path: String) throws -> String { try String(contentsOf: root.appendingPathComponent(path), encoding: .utf8) }
    let look = try source("Watch/LongLookModel.swift")
    XCTAssertTrue(look.contains("hub = WatchHub.shared.resolvedTarget(forBase: snapshot.userInfo[PushKitUserInfo.hub] as? String)"))
    XCTAssertTrue(look.contains("notificationId: requestId, choice: choice"))
    XCTAssertTrue(look.contains("requestId = snapshot.requestId"))
    let controller = try source("Watch/LongLookController.swift")
    let order = try [".record(WatchNotificationRecord(link: link", "performNotificationDefaultAction()"]
      .map { try XCTUnwrap(controller.range(of: $0), $0).lowerBound }
    XCTAssertEqual(order, order.sorted(), "recorded, then opened")
    let inbox = try source("Watch/WatchNotificationInbox.swift")
    XCTAssertTrue(inbox.contains("store.take(for: snapshot.requestId, now: Self.now)"), "the same identifier")
    XCTAssertTrue(inbox.contains("shelf.offer(link, content: snapshot, now: Self.now)"))
    let home = try source("Watch/WatchHomeView.swift")
    XCTAssertTrue(home.contains("guard inbox.claim(link) else { return }"))
    XCTAssertTrue(home.contains("case .notificationReview(let id): ReviewPage(id: id, path: $path).id(id)"))
    XCTAssertTrue(try source("Watch/ReviewPage.swift").contains("model.appear(userInfo: WatchNotificationInbox.shared.snapshot(for: id)?.userInfo)"))
  }
}
