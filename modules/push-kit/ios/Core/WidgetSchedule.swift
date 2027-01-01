import Foundation

// The `schedule` leaf (planning#1729): the next appointments with their times in one column, and the titles that have no
// time (today's all-day events) in a second, narrow column beside them. Everything that depends on how many rows there
// are is decided here; a host only places the texts.
//
// The lock screen's own calendar writes it another way (`ScheduleLines`): one line per title over the full width, at one of
// two sizes the person picks, and today's all-day events in the last row with a count. A schedule that names no lines
// (a design on the home screen or the Watch) keeps the two columns.

/// The two writings of the lock screen's calendar. The raw values are stored (`LockCalendarSelection`) and named in a tree.
public enum ScheduleLines: String, Codable, Equatable, Sendable, CaseIterable {
  case compact, large

  /// How many rows the height is shared by, whatever number of them is written.
  public var rows: Int { self == .compact ? 4 : 3 }
  /// The size of every text of a row: the time, the title and the count.
  public var points: Double { self == .compact ? 13 : 16 }
}

/// One appointment of a schedule. `time` is nil for a title that has none (an all-day event in the one column).
public struct DrawScheduleRow: Equatable, Sendable {
  public let time: String?
  public let title: String
  /// The appointment is running: its row is the emphasised one.
  public let now: Bool
  /// The appointment is on another day: its row is dimmed.
  public let later: Bool
  /// How many more events the row stands for: today's all-day events after the one it names ("+1").
  public let more: Int

  public init(time: String?, title: String, now: Bool = false, later: Bool = false, more: Int = 0) {
    self.time = time
    self.title = title
    self.now = now
    self.later = later
    self.more = more
  }
}

public struct DrawSchedule: Equatable, Sendable {
  public static let maxRows = 4
  static let leastSlots = 2
  /// The most letters of a title, its ellipsis included.
  public static let maxTitle = 30
  public static let titleLines = 2
  /// The most of the width the second column takes, its rule and padding included.
  public static let sideShare = 0.35
  /// How much of a row is left on another day, and of a time beside its title.
  public static let laterOpacity = 0.75
  public static let timeOpacity = 0.8

  public let rows: [DrawScheduleRow]
  public let side: [String]
  /// How many rows the height is shared by: those of the longer column, at least two (one event is as large as two).
  public let slots: Int
  public let timePoints: Double
  public let titlePoints: Double
  /// The one width of the time column, so every title starts at the same place.
  public let timeWidth: Double
  /// The lock screen's writing; nil draws the two columns.
  public let lines: ScheduleLines?

  /// `note`: what the list cannot tell of itself, whole on a last row of its own; left out where an event would give way to it.
  public static func make(timed: [DrawScheduleRow], allDay: [String], note: String? = nil) -> DrawSchedule {
    let events = events(timed: timed, allDay: allDay)
    guard let note, events.rows.count < maxRows else { return events }
    return DrawSchedule(rows: events.rows + [DrawScheduleRow(time: nil, title: note)], side: events.side)
  }

  /// The lock screen's writing: appointments first, then today's all-day events in ONE row that starts with `today`, names
  /// the first and counts the others. Without an all-day event that row is one more appointment. `note` as above.
  public static func make(timed: [DrawScheduleRow], allDay: [String], note: String? = nil, lines: ScheduleLines, today: String) -> DrawSchedule {
    let day = allDay.first.map { DrawScheduleRow(time: today, title: cut($0), more: allDay.count - 1) }
    let appointments = timed.prefix(lines.rows - (day == nil ? 0 : 1)).map {
      DrawScheduleRow(time: $0.time, title: cut($0.title), now: $0.now, later: $0.later)
    }
    let events = appointments + (day.map { [$0] } ?? [])
    let said = note.flatMap { events.count < lines.rows ? DrawScheduleRow(time: nil, title: $0) : nil }
    return DrawSchedule(rows: events + (said.map { [$0] } ?? []), lines: lines)
  }

  private init(rows: [DrawScheduleRow], lines: ScheduleLines) {
    self.rows = rows
    self.lines = lines
    side = []
    slots = lines.rows
    timePoints = lines.points
    titlePoints = lines.points
    timeWidth = min(Self.widestTime, lines.points * max(Self.clockEms, rows.compactMap(\.time).map(Self.ems).max() ?? 0))
  }

  /// The most the time column of the lock screen's writing takes, in points: a twelve hour time at the compact size. At the
  /// large size such a time is written smaller, so that the titles keep most of the width.
  static let widestTime = 59.0
  /// The size of a note under the lock screen's lines: a sentence, written smaller than a title so that it is said whole.
  public static let notePoints = 11.0
  public static let noteScale = 0.8

