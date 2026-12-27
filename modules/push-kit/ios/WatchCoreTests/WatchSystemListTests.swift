import UserNotifications
import XCTest

@testable import PushKitCore
@testable import WatchCore

/// planning#1666: a push whose category has no buttons. What the long look does not draw it puts in the system's list itself,
/// from the notification's records, so every button is in one of the two and only there.
final class WatchSystemListTests: XCTestCase {
  private let light: [String: Any] = ["id": "light", "type": "RULE", "title": "Light", "rule": "a", "icon": "light"]
  private let door: [String: Any] = ["id": "door", "type": "RULE", "title": "Door", "rule": "b", "authenticationRequired": true]
  private let arm: [String: Any] = ["id": "arm", "type": "RULE", "title": "Arm", "rule": "c", "alarm": ["do": "arm", "mode": "home"]]
  private let off: [String: Any] = [
    "id": "off", "type": "RULE", "title": "Disarm", "rule": "d", "authenticationRequired": true, "alarm": ["do": "disarm"],
  ]
  private let open: [String: Any] = ["id": "open", "type": "OPEN_NOTIFICATION", "title": "Open", "typed": true]
  private let m30: [String: Any] = ["id": "m30", "type": "SNOOZE", "title": "Mute 30", "typed": true, "minutes": 30]
  private let m60: [String: Any] = ["id": "m60", "type": "SNOOZE", "title": "Mute 60", "typed": true, "minutes": 60]
  private var all: [[String: Any]] { [arm, off, light, door, open, m30, m60] }

  private func info(_ buttons: [[String: Any]], access: Bool = true) -> [AnyHashable: Any] {
    var info: [AnyHashable: Any] = ["n": "dlv_AbCdEfGhIjKlMnOpQrStUv", PushKitUserInfo.buttons: buttons]
    if access { info.merge([PushKitUserInfo.hub: "https://hub.example.test", PushKitUserInfo.capability: "AbC"]) { $1 } }
    return info
  }

  /// The controller: the system's list as it is on screen, and what the long look makes of each delivery.
  private struct Look {
    var list = WatchSystemList()
    var onScreen: [UNNotificationAction] = []
    var shown: [String] { onScreen.map(\.identifier) }
    var body: [String] { (list.buttons?.body.map(\.identifier) ?? []) + (list.buttons?.alarm?.inside.sorted() ?? []) }

    /// `found`: what the system puts in the list at this delivery; nil leaves what is on screen.
    mutating func receive(
      _ info: [AnyHashable: Any], found: [UNNotificationAction]? = nil, buttonless: Bool = true, request: String = "r1", hub: String? = "hub-1",
      unlocked: Bool = true, missed: Bool = false
    ) {
      if let found { onScreen = found }
      let set = list.received(found: onScreen, buttonless: buttonless, userInfo: info) { given, previous in
        WatchLongLookButtons.plan(
          given: given, previous: previous, request: request, userInfo: info, missed: missed,
          alarm: { AlarmButtons.onWatch(userInfo: info, hub: hub, unlocked: { unlocked }) },
          rules: { WatchNotificationOpen.rules(userInfo: info, hub: hub, unlocked: { unlocked }) })
      }.set
      if let set { onScreen = set }
    }
  }

  private func assertNoneLost(_ look: Look, _ buttons: [[String: Any]], _ message: String, line: UInt = #line) {
    let places = look.shown + look.body
    XCTAssertEqual(places.sorted(), buttons.compactMap { $0["id"] as? String }.sorted(), message, line: line)
  }

  func testEveryButtonIsInTheBodyOrInTheListTheWatchSets() {
    for hub in ["hub-1", nil] {
      for unlocked in [true, false] {
        for access in [true, false] {
          var look = Look()
          let name = "hub \(hub ?? "none") unlocked \(unlocked) access \(access)"
          look.receive(info(all, access: access), found: [], hub: hub, unlocked: unlocked)
          assertNoneLost(look, all, name)
          let first = look.shown
          // The same request again, with the list the watch set and with the category's empty one.
          for found in [nil, []] as [[UNNotificationAction]?] {
            look.receive(info(all, access: access), found: found, hub: hub, unlocked: !unlocked)
            assertNoneLost(look, all, "\(name), again")
            XCTAssertEqual(look.shown, first, "\(name), again")
          }
        }
      }
    }
  }

  func testWhatTheWatchCannotRunIsLeftToTheSystem() {
    var look = Look()
    look.receive(info(all), found: [])
    XCTAssertEqual(look.shown, ["open"])
    look = Look()
    look.receive(info(all), found: [], unlocked: false)
    XCTAssertEqual(look.shown, ["off", "door", "open"], "locked")
    look = Look()
    look.receive(info(all, access: false), found: [], hub: nil)
    XCTAssertEqual(look.shown, ["arm", "off", "light", "door", "open", "m30", "m60"], "no hub: each duration by its own name")
  }

  func testTheSystemStillAsksForTheUnlockAndStillOpensTheApp() {
    var look = Look()
    look.receive(info(all), found: [], unlocked: false)
    XCTAssertEqual(look.onScreen, MuteGroup.categoryActions(for: ButtonRecord.decode(userInfo: info([off, door, open])), grouped: false))
    XCTAssertEqual(look.onScreen.map(\.options), [.authenticationRequired, .authenticationRequired, .foreground])
  }

  func testTheSameRequestWithOtherButtonsShowsTheNewOnes() {
    var look = Look()
    look.receive(info([light]), found: [])
    XCTAssertEqual(look.shown, [])
    look.receive(info([light, open]))
    XCTAssertEqual(look.shown, ["open"], "one that came with the second delivery")
    var renamed = open
    renamed["title"] = "Show"
    look.receive(info([light, renamed]))
    XCTAssertEqual(look.onScreen.map(\.title), ["Show"])
    look.receive(info([light]))
    XCTAssertEqual(look.shown, [], "one that is gone does not stay")
    look.receive(info([door, open]), request: "r2", hub: nil)
    XCTAssertEqual(look.shown, ["door", "open"], "another notification in the same controller")
  }

  func testAMissedNotificationDropsTheRulesButtonsAsBefore() {
    var look = Look()
    look.receive(info([light, open, m30]), found: [], missed: true)
    XCTAssertEqual(look.shown, ["open"])
    XCTAssertEqual(look.body, ["m30"])
  }

  func testWithoutRecordsNothingIsSetAndNothingIsInvented() {
    var look = Look()
    look.receive(["n": "x"], found: [])
    XCTAssertEqual(look.shown, [])
    XCTAssertEqual(look.body, [])
  }

  func testACategoryWithButtonsIsReadAsBefore() {
    let category = MuteGroup.categoryActions(for: ButtonRecord.decode(userInfo: info(all)), grouped: true)
    XCTAssertTrue(category.contains { $0.identifier == MuteGroup.openId })
    var look = Look()
    look.receive(info(all), found: category, buttonless: false, unlocked: false)
    XCTAssertEqual(look.shown, ["off", "door", "open"])
    assertNoneLost(look, all, "an older phone")
    for found in [nil, category] {
      look.receive(info(all), found: found, buttonless: false, unlocked: true)
      XCTAssertEqual(look.shown, ["off", "door", "open"])
    }
    // The category has not reached the watch, or holds nothing: the notification still says what it carries.
    look = Look()
    look.receive(info(all), found: [], buttonless: false, unlocked: false)
    XCTAssertEqual(look.shown, ["off", "door", "open"])
  }
}
