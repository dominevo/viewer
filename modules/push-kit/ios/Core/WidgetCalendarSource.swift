import Foundation

// The calendar as a SOURCE of the widget engine (planning#1399). All the calendar's domain logic (periods, week numbers,
// the day grid, "+N" ordering, banners, what is "today") stays here and in `CalendarSnapshot`; the tree only lays out
// the fields this builds. A preset (`agenda`, `week`, `month`, `day`, lock screen) is therefore a layout, not a template.
//
// Fields, for a calendar source keyed `cal`:
//   record  `cal.title`, `cal.offCurrent` (flag), `cal.banner` (text, empty when none), `cal.hasBanner`, `cal.todayLabel`, `cal.emptyText`,
//           `cal.dayNumber`, `cal.weekdayName` (today, for the lock screen's circular face)
//   items   `cal.rows`      one per event of the period: title, when, day, color, allDay
//           `cal.weekdays`  the weekday header: label
//           `cal.days`      one per day of the period: label, weekday, weekNumber, today, todayInk, inPeriod, events (items), count,
//                           spoken; sky (the icon of the day's forecast) and hasSky, on the days of the month shown that have one
//           `cal.weeks`     the days grouped by seven: days (items), weekNumber, bars (a `spans` node reads them: title, color,
//                           from, to, opens, closes); the month grid
//           `cal.upcoming`  the next events from now: title, when, whenNext (the start relative to now: carries the day), color (the lock screen)
//           `cal.first`, `cal.second`  the first and the second of those, one item each, so a tree can style them apart;
//                           every event item also carries range ("10:00–11:00"), detail ("10:00–11:00 · Tomorrow 10:00") and compact ("15:30 Dentist")
//   record  `cal.moreToday` (flag: events of today are left out of the two shown), `cal.moreTodayText` ("+3 more today")
//           `cal.agenda`     up to four timed events from now (a `schedule` node reads them): time ("16:15", or "now" while it
//                           runs), title (the weekday first on another day), now, later; then, when the hub's could not be
//                           read, a row that says it: title, note
//           `cal.todayAllDay`  the all-day events of today: title, lead ("today", what stands where a time would)
//   record  `cal.scheduleEmpty`  what stands where there is none: why nothing could be read, else "nothing scheduled"
//   day view only (a `timeline` node reads them; the axis is minutes of the day):
//           `cal.timeline`  the timed events: title, start, end, color
//           `cal.allDay`    the all-day events: title, color, when
//           `cal.ticks`     the gridlines: at, label
//   record  `cal.axisFrom`, `cal.axisTo` (numbers), `cal.axisNow` (number, only while the day shown is today)
public enum WidgetCalendarSource {
  /// Where a tap on an event lands: the hub event itself, else the day it is drawn on (a phone event's id means nothing to
  /// the hub's calendar). `day` is the cell the event sits in, or the day it starts on when it has no cell.
  static func link(_ item: CalendarEventItem, day: Date? = nil, calendar: Calendar) -> WidgetField {
    .text(WidgetDeepLink.eventTarget(item) ?? WidgetDeepLink.dayTarget(day ?? item.start, calendar: calendar))
  }

  /// The day view's axis: the hours the events span (at least four, from 8 to 18 when the day is empty), in minutes.
  static func daySource(snapshot: CalendarSnapshot, now: Date, calendar: Calendar) -> (
    timeline: [WidgetItem], allDay: [WidgetItem], ticks: [WidgetItem], axis: WidgetItem
  ) {
    guard snapshot.view == .day, let day = snapshot.period.days.first else { return ([], [], [], [:]) }
    let events = snapshot.byDay.first ?? []
    let origin = calendar.startOfDay(for: day)
    func minutes(_ date: Date) -> Double { min(max(date.timeIntervalSince(origin) / 60, 0), 1440) }
    let timed = events.filter { !$0.allDay }
    let first = max(0, min(timed.map { Int(minutes($0.start) / 60) }.min() ?? 8, 8))
    let last = min(24, max(timed.map { Int(minutes($0.end) / 60) + 1 }.max() ?? 18, first + 4))
    let step = last - first > 10 ? 3 : (last - first > 6 ? 2 : 1)
    var axis: WidgetItem = ["axisFrom": .number(Double(first * 60)), "axisTo": .number(Double(last * 60))]
    if calendar.isDate(day, inSameDayAs: now), minutes(now) >= Double(first * 60), minutes(now) <= Double(last * 60) {
      axis["axisNow"] = .number(minutes(now))
    }
    return (
      timed.map { ["title": .text($0.title), "start": .number(minutes($0.start)), "end": .number(minutes($0.end)), "color": .color($0.colorHex)] },
      events.filter(\.allDay).map {
        ["title": .text($0.title), "color": .color($0.colorHex), "allDay": .flag(true), "link": link($0, day: day, calendar: calendar)]
      },
      stride(from: first, to: last + 1, by: step).map { ["at": .number(Double($0 * 60)), "label": .text(String($0))] },
      axis
    )
  }

