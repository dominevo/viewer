import Foundation
import Testing

@testable import PushKitCore

// How a widget button hands its command to an App Intent and to the app (planning#1399, phase 2): the command travels as
// one JSON string parameter, and an open goes to the device page.

@Suite("Widget command hand over")
struct WidgetCommandHandOverTests {
  @Test("a command survives the intent parameter")
  func roundTrip() {
    let command = WidgetCommand(ref: .device(7), action: "setSetpoint", operand: .step(-1), guarded: false)
    let json = command.json
    #expect(json != nil)
    #expect(json.flatMap(WidgetCommand.init(json:)) == command)
  }

  @Test("an unreadable parameter is nil, never a half command")
  func unreadable() {
    #expect(WidgetCommand(json: "") == nil)
    #expect(WidgetCommand(json: "{\"action\":\"turnOn\"}") == nil)
    #expect(WidgetCommand(json: "not json") == nil)
  }

  @Test("a device opens its page, an action opens nothing")
  func deviceLink() {
    #expect(WidgetDeepLink.url(forDevice: 12, scheme: "dominevo")?.absoluteString == "dominevo://device/12")
    #expect(WidgetDeepLink.url(forDevice: 12, scheme: "")?.absoluteString == "dominevo://device/12")
    #expect(WidgetDeepLink.url(for: WidgetCommand(ref: .device(3), action: "x"), scheme: "app")?.absoluteString == "app://device/3")
    #expect(WidgetDeepLink.url(for: WidgetCommand(ref: .action("house-alarm"), action: "x"), scheme: "app") == nil)
    #expect(WidgetDeepLink.url(forDevice: 0, scheme: "app") == nil)
  }
}
