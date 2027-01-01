import Foundation
import SwiftUI
import Testing

@testable import PushKitCore
@testable import WidgetViews

// The lock screen's rectangular calendar drawn with the real SwiftUI host: from two rows to four, one column and two, only
// all-day events, long titles, nothing and nothing read; at the size of a current phone and of the smallest one. Neutral
// events. Skipped unless `WIDGET_RENDER_OUT` names a directory.

private struct LockFrame: View {
  let draw: WidgetDraw
  let size: CGSize
  var vibrant = false

  var body: some View {
    WidgetDrawView(draw: draw)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      .frame(width: size.width, height: size.height)
      .padding(8)
      .background(Color.gray)
      .environment(\.colorScheme, .dark)
      .environment(\.widgetRenderingMode, vibrant ? .vibrant : .fullColor)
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
    func timed(_ time: String, _ title: String, now: Bool = false, later: Bool = false) -> WidgetItem {
      ["time": .text(time), "title": .text(title), "now": .flag(now), "later": .flag(later)]
    }
    func data(_ rows: [WidgetItem], _ allDay: [String] = [], empty: String = "Niente in programma") -> WidgetData {
      WidgetData(
        records: ["cal": ["scheduleEmpty": .text(empty)]],
        collections: ["cal.agenda": rows, "cal.todayAllDay": allDay.map { ["title": .text($0)] }])
    }
    let shift = timed("ora", "Turno mattina", now: true), wednesday = timed("06:00", "mer \u{00B7} Turno mattina", later: true)
    let long = timed("ora", "Riunione con la scuola di musica", now: true), delivery = timed("16:15", "Consegna della spesa")
    let unread: WidgetItem = ["title": .text("Non è stato possibile leggere gli eventi"), "note": .flag(true)]
    let cases: [(String, WidgetData)] = [
      ("phone-1", data([delivery, unread])), ("phone-2-two", data([shift, delivery, unread], ["Organico"])),
      ("phone-3", data([shift, delivery, timed("18:30", "Dentista"), unread])),
      ("4-two", data([shift, delivery, timed("18:30", "Dentista"), wednesday], ["Vacanze scuola", "Raccolta carta e cartone"])),
      ("3-two", data([long, delivery, timed("18:30", "Visita dal dentista")], ["Vacanze scuola", "Organico"])),
      ("2-two", data([shift, timed("16:15", "Consegna spesa")], ["Vacanze scuola", "Organico"])),
      ("4-one", data([long, timed("16:15", "Consegna della spesa a domicilio"), timed("18:30", "Visita dal dentista"), wednesday])),
      ("2-one", data([timed("ora", "Riunione con la scuola", now: true), delivery])),
      ("1-one", data([delivery])),
      ("1-two", data([delivery], ["Organico"])),
      ("all-day", data([wednesday], ["Vacanze scuola", "Organico"])),
      ("12-hour", data([timed("now", "Morning shift", now: true), timed("12:15 PM", "Delivery"), timed("6:30 PM", "Dentist")], ["Holiday"])),
      ("empty", data([])),
      ("unread", data([], empty: "Non è stato possibile leggere gli eventi")),
    ]
    try renderLines(to: directory)
    for (name, data) in cases {
      let interpreter = WidgetInterpreter(design: design, data: data, locale: Locale(identifier: "it_IT"), languages: ["it"])
      for (label, size) in [("172x76", CGSize(width: 172, height: 76)), ("160x72", CGSize(width: 160, height: 72))] {
        try writePNG(
          LockFrame(draw: interpreter.draw(.accessoryRectangular), size: size), to: directory.appendingPathComponent("lock-\(name)-\(label).png"))
      }
      if name == "empty" || name == "unread" {
        try writePNG(
          LockFrame(draw: interpreter.draw(.accessoryRectangular), size: CGSize(width: 172, height: 76), vibrant: true),
          to: directory.appendingPathComponent("lock-\(name)-vibrant.png"))
      }
    }
  }

