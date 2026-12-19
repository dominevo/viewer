import AppIntents
import SwiftUI
import WidgetKit

// The calendar widget's renderer (planning#1364). Every decision (which events, in which cell, how many rows, "+N",
// the banner) is `CalendarSnapshot` / `CalendarLayout` in Core; this file only paints. Event titles are always drawn,
// small and cut with an ellipsis, in the colour of the calendar they came from.

extension Color {
  /// `#RRGGBB` (the calendar's own colour, data from the hub or the phone, not a palette entry).
  init(calendarHex hex: String) {
    var value: UInt64 = 0
    Scanner(string: String(hex.drop(while: { $0 == "#" }))).scanHexInt64(&value)
    self.init(
      .sRGB, red: Double((value >> 16) & 0xFF) / 255, green: Double((value >> 8) & 0xFF) / 255,
      blue: Double(value & 0xFF) / 255, opacity: 1)
  }
}

/// The home screen widget, every view of every size.
struct CalendarWidgetView: View {
  let snapshot: CalendarSnapshot
  let size: CalendarSize
  let env: CalendarEnvironmentValue

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      CalendarHeader(snapshot: snapshot, compact: size == .small)
      content
      if let note = CalendarText.banner(snapshot.banner, calendar: env.calendar, locale: env.locale), snapshot.banner != .notPaired {
        Text(note).font(.system(size: 8)).foregroundStyle(.secondary).lineLimit(1)
      }
    }
  }

  @ViewBuilder
  private var content: some View {
    if snapshot.banner == .notPaired && snapshot.events.isEmpty {
      CalendarMessage(text: CalendarText.notPaired())
    } else {
      switch snapshot.view {
      case .agenda: CalendarAgendaView(snapshot: snapshot, size: size, env: env)
      case .day: CalendarDayView(snapshot: snapshot, size: size, env: env)
      case .week: CalendarWeekView(snapshot: snapshot, size: size, env: env)
      case .month: CalendarMonthView(snapshot: snapshot, env: env)
      }
    }
  }
}

/// What the views read from the render: the calendar and the locale the snapshot was made with.
struct CalendarEnvironmentValue {
  let calendar: Calendar
  let locale: Locale
}

private typealias CalendarEnvironment = CalendarEnvironmentValue

private struct CalendarMessage: View {
  let text: String
  var body: some View {
    Text(text).font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center)
      .frame(maxWidth: .infinity, maxHeight: .infinity)
  }
}

// MARK: Header

private struct CalendarHeader: View {
  let snapshot: CalendarSnapshot
  let compact: Bool

  var body: some View {
    HStack(spacing: 6) {
      if compact {
        arrow("chevron.left", delta: -1)
        Spacer(minLength: 0)
        if snapshot.offCurrent { todayPill } else { titleText }
        Spacer(minLength: 0)
        arrow("chevron.right", delta: 1)
      } else {
        titleText
        Spacer(minLength: 0)
        arrow("chevron.left", delta: -1)
        todayPill
        arrow("chevron.right", delta: 1)
      }
    }
    .frame(height: 20)
  }

  private var titleText: some View {
    Text(snapshot.title).font(.system(size: compact ? 11 : 13, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.7)
  }

  private func arrow(_ name: String, delta: Int) -> some View {
    Button(intent: MoveCalendarIntent(configKey: snapshot.configKey, delta: delta, today: false)) {
      Image(systemName: name).font(.system(size: 11, weight: .bold)).frame(width: 22, height: 20)
    }
    .buttonStyle(.plain)
    .foregroundStyle(.secondary)
  }

  /// "Oggi": quiet on the current period, lit while the widget is anywhere else.
  private var todayPill: some View {
    Button(intent: MoveCalendarIntent(configKey: snapshot.configKey, delta: 0, today: true)) {
      Text(CalendarText.today()).font(.system(size: 10, weight: .semibold)).lineLimit(1)
        .padding(.horizontal, 7).padding(.vertical, 2)
        .foregroundStyle(snapshot.offCurrent ? Color.white : Color.secondary)
        .background(snapshot.offCurrent ? Color.accentColor : Color.secondary.opacity(0.15), in: Capsule())
    }
    .buttonStyle(.plain)
  }
}

// MARK: Rows

/// One event as a line: a bar in the calendar's colour, the time when asked, the title cut with an ellipsis.
private struct CalendarEventLine: View {
  let event: CalendarEventItem
  let time: String?
  var fontSize: CGFloat = 10

