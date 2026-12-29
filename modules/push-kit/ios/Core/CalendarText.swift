import Foundation

/// What the widget says besides the events, and when. The words come from the `native.calendar.*` catalog.
public enum CalendarBanner: Equatable, Sendable {
  case none
  /// No hub credential and no phone calendar: there is nothing to draw until the app pairs.
  case notPaired
  /// The configuration selects no calendar at all, so no event is drawn: the line says where to choose them.
  case chooseCalendars
  /// The hub did not answer: the events are the ones of the last answer, at this time.
  case updatedAt(Date)

  public static func resolve(
    paired: Bool, phoneRead: Bool, hub: CalendarHubFreshness, nothingSelected: Bool = false
  ) -> CalendarBanner {
    if nothingSelected { return .chooseCalendars }
    if !paired && !phoneRead { return .notPaired }
    if case .stale(let at) = hub { return .updatedAt(at) }
    return .none
  }
}

public enum CalendarText {
  public static func empty(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("calendar.empty", [:], preferredLanguages: preferredLanguages)
  }

  /// The hub never answered for this period: nothing is claimed about the events.
  public static func unread(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("calendar.unread", [:], preferredLanguages: preferredLanguages)
  }

  /// The same in a narrow box, beside the iPhone's own events.
  public static func unreadShort(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("calendar.unreadShort", [:], preferredLanguages: preferredLanguages)
  }

  public static func notPaired(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("calendar.notPaired", [:], preferredLanguages: preferredLanguages)
  }

  public static func chooseCalendars(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("calendar.chooseCalendars", [:], preferredLanguages: preferredLanguages)
  }

  public static func today(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("calendar.today", [:], preferredLanguages: preferredLanguages)
  }

  public static func allDay(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("calendar.allDay", [:], preferredLanguages: preferredLanguages)
  }

  public static func then(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("calendar.then", [:], preferredLanguages: preferredLanguages)
  }

  /// The complication's header over the next event.
  public static func next(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("calendar.next", [:], preferredLanguages: preferredLanguages)
  }

  /// What the start time reads while the event runs.
  public static func now(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("calendar.now", [:], preferredLanguages: preferredLanguages)
  }

  /// "Free until 15:30": nothing is running and the next event starts then.
  public static func freeUntil(_ time: String, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("calendar.freeUntil", ["time": time], preferredLanguages: preferredLanguages)
  }

  /// "Busy until 16:15": an event, or events back to back, run until then.
  public static func busyUntil(_ time: String, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("calendar.busyUntil", ["time": time], preferredLanguages: preferredLanguages)
  }

  /// Nothing running and nothing timed to come.
  public static func free(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("calendar.free", [:], preferredLanguages: preferredLanguages)
  }

  /// The unit under the minutes a countdown shows.
  public static func minutes(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("calendar.minutes", [:], preferredLanguages: preferredLanguages)
  }

  /// "+3": the events a cell leaves out.
  public static func more(_ count: Int, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("calendar.more", ["count": String(count)], preferredLanguages: preferredLanguages)
  }

  /// "+3 more today": the events of the rest of today a lock-screen list leaves out.
  public static func moreToday(_ count: Int, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("calendar.moreToday", ["count": String(count)], preferredLanguages: preferredLanguages)
  }

  /// The span of an event: "10:00–11:00" (an en dash, the locale's time format), or "All day".
  public static func range(
    _ event: CalendarEventItem, calendar: Calendar, locale: Locale, preferredLanguages: [String] = Locale.preferredLanguages
  ) -> String {
    if event.allDay { return allDay(preferredLanguages: preferredLanguages) }
    return "\(time(event.start, calendar: calendar, locale: locale))\u{2013}\(time(event.end, calendar: calendar, locale: locale))"
  }

  /// "in 20 min": the countdown of an event that starts within the hour.
  public static func inMinutes(_ count: Int, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("calendar.inMinutes", ["count": String(count)], preferredLanguages: preferredLanguages)
  }

