import Foundation
import SwiftUI
import Testing

@testable import PushKitCore
@testable import WidgetViews

// The lock screen's rectangular calendar drawn with the real SwiftUI host at the accessory's size, in dark: the full
// tree, the tree with nothing left out for the count, and the empty state. Neutral events. Skipped unless
// `WIDGET_RENDER_OUT` names a directory.

private struct LockFrame: View {
  let draw: WidgetDraw

  var body: some View {
    WidgetDrawView(draw: draw)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
      .frame(width: 160, height: 72)
      .background(Color.black)
      .foregroundStyle(.white)
      .environment(\.colorScheme, .dark)
  }
}

@Suite("Calendar lock render")
struct WidgetRenderCalendarLockTests {
  @Test("the rectangular calendar renders to a PNG", .enabled(if: ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] != nil))
  @MainActor
  func render() throws {
    guard let path = ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] else { return }
    let directory = URL(fileURLWithPath: path, isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let design = WidgetCalendarPresets.design(id: "cal", options: WidgetCalendarOptions(view: .agenda))
    let first: WidgetItem = [
      "title": .text("Meeting"), "detail": .text("10:00\u{2013}11:00 \u{00B7} Tomorrow 10:00"), "color": .color("#336699"),
    ]
    let second: WidgetItem = ["compact": .text("15:30 Dentist"), "color": .color("#336699")]
    let cases: [(String, WidgetData)] = [
      ("full", WidgetData(records: ["cal": ["moreToday": .flag(true), "moreTodayText": .text("+3 more today"), "emptyText": .text("Nothing scheduled")]], collections: ["cal.first": [first], "cal.second": [second]])),
      ("nomore", WidgetData(records: ["cal": ["moreToday": .flag(false), "moreTodayText": .text(""), "emptyText": .text("Nothing scheduled")]], collections: ["cal.first": [first], "cal.second": [second]])),
      ("empty", WidgetData(records: ["cal": ["moreToday": .flag(false), "emptyText": .text("Nothing scheduled")]], collections: [:])),
    ]
    for (name, data) in cases {
      let interpreter = WidgetInterpreter(design: design, data: data, locale: Locale(identifier: "en_GB"), languages: ["en"])
      try writePNG(LockFrame(draw: interpreter.draw(.accessoryRectangular)), to: directory.appendingPathComponent("lockcal-\(name).png"))
    }
  }
}
