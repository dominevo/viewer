import XCTest

@testable import PushKitCore

final class ActionIconsTests: XCTestCase {
  func testTypedActionsGetPhoneSideSymbols() {
    func typed(_ type: ActionType) -> ActionModel {
      ActionModel(type: type, value: nil, title: "x", typed: true, minutes: 5)
    }
    XCTAssertEqual(ActionIcons.symbol(for: typed(.snooze)), "bell.slash")
    XCTAssertEqual(ActionIcons.symbol(for: typed(.postpone)), "clock")
    XCTAssertEqual(ActionIcons.symbol(for: typed(.delete)), "trash")
    XCTAssertEqual(ActionIcons.symbol(for: typed(.markAsRead)), "checkmark")
  }

  func testRuleButtonUsesItsIconValue() {
    let action = ActionModel(type: .backgroundCall, value: nil, title: "x", icon: "lock")
    XCTAssertEqual(ActionIcons.symbol(for: action), "lock")
    XCTAssertEqual(
      ActionIcons.symbol(for: ActionModel(type: .backgroundCall, value: nil, title: "x", icon: "nope")), ActionIcons.defaultSymbol)
    XCTAssertEqual(
      ActionIcons.symbol(for: ActionModel(type: .backgroundCall, value: nil, title: "x")), ActionIcons.defaultSymbol)
  }

  func testOnlyRuleButtonsGetTheDefault() {
    XCTAssertNil(ActionIcons.symbol(for: ActionModel(type: .openNotification, value: "n", title: "Open")))
    XCTAssertNil(ActionIcons.symbol(for: ActionModel(type: .navigate, value: "x", title: "Go")))
    XCTAssertNil(ActionIcons.symbol(for: ActionModel(type: .openNotification, value: "n", title: "Open", typed: true)))
  }

  // UNNotificationActionIcon does not expose its systemImageName, so the pure mapping is asserted above; this only
  // checks that an icon is attached exactly when a symbol is mapped.
  func testBuiltActionCarriesTheIconOnlyWhenMapped() {
    let snooze = ActionModel(type: .snooze, value: nil, title: "Snooze", typed: true, minutes: 30)
    let built = ActionCategoryBuilder.build(categoryId: "c", actions: [snooze], hasToken: false, hasHubAccess: true)
    XCTAssertNotNil(built.category?.actions.first?.icon)
    let open = ActionModel(type: .openNotification, value: "n", title: "Open")
    let plain = ActionCategoryBuilder.build(categoryId: "c", actions: [open], hasToken: false)
    XCTAssertNil(plain.category?.actions.first?.icon)
  }
}
