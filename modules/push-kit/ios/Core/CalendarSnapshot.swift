import Foundation

/// Everything one widget render draws, decided here so the SwiftUI view only paints it.
public struct CalendarSnapshot: Equatable, Sendable {
  public let configKey: String
  public let view: CalendarViewKind
  public let period: CalendarPeriod
  public let title: String
  /// The ordered events of the period, the configuration's selection applied.
  public let events: [CalendarEventItem]
  /// The events of each day of `period.days`.
  public let byDay: [[CalendarEventItem]]
  public let banner: CalendarBanner
  /// The widget is on another period than the current one: "Oggi" lights up.
  public let offCurrent: Bool
  /// The next events from `now`, for the lock screen.
  public let upcoming: [CalendarEventItem]
  /// The hub never answered for this period and there is no saved answer: an empty list is not "nothing scheduled".
  public var hubUnread = false

  /// - Parameters:
  ///   - load: what the sources answered. Not paired and no phone read is the "open Dominevo" state.
  ///   - phone: the iPhone's events of the period (empty when access was not granted).
  ///   - phoneRead: the phone's calendars could be read.
  public static func make(
    config: CalendarWidgetConfig, size: CalendarSize, offset: Int, now: Date, calendar: Calendar, locale: Locale,
    load: CalendarLoad, phone: [CalendarEventItem], phoneRead: Bool
  ) -> CalendarSnapshot {
    let view = size.effective(config.view)
    let period = CalendarPeriods.period(kind: view, now: now, offset: offset, calendar: calendar)
    return assemble(config: config, view: view, period: period, now: now, calendar: calendar, locale: locale, load: load, phone: phone, phoneRead: phoneRead)
  }

  /// The lock screen's own snapshot: the next seven days, never moved.
  public static func lockScreen(
    config: CalendarWidgetConfig, now: Date, calendar: Calendar, locale: Locale, load: CalendarLoad,
    phone: [CalendarEventItem], phoneRead: Bool
  ) -> CalendarSnapshot {
    let period = CalendarPeriods.period(kind: .agenda, now: now, offset: 0, calendar: calendar)
    return assemble(config: config, view: .agenda, period: period, now: now, calendar: calendar, locale: locale, load: load, phone: phone, phoneRead: phoneRead)
  }

  private static func assemble(
    config: CalendarWidgetConfig, view: CalendarViewKind, period: CalendarPeriod, now: Date, calendar: Calendar,
    locale: Locale, load: CalendarLoad, phone: [CalendarEventItem], phoneRead: Bool
  ) -> CalendarSnapshot {
    let read = load.reads[period.rangeKey] ?? .unanswered
    let merged = CalendarLayout.merge(hub: read, cached: load.cached[period.rangeKey], phone: phone)
    // The cache keeps the events of a hidden calendar; the current list decides whether they are drawn.
    let hidden = Set(load.calendars.filter { !$0.visible }.map(\.id))
    let events = CalendarLayout.withoutHubCopies(config.filter(merged.events.filter { $0.source != .hub || !hidden.contains($0.calendarId) }))
    let hub: CalendarHubFreshness = load.paired ? merged.hub : .unknown
    var snapshot = CalendarSnapshot(
      configKey: config.key, view: view, period: period, title: CalendarPeriods.title(period, calendar: calendar, locale: locale),
      events: events, byDay: CalendarLayout.byDay(events, period: period),
      banner: CalendarBanner.resolve(paired: load.paired, phoneRead: phoneRead, hub: hub, nothingSelected: config.selectsNothing),
      offCurrent: period.offset != 0, upcoming: CalendarLayout.upcoming(events, now: now, limit: 2, calendar: calendar))
    snapshot.hubUnread = load.paired && hub == .unknown && !config.hubCalendarIds.isEmpty
    return snapshot
  }
}
