import UserNotifications
import XCTest

@testable import PushKitCore

/// planning#1666: the system draws the category's buttons before our view runs, so a push with buttons goes out with the
/// category that has none, and the view sets the list. Whatever happens, a button is in the notification or in that list.
final class ButtonlessCategoryTests: XCTestCase {
  private let delivery = "dlv_AbCdEfGhIjKlMnOpQrStUv"
  private let acts: [[String: Any]] = [
    ["t": "RULE", "c": "home", "title": "Arm", "alarm": ["do": "arm", "mode": "home"]],
    ["t": "RULE", "c": "off", "title": "Disarm", "authenticationRequired": true, "alarm": ["do": "disarm"]],
    ["t": "RULE", "c": "door", "title": "Open the door", "icon": "open", "authenticationRequired": true],
    ["t": "OPEN_NOTIFICATION"], ["t": "SNOOZE", "v": 30], ["t": "SNOOZE", "v": 120], ["t": "DELETE"],
    ["t": 5, "v": "POST::https://hub.example.test/x?sig=1", "title": "Call"],
  ]

  private func built(_ acts: [[String: Any]]) throws -> BuiltCategory {
    let blob = try JSONSerialization.data(withJSONObject: ["act": acts])
    let payload = try PushPayload.parse(userInfo: ["e": "sealed", "n": delivery], language: "en") { _ in blob }
    return ActionCategoryBuilder.build(categoryId: "X", actions: payload.actions, hasToken: false, hasHubAccess: true)
  }
  /// The records after the trip to the content extension.
  private func records(_ built: BuiltCategory) throws -> [ButtonRecord] {
    let data = try PropertyListSerialization.data(
      fromPropertyList: ActionCategoryBuilder.userInfoValue(for: built.buttons), format: .binary, options: 0)
    return ButtonRecord.decode(userInfo: [PushKitUserInfo.buttons: try PropertyListSerialization.propertyList(from: data, format: nil)])
  }

  // MARK: the category

  func testAPushWithButtonsTakesTheCategoryThatHasNone() throws {
    let category = try XCTUnwrap(try built(acts).category)
    XCTAssertEqual(category.actions.count, acts.count)
    for existing: Set<String> in [[], ["X"], ["X", "X-media"]] {
      let plan = CategoryRegistration.plan(
        built: category, neededWithoutButtons: false, mediaCategoryId: "X-media", existingIds: existing, buttonless: true)
      switch plan {
      case .reuseExisting(let id): XCTAssertEqual(id, "X-media"); XCTAssertTrue(existing.contains(id))
      case .register(let one): XCTAssertEqual(one.identifier, "X-media"); XCTAssertTrue(one.actions.isEmpty)
      case .skip: XCTFail("its buttons would be nowhere")
      }
    }
  }

  func testAWatchThatCannotSetItsListKeepsTheButtonsInTheCategory() throws {
    let plan = CategoryRegistration.plan(
      built: try built(acts).category, neededWithoutButtons: true, mediaCategoryId: "X-media", existingIds: ["X-media"], buttonless: false)
    guard case .register(let category) = plan else { return XCTFail("\(plan)") }
    XCTAssertEqual(category.identifier, "X")
    XCTAssertEqual(category.actions.count, acts.count)
  }

  func testWithoutButtonsNothingChanges() {
    for buttonless in [false, true] {
      guard case .skip = CategoryRegistration.plan(
        built: nil, neededWithoutButtons: false, mediaCategoryId: "X-media", existingIds: ["X-media"], buttonless: buttonless)
      else { return XCTFail("nothing to show") }
    }
  }

  // MARK: what the watch said