  /// The second line of the lock screen's next event. Today: its span, plus "now" while it runs or "in 20 min" when it
  /// starts within the hour. Another day: the day word first ("Tomorrow 10:00–11:00", "Tue · All day"); the day and the
  /// clock are never said twice.
  public static func detail(
    _ event: CalendarEventItem, now: Date, calendar: Calendar, locale: Locale,
    preferredLanguages: [String] = Locale.preferredLanguages
  ) -> String {
    let span = range(event, calendar: calendar, locale: locale, preferredLanguages: preferredLanguages)
    let days = calendar.dateComponents([.day], from: calendar.startOfDay(for: now), to: calendar.startOfDay(for: event.start)).day ?? 0
    if days >= 1 {
      let day = days == 1
        ? tomorrow(preferredLanguages: preferredLanguages) : weekdaySymbol(event.start, calendar: calendar, locale: locale, short: false)
      return event.allDay ? "\(day) \u{00B7} \(span)" : "\(day) \(span)"
    }
    if event.allDay { return span }
    if event.start <= now && event.end > now { return "\(span) \u{00B7} \(Self.now(preferredLanguages: preferredLanguages))" }
    let minutes = Int((event.start.timeIntervalSince(now) / 60).rounded(.up))
    if minutes >= 1 && minutes < 60 { return "\(span) \u{00B7} \(inMinutes(minutes, preferredLanguages: preferredLanguages))" }
    return span
  }

  /// An event on one line, its start first: "15:30 Dentist". An all-day event leads with the all-day word; one on
  /// another day with the abbreviated weekday ("Tue 15:30 Dentist", all-day "Tue Dentist").
  public static func compact(
    _ event: CalendarEventItem, now: Date, calendar: Calendar, locale: Locale,
    preferredLanguages: [String] = Locale.preferredLanguages
  ) -> String {
    let days = calendar.dateComponents([.day], from: calendar.startOfDay(for: now), to: calendar.startOfDay(for: event.start)).day ?? 0
    let lead: String
    if days >= 1 {
      let day = weekdaySymbol(event.start, calendar: calendar, locale: locale, short: false)
      lead = event.allDay ? day : "\(day) \(time(event.start, calendar: calendar, locale: locale))"
    } else {
      lead = event.allDay ? allDay(preferredLanguages: preferredLanguages) : time(event.start, calendar: calendar, locale: locale)
    }
    return "\(lead) \(event.title)"
  }

  /// "aggiornato alle 18:30".
  public static func updatedAt(
    _ date: Date, calendar: Calendar, locale: Locale, preferredLanguages: [String] = Locale.preferredLanguages
  ) -> String {
    NativeText.text(
      "calendar.updatedAt", ["time": time(date, calendar: calendar, locale: locale)], preferredLanguages: preferredLanguages)
  }

  public static func banner(
    _ banner: CalendarBanner, calendar: Calendar, locale: Locale, preferredLanguages: [String] = Locale.preferredLanguages
  ) -> String? {
    switch banner {
    case .none: return nil
    case .notPaired: return notPaired(preferredLanguages: preferredLanguages)
    case .chooseCalendars: return chooseCalendars(preferredLanguages: preferredLanguages)
    case .updatedAt(let at):
      return updatedAt(at, calendar: calendar, locale: locale, preferredLanguages: preferredLanguages)
    }
  }

  /// The start time of a row: "18:30", or "tutto il giorno".
  public static func when(_ event: CalendarEventItem, calendar: Calendar, locale: Locale) -> String {
    event.allDay ? allDay() : time(event.start, calendar: calendar, locale: locale)
  }

  public static func tomorrow(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("calendar.tomorrow", [:], preferredLanguages: preferredLanguages)
  }

