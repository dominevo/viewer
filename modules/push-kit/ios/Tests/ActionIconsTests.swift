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

  func testBuiltActionCarriesTheIcon() {
    let snooze = ActionModel(type: .snooze, value: nil, title: "Snooze", typed: true, minutes: 30)
    let built = ActionCategoryBuilder.build(categoryId: "c", actions: [snooze], hasToken: false, hasHubAccess: true)
    XCTAssertNotNil(built.category?.actions.first?.icon)
  }
}