  var body: some View {
    HStack(spacing: 4) {
      Capsule().fill(Color(calendarHex: event.colorHex)).frame(width: 3, height: fontSize + 2)
      if let time { Text(time).font(.system(size: fontSize)).foregroundStyle(.secondary).lineLimit(1).fixedSize() }
      Text(event.title).font(.system(size: fontSize, weight: .medium)).lineLimit(1).truncationMode(.tail)
    }
  }
}

/// One event as a chip inside a day cell (week, month): the colour behind the title.
private struct CalendarEventChip: View {
  let event: CalendarEventItem
  let fontSize: CGFloat

  var body: some View {
    Text(event.title)
      .font(.system(size: fontSize, weight: .medium)).lineLimit(1).truncationMode(.tail)
      .padding(.horizontal, 2)
      .frame(maxWidth: .infinity, alignment: .leading)
      .background(Color(calendarHex: event.colorHex).opacity(0.28), in: RoundedRectangle(cornerRadius: 2))
      .overlay(alignment: .leading) { Rectangle().fill(Color(calendarHex: event.colorHex)).frame(width: 1.5) }
  }
}

private struct CalendarMoreLabel: View {
  let count: Int
  let fontSize: CGFloat
  var body: some View {
    Text(CalendarText.more(count)).font(.system(size: fontSize, weight: .semibold)).foregroundStyle(.secondary).lineLimit(1)
  }
}

// MARK: Agenda

private struct CalendarAgendaView: View {
  let snapshot: CalendarSnapshot
  let size: CalendarSize
  let env: CalendarEnvironment

  private var capacity: Int { size == .small ? 4 : (size == .medium ? 5 : 12) }

  private struct Row: Identifiable {
    let day: Date
    let event: CalendarEventItem
    let firstOfDay: Bool
    var id: String { "\(day.timeIntervalSince1970)-\(event.key)" }
  }

  private var rows: [Row] {
    zip(snapshot.period.days, snapshot.byDay).flatMap { day, events in
      events.enumerated().map { Row(day: day, event: $1, firstOfDay: $0 == 0) }
    }
  }

  var body: some View {
    let all = rows
    if all.isEmpty {
      CalendarMessage(text: CalendarText.empty())
    } else {
      let shown = Array(all.prefix(all.count <= capacity ? capacity : max(1, capacity - 1)))
      VStack(alignment: .leading, spacing: 3) {
        ForEach(shown) { row in
          HStack(spacing: 4) {
            if size != .small {
              Text(row.firstOfDay ? dayLabel(row.day) : "").font(.system(size: 9, weight: .semibold)).foregroundStyle(.secondary)
                .frame(width: 28, alignment: .leading).lineLimit(1)
            }
            CalendarEventLine(
              event: row.event, time: size == .small && !row.firstOfDay ? nil : CalendarText.when(row.event, calendar: env.calendar, locale: env.locale))
          }
        }
        if all.count > capacity { CalendarMoreLabel(count: all.count - shown.count, fontSize: 9) }
        Spacer(minLength: 0)
      }
    }
  }

  private func dayLabel(_ day: Date) -> String {
    CalendarText.weekdaySymbol(day, calendar: env.calendar, locale: env.locale, short: false)
  }
}

// MARK: Day

private struct CalendarDayView: View {
  let snapshot: CalendarSnapshot
  let size: CalendarSize
  let env: CalendarEnvironment

