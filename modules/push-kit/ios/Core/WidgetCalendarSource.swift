import Foundation

// The calendar as a SOURCE of the widget engine (planning#1399). All the calendar's domain logic (periods, week numbers,
// the day grid, "+N" ordering, banners, what is "today") stays here and in `CalendarSnapshot`; the tree only lays out
// the fields this builds. A preset (`agenda`, `week`, `month`, `day`, lock screen) is therefore a layout, not a template.
//
// Fields, for a calendar source keyed `cal`:
//   record  `cal.title`, `cal.offCurrent` (flag), `cal.banner` (text, empty when none), `cal.todayLabel`, `cal.emptyText`
//   items   `cal.rows`      one per event of the period: title, when, day, color, allDay
//           `cal.weekdays`  the weekday header: label
//           `cal.days`      one per day of the period: label, weekday, weekNumber, today, inPeriod, events (items), count
//           `cal.weeks`     the days grouped by seven: days (items), weekNumber; the month grid
//           `cal.upcoming`  the next events from now: title, when, color (the lock screen)
public enum WidgetCalendarSource {
  public static func data(
    key: String, snapshot: CalendarSnapshot, options: WidgetCalendarOptions, now: Date, calendar: Calendar,
    locale: Locale, languages: [String] = Locale.preferredLanguages
  ) -> (records: [String: WidgetItem], collections: [String: [WidgetItem]]) {
    func event(_ item: CalendarEventItem) -> WidgetItem {
      [
        "title": .text(item.title), "when": .text(CalendarText.when(item, calendar: calendar, locale: locale)),
        "color": .color(item.colorHex), "allDay": .flag(item.allDay),
        "day": .text(CalendarText.weekdaySymbol(item.start, calendar: calendar, locale: locale, short: false)),
      ]
    }
    let period = snapshot.period
    let days: [WidgetItem] = zip(period.days, snapshot.byDay).enumerated().map { index, pair in
      let (day, events) = pair
      let number = calendar.component(.day, from: day)
      let startsRow = options.weekNumbers && index % 7 == 0
      return [
        "label": .text(String(number)),
        "weekday": .text(CalendarText.weekdaySymbol(day, calendar: calendar, locale: locale, short: true)),
        "weekNumber": .text(startsRow ? String(calendar.component(.weekOfYear, from: day)) : ""),
        "today": .flag(calendar.isDate(day, inSameDayAs: now)),
        "inPeriod": .flag(day >= period.focusStart && day < period.focusEnd),
        "events": .items(events.map(event)), "count": .number(Double(events.count)),
      ]
    }
    let weeks: [WidgetItem] = stride(from: 0, to: days.count, by: 7).map { start in
      ["days": .items(Array(days[start..<min(start + 7, days.count)])), "weekNumber": days[start]["weekNumber"] ?? .text("")]
    }
    let banner = CalendarText.banner(snapshot.banner, calendar: calendar, locale: locale, preferredLanguages: languages)
    let head: WidgetItem = [
      "title": .text(snapshot.title), "offCurrent": .flag(snapshot.offCurrent), "banner": .text(banner ?? ""),
      "todayLabel": .text(CalendarText.today(preferredLanguages: languages)),
      "emptyText": .text(CalendarText.empty(preferredLanguages: languages)),
    ]
    return (
      [key: head],
      [
        "\(key).rows": snapshot.events.map(event),
        "\(key).weekdays": days.prefix(7).compactMap { $0["weekday"] }.map { ["label": $0] },
        "\(key).days": days, "\(key).weeks": weeks, "\(key).upcoming": snapshot.upcoming.map(event),
      ]
    )
  }
}

extension WidgetData {
  /// The data of a design whose source is a calendar, merged into what the value sources answered.
  public func with(
    calendar key: String, snapshot: CalendarSnapshot, options: WidgetCalendarOptions, now: Date, calendar: Calendar,
    locale: Locale, languages: [String] = Locale.preferredLanguages
  ) -> WidgetData {
    var next = self
    let built = WidgetCalendarSource.data(
      key: key, snapshot: snapshot, options: options, now: now, calendar: calendar, locale: locale, languages: languages)
    next.records.merge(built.records) { _, new in new }
    next.collections.merge(built.collections) { _, new in new }
    next.mono = options.palette == .mono
    return next
  }
}