  /// The ISO 8601 week of the row starting at `index`: the week a row belongs to is the one its Thursday is in, whichever
  /// weekday the row starts on (a Sunday-first row is not the week its Sunday is the last day of).
  static func isoWeek(of days: [Date], from index: Int, calendar iso: Calendar) -> String {
    let row = days[index..<min(index + 7, days.count)]
    let anchor = row.first { iso.component(.weekday, from: $0) == 5 } ?? row[row.startIndex]
    return String(iso.component(.weekOfYear, from: anchor))
  }

  /// How many events are still to come today: running now, or starting before tomorrow. The lock screen draws two of them.
  static func remainingToday(_ events: [CalendarEventItem], now: Date, calendar: Calendar) -> Int {
    let tomorrow = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: now)) ?? now
    return CalendarLayout.upcoming(events, now: now, limit: .max, calendar: calendar).filter { $0.start < tomorrow }.count
  }

  /// The appointments a `schedule` writes: the timed events from now, day by day.
  static func agenda(_ events: [CalendarEventItem], now: Date, calendar: Calendar, locale: Locale, languages: [String]) -> [WidgetItem] {
    let tomorrow = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: now)) ?? now
    let timed = events.filter { !$0.allDay }
    return CalendarLayout.upcoming(timed, now: now, limit: DrawSchedule.maxRows, calendar: calendar).map { event in
      let running = event.start <= now
      let later = event.start >= tomorrow
      return [
        "time": .text(running ? CalendarText.now(preferredLanguages: languages) : CalendarText.time(event.start, calendar: calendar, locale: locale)),
        "title": .text(later ? "\(CalendarText.weekdayWord(event.start, calendar: calendar, locale: locale)) \u{00B7} \(event.title)" : event.title),
        "now": .flag(running), "later": .flag(later),
      ]
    }
  }

  static func todayAllDay(_ events: [CalendarEventItem], now: Date, calendar: Calendar, locale: Locale, languages: [String]) -> [WidgetItem] {
    let today = calendar.startOfDay(for: now)
    let tomorrow = calendar.date(byAdding: .day, value: 1, to: today) ?? now
    // Written like a time of day ("now", "16:15"): without the capital the word has as a title.
    let lead = CalendarText.today(preferredLanguages: languages).lowercased(with: locale)
    return events.filter { $0.allDay && CalendarLayout.touches($0, dayStart: today, nextDay: tomorrow) }.map {
      ["title": .text($0.title), "lead": .text(lead)]
    }
  }

  public static func data(
    key: String, snapshot: CalendarSnapshot, options: WidgetCalendarOptions, weather: WeatherForecast? = nil, now: Date, calendar: Calendar,
    locale: Locale, languages: [String] = Locale.preferredLanguages
  ) -> (records: [String: WidgetItem], collections: [String: [WidgetItem]]) {
    func event(_ item: CalendarEventItem, day: Date? = nil) -> WidgetItem {
      [
        "link": link(item, day: day, calendar: calendar),
        "title": .text(item.title), "when": .text(CalendarText.when(item, calendar: calendar, locale: locale)),
        "color": .color(item.colorHex), "allDay": .flag(item.allDay),
        "whenNext": .text(CalendarText.upcoming(item, now: now, calendar: calendar, locale: locale, preferredLanguages: languages)),
        "range": .text(CalendarText.range(item, calendar: calendar, locale: locale, preferredLanguages: languages)),
        "detail": .text(CalendarText.detail(item, now: now, calendar: calendar, locale: locale, preferredLanguages: languages)),
        "compact": .text(CalendarText.compact(item, now: now, calendar: calendar, locale: locale, preferredLanguages: languages)),
        "day": .text(CalendarText.weekdaySymbol(item.start, calendar: calendar, locale: locale, short: false)),
      ]
    }
    let period = snapshot.period
    var iso = Calendar(identifier: .iso8601)
    iso.timeZone = calendar.timeZone
    // Only the month draws the sky.
    let weather = snapshot.view == .month ? weather : nil
    let sky = sky(weather, now: now)
    let days: [WidgetItem] = zip(period.days, snapshot.byDay).enumerated().map { index, pair in
      let (day, events) = pair
      let number = calendar.component(.day, from: day)
      let startsRow = options.weekNumbers && index % 7 == 0
      let inPeriod = day >= period.focusStart && day < period.focusEnd
      let forecast = inPeriod ? sky[WeatherForecast.key(day, calendar: calendar)] : nil
      let icon = forecast?.condition.icon()
      return [
        "label": .text(String(number)),
        "weekday": .text(CalendarText.weekdaySymbol(day, calendar: calendar, locale: locale, short: true)),
        "weekNumber": .text(startsRow ? isoWeek(of: period.days, from: index, calendar: iso) : ""),
        "today": .flag(calendar.isDate(day, inSameDayAs: now)),
        "todayInk": .ink(calendar.isDate(day, inSameDayAs: now) ? .onAccent : .foreground),
        "inPeriod": .flag(inPeriod),
        "sky": .text(icon ?? ""), "hasSky": .flag(icon != nil),
        "spoken": .text(spoken(day, sky: forecast, events: events, calendar: calendar, locale: locale, languages: languages)),
        "link": .text(WidgetDeepLink.dayTarget(day, calendar: calendar)),
        "events": .items(events.map { event($0, day: day) }), "count": .number(Double(events.count)),
      ]
    }
    let weeks: [WidgetItem] = stride(from: 0, to: days.count, by: 7).map { start in
      [
        "days": .items(Array(days[start..<min(start + 7, days.count)])), "weekNumber": days[start]["weekNumber"] ?? .text(""),
        "bars": .items(snapshot.view == .month ? bars(snapshot, from: start, calendar: calendar) : []),
      ]
    }
    let day = daySource(snapshot: snapshot, now: now, calendar: calendar)
    // The grids have no line for an empty list: a period nobody could read says so at the foot.
    let unread = snapshot.hubUnread ? CalendarText.unread(preferredLanguages: languages) : nil
    let banner =
      CalendarText.banner(snapshot.banner, calendar: calendar, locale: locale, preferredLanguages: languages)
      ?? (snapshot.view == .month || snapshot.view == .week ? unread : nil)
    // The forecast's own age, where the events have nothing to say about theirs.
    let aged = weather.flatMap { old in
      old.isOld(at: now) && days.contains { $0["hasSky"] == .flag(true) }
        ? WeatherText.updatedAt(old.fetchedAt, now: now, calendar: calendar, locale: locale, preferredLanguages: languages) : nil
    }
    // A list nobody could read is not an empty one.
    let nothing = unread ?? CalendarText.empty(preferredLanguages: languages)
    var head: WidgetItem = [
      "title": .text(snapshot.title), "offCurrent": .flag(snapshot.offCurrent), "banner": .text(banner ?? aged ?? ""),
      "hasBanner": .flag(banner != nil || aged != nil),
      "todayLabel": .text(CalendarText.today(preferredLanguages: languages)),
      "todayPillInk": .ink(snapshot.offCurrent ? options.accent.ink : .muted),
      "emptyText": .text(nothing), "scheduleEmpty": .text(banner ?? nothing),
      "dayNumber": .text(String(calendar.component(.day, from: now))),
      "weekdayName": .text(CalendarText.weekdaySymbol(now, calendar: calendar, locale: locale, short: false)),
    ]
    head.merge(day.axis) { _, new in new }
    let left = remainingToday(snapshot.events, now: now, calendar: calendar) - 2
    head["moreToday"] = .flag(left > 0)
    head["moreTodayText"] = .text(left > 0 ? CalendarText.moreToday(left, preferredLanguages: languages) : "")
    let glance = WidgetCalendarGlanceSource.fields(
      glance: CalendarGlance.make(events: snapshot.events, now: now, calendar: calendar), calendar: calendar, locale: locale,
      languages: languages)
    head.merge(glance.record) { _, new in new }
    var collections: [String: [WidgetItem]] = [
      "\(key).timeline": day.timeline, "\(key).allDay": day.allDay, "\(key).ticks": day.ticks,
      "\(key).rows": snapshot.events.map { event($0) },
      "\(key).weekdays": days.prefix(7).compactMap { $0["weekday"] }.map { ["label": $0] },
      "\(key).days": days, "\(key).weeks": weeks, "\(key).upcoming": snapshot.upcoming.map { event($0) },
      "\(key).first": snapshot.upcoming.prefix(1).map { event($0) }, "\(key).second": snapshot.upcoming.dropFirst().prefix(1).map { event($0) },
    ]
    collections["\(key).agenda"] =
      agenda(snapshot.events, now: now, calendar: calendar, locale: locale, languages: languages)
      + (unread.map { [["title": .text($0), "note": .flag(true)]] } ?? [])
    collections["\(key).todayAllDay"] = todayAllDay(snapshot.events, now: now, calendar: calendar, locale: locale, languages: languages)
    for (name, items) in glance.collections { collections["\(key).\(name)"] = items }
    return ([key: head], collections)
  }
}

extension WidgetData {
  /// The data of a design whose source is a calendar, merged into what the value sources answered.
  public func with(
    calendar key: String, snapshot: CalendarSnapshot, options: WidgetCalendarOptions, weather: WeatherForecast? = nil, now: Date, calendar: Calendar,
    locale: Locale, languages: [String] = Locale.preferredLanguages
  ) -> WidgetData {
    var next = self
    let built = WidgetCalendarSource.data(
      key: key, snapshot: snapshot, options: options, weather: weather, now: now, calendar: calendar, locale: locale, languages: languages)
    next.records.merge(built.records) { _, new in new }
    next.collections.merge(built.collections) { _, new in new }
    next.mono = options.palette == .mono
    next.accent = options.accent == .primary ? nil : options.accent.role
    next.backdrop = options.background?.role
    return next
  }
}