  var body: some View {
    let events = snapshot.byDay.first ?? []
    if events.isEmpty {
      CalendarMessage(text: CalendarText.empty())
    } else if size == .small {
      let cell = CalendarLayout.cell(events, capacity: 5)
      VStack(alignment: .leading, spacing: 3) {
        ForEach(cell.shown, id: \.key) { CalendarEventLine(event: $0, time: CalendarText.when($0, calendar: env.calendar, locale: env.locale)) }
        if cell.overflow > 0 { CalendarMoreLabel(count: cell.overflow, fontSize: 9) }
        Spacer(minLength: 0)
      }
    } else {
      CalendarTimeline(events: events, day: snapshot.period.gridStart, env: env)
    }
  }
}

/// A day on a time axis: all-day events on top, timed ones in columns where they overlap.
private struct CalendarTimeline: View {
  let events: [CalendarEventItem]
  let day: Date
  let env: CalendarEnvironment

  var body: some View {
    let allDay = events.filter(\.allDay)
    let lanes = CalendarLayout.lanes(events)
    let first = max(0, min(lanes.map { hour($0.event.start) }.min() ?? 8, 8))
    let last = min(24, max(lanes.map { hour($0.event.end) + 1 }.max() ?? 18, first + 4))
    VStack(alignment: .leading, spacing: 2) {
      ForEach(allDay.prefix(2), id: \.key) { CalendarEventLine(event: $0, time: nil) }
      GeometryReader { proxy in
        let span = Double(last - first)
        ZStack(alignment: .topLeading) {
          ForEach(first...last, id: \.self) { h in
            Text(String(format: "%02d", h)).font(.system(size: 7)).foregroundStyle(.tertiary)
              .position(x: 7, y: CGFloat(Double(h - first) / span) * proxy.size.height)
          }
          ForEach(lanes, id: \.event.key) { lane in
            let top = minutes(lane.event.start) / 60 - Double(first)
            let bottom = max(minutes(lane.event.end) / 60 - Double(first), top + 0.5)
            let width = (proxy.size.width - 18) / CGFloat(lane.columns)
            CalendarEventChip(event: lane.event, fontSize: 9)
              .frame(width: width - 1, height: max(11, CGFloat((bottom - top) / span) * proxy.size.height), alignment: .topLeading)
              .offset(x: 18 + width * CGFloat(lane.column), y: CGFloat(top / span) * proxy.size.height)
          }
        }
      }
    }
  }

  private func hour(_ date: Date) -> Int { env.calendar.component(.hour, from: date) }

  private func minutes(_ date: Date) -> Double {
    let start = env.calendar.startOfDay(for: day)
    return min(24 * 60, max(0, date.timeIntervalSince(start) / 60))
  }
}

// MARK: Week

private struct CalendarWeekView: View {
  let snapshot: CalendarSnapshot
  let size: CalendarSize
  let env: CalendarEnvironment

  var body: some View {
    GeometryReader { proxy in
      let rowHeight: CGFloat = size == .large ? 12 : 11
      let capacity = max(1, Int((proxy.size.height - 30) / (rowHeight + 1)))
      HStack(alignment: .top, spacing: 2) {
        ForEach(Array(snapshot.period.days.enumerated()), id: \.offset) { index, day in
          VStack(spacing: 2) {
            CalendarDayHead(day: day, env: env, symbolFirst: true)
            let cell = CalendarLayout.cell(snapshot.byDay[index], capacity: capacity)
            ForEach(cell.shown, id: \.key) { CalendarEventChip(event: $0, fontSize: 7.5).frame(height: rowHeight) }
            if cell.overflow > 0 { CalendarMoreLabel(count: cell.overflow, fontSize: 8) }
            Spacer(minLength: 0)
          }
          .frame(maxWidth: .infinity)
        }
      }
    }
  }
}

/// The weekday letter and the date of a column; today is a filled circle.
private struct CalendarDayHead: View {
  let day: Date
  let env: CalendarEnvironment
  let symbolFirst: Bool

