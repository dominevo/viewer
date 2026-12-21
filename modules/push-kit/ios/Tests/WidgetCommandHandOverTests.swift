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

  @Test("a control button read from hub data never keeps a slot; stamping puts the viewer's own back")
  func controlButtonSlotIsNeverBelieved() throws {
    let json = #"{"id":"on","label":"On","command":{"ref":{"kind":"device","deviceId":4},"action":"turnOn","slot":"other-hub"}}"#
    let button = try JSONDecoder().decode(WidgetControlButton.self, from: Data(json.utf8))
    #expect(button.command?.action == "turnOn")
    #expect(button.command?.slot == nil)
    #expect(button.stamped(slot: "mine").command?.slot == "mine")
  }

  @Test("a selected button survives decoding, stamping and the interpreter; an absent flag is false")
  func selectedButton() throws {
    let on = try JSONDecoder().decode(WidgetControlButton.self, from: Data(#"{"id":"on","label":"On","selected":true}"#.utf8))
    let off = try JSONDecoder().decode(WidgetControlButton.self, from: Data(#"{"id":"off","label":"Off"}"#.utf8))
    #expect(on.selected && !off.selected)
    #expect(on.stamped(slot: "mine").selected)
    let design = try JSONDecoder.widget().decode(
      WidgetDesign.self,
      from: Data(
        #"{"version":2,"place":"home","id":"t","name":"T","families":["medium"],"sources":[],"sizes":{"medium":{"kind":"list","of":"d.items","item":{"kind":"controls","bind":"$.controls","size":"s"}}}}"#.utf8))
    let data = WidgetData(collections: ["d.items": [["controls": .controls([.buttons([off, on])])]]])
    let drawn = WidgetInterpreter(design: design, data: data, locale: Locale(identifier: "en_US"), languages: ["en"]).draw(.medium)
    func strips(_ node: WidgetDraw) -> [[DrawControlButton]] {
      switch node {
      case .controls(let controls, _, _, _): return controls.compactMap { if case .buttons(let b) = $0 { return b } else { return nil } }
      case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return children.flatMap(strips)
      case .slot(_, let child), .button(_, _, let child): return strips(child)
      default: return []
      }
    }
    #expect(strips(drawn).first?.map(\.selected) == [false, true])
  }

  @Test("a device opens its page, an action opens nothing")
  func deviceLink() {
    #expect(WidgetDeepLink.url(forDevice: 12, scheme: "dominevo")?.absoluteString == "dominevo://device/12")
    #expect(WidgetDeepLink.url(forDevice: 12, scheme: "")?.absoluteString == "dominevo://device/12")
    #expect(WidgetDeepLink.url(for: WidgetCommand(ref: .device(3), action: "x"), scheme: "app")?.absoluteString == "app://device/3")
    #expect(WidgetDeepLink.url(for: WidgetCommand(ref: .action("house-alarm"), action: "x"), scheme: "app") == nil)
    #expect(WidgetDeepLink.url(forDevice: 0, scheme: "app") == nil)
  }

  @Test("a device's remote opens remote/<id>, an action opens nothing")
  func remoteLink() {
    #expect(WidgetDeepLink.url(forRemoteOf: WidgetCommand(ref: .device(12), action: "remote.open"), scheme: "")?.absoluteString == "dominevo://remote/12")
    #expect(WidgetDeepLink.url(forRemoteOf: WidgetCommand(ref: .device(3), action: "x"), scheme: "app")?.absoluteString == "app://remote/3")
    #expect(WidgetDeepLink.url(forRemoteOf: WidgetCommand(ref: .action("house-alarm"), action: "x"), scheme: "app") == nil)
    #expect(WidgetDeepLink.url(forRemoteOf: WidgetCommand(ref: .device(0), action: "x"), scheme: "app") == nil)
  }
}

@Suite("Landing links")
struct WidgetLandingLinkTests {
  @Test func buildsTheLandingLinkWithTheTargetEncoded() {
    #expect(WidgetDeepLink.url(forLanding: "calendar", target: "day:2026-12-21", scheme: "app")?.absoluteString == "app://landing/calendar?t=day%3A2026-12-21")
    #expect(WidgetDeepLink.url(forLanding: "calendar", target: "event:101", scheme: "")?.absoluteString == "dominevo://landing/calendar?t=event%3A101")
    #expect(WidgetDeepLink.url(forLanding: "calendar", scheme: "app")?.absoluteString == "app://landing/calendar")
  }

  @Test func refusesAMalformedAppIdOrTarget() {
    #expect(WidgetDeepLink.url(forLanding: "", target: nil, scheme: "app") == nil)
    #expect(WidgetDeepLink.url(forLanding: "a/b", target: nil, scheme: "app") == nil)
    #expect(WidgetDeepLink.url(forLanding: "calendar", target: "Day:2026-12-21", scheme: "app") == nil)
    #expect(WidgetDeepLink.url(forLanding: "calendar", target: "day:", scheme: "app") == nil)
    #expect(WidgetDeepLink.url(forLanding: "calendar", target: "nonsense", scheme: "app") == nil)
  }

  @Test func targetsCarryTheDayAndOnlyAHubEventId() {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "UTC")!
    #expect(WidgetDeepLink.dayTarget(Date(timeIntervalSince1970: 1_766_275_200), calendar: calendar) == "day:2025-12-21")
    let start = Date(timeIntervalSince1970: 0)
    let hub = CalendarEventItem(id: "101", calendarId: "c", source: .hub, title: "Dentist", start: start, end: start, allDay: false, colorHex: "#336699")
    let phone = CalendarEventItem(id: "101", calendarId: "c", source: .phone, title: "Meeting", start: start, end: start, allDay: false, colorHex: "#336699")
    #expect(WidgetDeepLink.eventTarget(hub) == "event:101")
    #expect(WidgetDeepLink.eventTarget(phone) == nil)
  }
}