  /// The lock screen's own two writings (planning#1729), each case alone and all of one writing and size on a sheet.
  @MainActor
  private func renderLines(to directory: URL) throws {
    func timed(_ time: String, _ title: String, now: Bool = false, later: Bool = false) -> WidgetItem {
      ["time": .text(time), "title": .text(title), "now": .flag(now), "later": .flag(later)]
    }
    func data(_ rows: [WidgetItem], _ allDay: [String] = [], lead: String = "oggi", empty: String = "Niente in programma") -> WidgetData {
      WidgetData(
        records: ["cal": ["scheduleEmpty": .text(empty)]],
        collections: ["cal.agenda": rows, "cal.todayAllDay": allDay.map { ["title": .text($0), "lead": .text(lead)] }])
    }
    let shift = timed("ora", "Turno mattina", now: true), delivery = timed("16:15", "Consegna della spesa a domicilio")
    let dentist = timed("18:30", "Dentista"), wednesday = timed("06:00", "mer \u{00B7} Turno mattina", later: true)
    let unread: WidgetItem = ["title": .text("Non è stato possibile leggere gli eventi"), "note": .flag(true)]
    let morning = timed("now", "Morning shift", now: true), noon = timed("12:15 PM", "Delivery of the groceries"), evening = timed("6:30 PM", "Dentist")
    let cases: [(String, WidgetData)] = [
      ("it-no-all-day", data([shift, delivery, dentist, wednesday])),
      ("it-all-day-two", data([shift, delivery, dentist, wednesday], ["Vacanze scuola", "Raccolta carta e cartone"])),
      ("it-all-day-many-long", data([shift, delivery, dentist], ["Raccolta della carta e del cartone", "Vacanze scuola", "Organico", "Fiera", "Mercato"])),
      ("it-all-day-only", data([], ["Vacanze scuola", "Organico"])),
      ("it-tomorrow", data([wednesday], ["Vacanze scuola"])),
      ("it-tomorrow-alone", data([wednesday])),
      ("it-one", data([delivery])),
      ("it-unread", data([shift, unread], ["Organico"])),
      ("it-empty", data([])),
      ("en-12-hour", data([morning, noon, evening, timed("7:00 AM", "Wed \u{00B7} Morning shift", later: true)], ["School holidays", "Fair"], lead: "today")),
      ("en-12-hour-no-all-day", data([morning, noon, evening, timed("11:45 PM", "Night shift at the warehouse")], lead: "today")),
      ("en-24-hour", data([morning, timed("16:15", "Delivery of the groceries"), timed("18:30", "Dentist")], ["School holidays"], lead: "today")),
    ]
    for lines in ScheduleLines.allCases {
      let design = WidgetCalendarPresets.design(id: "cal", options: WidgetCalendarOptions(view: .agenda), lock: lines)
      for (label, size) in [("172x76", CGSize(width: 172, height: 76)), ("160x72", CGSize(width: 160, height: 72))] {
        let frames = cases.map { name, data in
          let locale = Locale(identifier: name.hasPrefix("en") ? "en_US" : "it_IT")
          let interpreter = WidgetInterpreter(design: design, data: data, locale: locale, languages: [name.hasPrefix("en") ? "en" : "it"])
          return (name, LockFrame(draw: interpreter.draw(.accessoryRectangular), size: size))
        }
        for (name, frame) in frames {
          try writePNG(frame, to: directory.appendingPathComponent("lines-\(lines.rawValue)-\(name)-\(label).png"))
        }
        let sheet = VStack(alignment: .leading, spacing: 6) {
          ForEach(frames.indices, id: \.self) { index in
            VStack(alignment: .leading, spacing: 2) {
              Text(frames[index].0).font(.system(size: 9)).foregroundStyle(.white)
              frames[index].1
            }
          }
        }
        .padding(8).background(Color.black)
        try writePNG(sheet, to: directory.appendingPathComponent("sheet-\(lines.rawValue)-\(label).png"))
      }
    }
  }
}