  var body: some View {
    let isToday = env.calendar.isDateInToday(day)
    VStack(spacing: 1) {
      if symbolFirst {
        Text(CalendarText.weekdaySymbol(day, calendar: env.calendar, locale: env.locale, short: true))
          .font(.system(size: 8, weight: .semibold)).foregroundStyle(.secondary)
      }
      Text("\(env.calendar.component(.day, from: day))")
        .font(.system(size: 10, weight: isToday ? .bold : .medium))
        .foregroundStyle(isToday ? Color.white : Color.primary)
        .frame(width: 16, height: 16)
        .background(isToday ? Color.accentColor : Color.clear, in: Circle())
    }
  }
}

// MARK: Month

private struct CalendarMonthView: View {
  let snapshot: CalendarSnapshot
  let env: CalendarEnvironment

  var body: some View {
    let weeks = stride(from: 0, to: snapshot.period.days.count, by: 7).map { Array($0..<min($0 + 7, snapshot.period.days.count)) }
    VStack(spacing: 1) {
      HStack(spacing: 1) {
        ForEach(Array(snapshot.period.days.prefix(7).enumerated()), id: \.offset) { _, day in
          Text(CalendarText.weekdaySymbol(day, calendar: env.calendar, locale: env.locale, short: true))
            .font(.system(size: 8, weight: .semibold)).foregroundStyle(.secondary).frame(maxWidth: .infinity)
        }
      }
      GeometryReader { proxy in
        let rowHeight = proxy.size.height / CGFloat(weeks.count)
        let capacity = max(1, Int((rowHeight - 12) / 9))
        VStack(spacing: 1) {
          ForEach(Array(weeks.enumerated()), id: \.offset) { _, indexes in
            HStack(alignment: .top, spacing: 1) {
              ForEach(indexes, id: \.self) { index in
                monthCell(index, capacity: capacity)
              }
            }
          }
        }
      }
    }
  }

  private func monthCell(_ index: Int, capacity: Int) -> some View {
    let day = snapshot.period.days[index]
    let inMonth = day >= snapshot.period.focusStart && day < snapshot.period.focusEnd
    let cell = CalendarLayout.cell(snapshot.byDay[index], capacity: capacity)
    return VStack(spacing: 1) {
      CalendarDayHead(day: day, env: env, symbolFirst: false)
      ForEach(cell.shown, id: \.key) { CalendarEventChip(event: $0, fontSize: 7).frame(height: 8) }
      if cell.overflow > 0 { CalendarMoreLabel(count: cell.overflow, fontSize: 7) }
      Spacer(minLength: 0)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    .opacity(inMonth ? 1 : 0.4)
  }
}

// MARK: Lock screen

/// Next event, then the one after. No arrows: a lock screen widget cannot be moved.
struct CalendarRectangularView: View {
  let snapshot: CalendarSnapshot
  let env: CalendarEnvironmentValue

  var body: some View {
    VStack(alignment: .leading, spacing: 1) {
      if let message {
        Text(message).font(.system(size: 12)).lineLimit(2)
      } else if let first = snapshot.upcoming.first {
        Text("\(CalendarText.when(first, calendar: env.calendar, locale: env.locale)) \(first.title)")
          .font(.system(size: 13, weight: .semibold)).lineLimit(1).truncationMode(.tail)
        if snapshot.upcoming.count > 1 {
          let next = snapshot.upcoming[1]
          Text("\(CalendarText.then()): \(next.title), \(CalendarText.weekdaySymbol(next.start, calendar: env.calendar, locale: env.locale, short: false))")
            .font(.system(size: 11)).foregroundStyle(.secondary).lineLimit(1).truncationMode(.tail)
        }
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  private var message: String? {
    if snapshot.banner == .notPaired && snapshot.upcoming.isEmpty { return CalendarText.notPaired() }
    return snapshot.upcoming.isEmpty ? CalendarText.empty() : nil
  }
}

/// The weekday and the date.
struct CalendarCircularView: View {
  let now: Date
  let env: CalendarEnvironmentValue

  var body: some View {
    VStack(spacing: 0) {
      Text(CalendarText.weekdaySymbol(now, calendar: env.calendar, locale: env.locale, short: false).uppercased())
        .font(.system(size: 10, weight: .semibold))
      Text("\(env.calendar.component(.day, from: now))").font(.system(size: 22, weight: .bold))
    }
  }
}