  /// When an event of a list that spans days starts, relative to `now`, so next Tuesday does not read like today:
  /// running -> "now"; today -> "14:30"; tomorrow -> "Tomorrow 14:30"; within six days -> "Tue 14:30"; later -> "12 Jan 14:30".
  /// An all-day event says the same day word without the time (today: "All day").
  public static func upcoming(
    _ event: CalendarEventItem, now: Date, calendar: Calendar, locale: Locale,
    preferredLanguages: [String] = Locale.preferredLanguages
  ) -> String {
    if !event.allDay && event.start <= now && event.end > now { return Self.now(preferredLanguages: preferredLanguages) }
    let today = calendar.startOfDay(for: now)
    let eventDay = calendar.startOfDay(for: event.start)
    let days = calendar.dateComponents([.day], from: today, to: eventDay).day ?? 0
    let clock = event.allDay ? nil : time(event.start, calendar: calendar, locale: locale)
    func join(_ day: String) -> String { clock.map { "\(day) \($0)" } ?? day }
    switch days {
    case ..<1: return clock ?? allDay(preferredLanguages: preferredLanguages)
    case 1: return join(tomorrow(preferredLanguages: preferredLanguages))
    case 2...6: return join(weekdaySymbol(event.start, calendar: calendar, locale: locale, short: false))
    default: return join(shortDate(event.start, calendar: calendar, locale: locale))
    }
  }

  /// "12 Jan" / "12 gen": the day and the abbreviated month in the locale's own order.
  public static func shortDate(_ date: Date, calendar: Calendar, locale: Locale) -> String {
    let formatter = DateFormatter()
    formatter.locale = locale
    formatter.calendar = calendar
    formatter.timeZone = calendar.timeZone
    formatter.setLocalizedDateFormatFromTemplate("dMMM")
    return formatter.string(from: date)
  }

  /// "Tuesday, December 15" / "martedì 15 dicembre": a day said in full.
  public static func longDay(_ date: Date, calendar: Calendar, locale: Locale) -> String {
    let formatter = DateFormatter()
    formatter.locale = locale
    formatter.calendar = calendar
    formatter.timeZone = calendar.timeZone
    formatter.setLocalizedDateFormatFromTemplate("EEEEdMMMM")
    return formatter.string(from: date)
  }

  public static func time(_ date: Date, calendar: Calendar, locale: Locale) -> String {
    let formatter = DateFormatter()
    formatter.locale = locale
    formatter.calendar = calendar
    formatter.timeZone = calendar.timeZone
    formatter.dateStyle = .none
    formatter.timeStyle = .short
    return formatter.string(from: date)
  }

  /// The hour alone, over a forecast: "15", or "3 PM" where the phone's clock has twelve hours.
  public static func hour(_ date: Date, calendar: Calendar, locale: Locale) -> String {
    let pattern = DateFormatter.dateFormat(fromTemplate: "j", options: 0, locale: locale) ?? "HH"
    guard !pattern.contains("H"), !pattern.contains("k") else { return String(format: "%02d", calendar.component(.hour, from: date)) }
    let formatter = DateFormatter()
    formatter.locale = locale
    formatter.calendar = calendar
    formatter.timeZone = calendar.timeZone
    formatter.dateFormat = pattern
    return formatter.string(from: date)
  }

  /// The abbreviated weekday as the locale writes it inside a line ("mer", "Wed").
  public static func weekdayWord(_ date: Date, calendar: Calendar, locale: Locale) -> String {
    let formatter = DateFormatter()
    formatter.locale = locale
    formatter.calendar = calendar
    formatter.timeZone = calendar.timeZone
    formatter.setLocalizedDateFormatFromTemplate("EEE")
    return formatter.string(from: date)
  }

  /// Two letters or one of the weekday for a column header: "L", "Lun".
  public static func weekdaySymbol(_ date: Date, calendar: Calendar, locale: Locale, short: Bool) -> String {
    let formatter = DateFormatter()
    formatter.locale = locale
    formatter.calendar = calendar
    formatter.timeZone = calendar.timeZone
    formatter.setLocalizedDateFormatFromTemplate(short ? "EEEEE" : "EEE")
    return formatter.string(from: date).capitalized
  }
}