  private static func events(timed: [DrawScheduleRow], allDay: [String]) -> DrawSchedule {
    let titles = allDay.map(cut)
    let appointments = timed.map { DrawScheduleRow(time: $0.time, title: cut($0.title), now: $0.now, later: $0.later) }
    // A day of all-day events only: they take the whole width, and the next appointment closes the list.
    if !titles.isEmpty, appointments.allSatisfy(\.later) {
      let next = appointments.prefix(1)
      let rows = titles.prefix(maxRows - next.count).map { DrawScheduleRow(time: nil, title: $0) } + next
      return DrawSchedule(rows: rows, side: [])
    }
    return DrawSchedule(rows: Array(appointments.prefix(maxRows)), side: Array(titles.prefix(maxRows)))
  }

  private init(rows: [DrawScheduleRow], side: [String]) {
    self.rows = rows
    self.side = side
    lines = nil
    slots = max(Self.leastSlots, rows.count, side.count)
    let points = Self.points(slots: slots, twoColumns: !side.isEmpty)
    timePoints = points.time
    titlePoints = points.title
    timeWidth = points.time * max(Self.clockEms, rows.compactMap(\.time).map(Self.ems).max() ?? 0)
  }

  /// The text sizes by the number of rows; two rows give up some size when they share the width with a second column.
  static func points(slots: Int, twoColumns: Bool) -> (time: Double, title: Double) {
    switch slots {
    case ...2: return twoColumns ? (13.5, 10) : (15, 12)
    case 3: return (12.5, 9.5)
    default: return (11, 8)
    }
  }

  /// The title's size in a row `height` tall: its own, or the one whose two lines fit where the smallest phone's row is lower.
  public func titlePoints(rowHeight height: Double) -> Double {
    min(titlePoints, height / (Double(Self.titleLines) * Self.lineHeight))
  }

  /// The height of a line of the system font in sizes of its text.
  public static let lineHeight = 1.194

  /// The title in its thirty letters, cut with an ellipsis and never without one.
  public static func cut(_ title: String) -> String {
    guard title.count > maxTitle else { return title }
    var kept = title.prefix(maxTitle - 1)
    while kept.last?.isWhitespace == true { kept = kept.dropLast() }
    return kept + "\u{2026}"
  }

  /// The width of "00:00" in sizes of its text.
  static let clockEms = 2.72

  /// The width of a time in sizes of its text: a twelve hour clock carries its AM or PM.
  static func ems(_ time: String) -> Double {
    time.reduce(0) { $0 + ($1.isNumber ? 0.62 : $1.isWhitespace || $1.isPunctuation ? 0.24 : $1.isUppercase ? 0.78 : 0.6) }
  }
}

extension WidgetInterpreter {
  /// The items of a schedule: `time`, `title`, `now` and `later` of each appointment, and the `title` of each side one. An item
  /// with `note` is not an appointment: its title is said after them, and alone it leaves the list empty.
  func schedule(_ of: String, side: String?, empty: WidgetNode?, lines: ScheduleLines? = nil, item: WidgetItem?) -> WidgetDraw {
    func word(_ row: WidgetItem, _ name: String) -> String {
      if case .text(let text)? = row[name] { return text }
      return ""
    }
    func flag(_ row: WidgetItem, _ name: String) -> Bool { row[name] == .flag(true) }
    let rows = items(of, item: item)
    let note = rows.first { flag($0, "note") }.map { word($0, "title") }
    let timed = rows.filter { !flag($0, "note") }.map {
      DrawScheduleRow(time: word($0, "time"), title: word($0, "title"), now: flag($0, "now"), later: flag($0, "later"))
    }
    let sided = side.map { items($0, item: item) } ?? []
    let titles = sided.map { word($0, "title") }
    if timed.isEmpty, titles.isEmpty, let empty { return resolve(empty, item: item) }
    if let lines {
      return .schedule(DrawSchedule.make(timed: timed, allDay: titles, note: note, lines: lines, today: sided.first.map { word($0, "lead") } ?? ""))
    }
    return .schedule(DrawSchedule.make(timed: timed, allDay: titles, note: note))
  }

  /// The items a path names: a field of the bound item, or a collection of the sources.
  func items(_ path: String, item: WidgetItem?) -> [WidgetItem] {
    if case .items(let found)? = field(path, item: item) { return found }
    return data.collections[path] ?? []
  }
}