  func testTheCategoryIsButtonlessOnlyWhenNoWatchCanLoseAButton() throws {
    let suite = "buttonless-\(UUID().uuidString)"
    let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
    defer { defaults.removePersistentDomain(forName: suite) }
    let fact = WatchMuteFact(defaults: defaults, servicePrefix: "p")
    let now = Date(timeIntervalSince1970: 1_000_000)
    let hour: TimeInterval = 3600
    XCTAssertFalse(fact.watchSetsButtons(now: now), "never written")
    defaults.set(["draws": true, "paired": false, "at": now.timeIntervalSince1970], forKey: "p.watchMutes")
    XCTAssertFalse(fact.watchSetsButtons(now: now), "written by a phone build that did not know the question")
    fact.record(paired: false, installed: false, report: [:], at: now)
    XCTAssertTrue(fact.watchSetsButtons(now: now), "no watch")
    XCTAssertTrue(fact.watchSetsButtons(now: now.addingTimeInterval(23 * hour)))
    XCTAssertFalse(fact.watchSetsButtons(now: now.addingTimeInterval(25 * hour)), "one may have been paired since")
    let able: [String: Any] = [WatchMuteFact.reportKey: true, WatchMuteFact.buttonsKey: true]
    fact.record(paired: true, installed: false, report: able, at: now)
    XCTAssertFalse(fact.watchSetsButtons(now: now), "a watch without our app")
    fact.record(paired: true, installed: true, report: [WatchMuteFact.reportKey: true], at: now)
    XCTAssertFalse(fact.watchSetsButtons(now: now), "an older watch app: it draws the durations and no more")
    XCTAssertTrue(fact.watchDraws(now: now), "and that is still known")
    fact.record(paired: true, installed: true, report: able, at: now)
    XCTAssertTrue(fact.watchSetsButtons(now: now))
    XCTAssertTrue(fact.watchSetsButtons(now: now.addingTimeInterval(6.9 * 24 * hour)))
    XCTAssertFalse(fact.watchSetsButtons(now: now.addingTimeInterval(7.1 * 24 * hour)), "too old to be known")
  }

  // MARK: the list of the view

  /// It is set from the records alone, before anything is read: no hub, an expired grant or a failed load is the same list.
  func testTheListOfTheViewIsTheOneTheCategoryHeldWithTheSameUnlockAndOpening() throws {
    let single = acts.filter { $0["v"] as? Int != 120 }
    let built = try built(single)
    let list = try XCTUnwrap(ActionCategoryBuilder.actionsToShow(for: try records(built), hidingVerdicts: false))
    XCTAssertEqual(list, try XCTUnwrap(built.category).actions, "identifier, title, options and icon")
    XCTAssertEqual(list.filter { $0.options.contains(.authenticationRequired) }.map(\.identifier), ["pk.1", "pk.2"])
    XCTAssertEqual(list.filter { $0.options.contains(.foreground) }.map(\.identifier), ["pk.3"])
  }

  func testEveryButtonIsInTheNotificationOrInTheListOnALockedPhoneToo() throws {
    let records = try records(try built(acts))
    for unlocked in [true, false] {
      let inside = try XCTUnwrap(AlarmButtons(records) { unlocked }).inside
      let closed = try XCTUnwrap(ActionCategoryBuilder.actionsToShow(for: records, hidingVerdicts: false, drawnInside: inside))
      let open = try XCTUnwrap(ActionCategoryBuilder.actionsToShow(for: records, hidingVerdicts: false, drawnInside: inside, choosingMute: true))
      XCTAssertEqual(inside, unlocked ? ["pk.0", "pk.1"] : ["pk.0"])
      let reached = inside.union((closed + open).map(\.identifier)).subtracting([MuteGroup.openId, MuteGroup.backId])
      XCTAssertEqual(reached, Set(records.map(\.identifier)), "unlocked \(unlocked)")
      XCTAssertTrue(inside.isDisjoint(with: closed.map(\.identifier)))
    }
  }

  func testWithoutRecordsTheListIsLeftAlone() {
    XCTAssertNil(ActionCategoryBuilder.actionsToShow(for: ButtonRecord.decode(userInfo: [:]), hidingVerdicts: false))
  }
}
