#if canImport(EventKit) && !os(watchOS)
import EventKit
import Foundation

/// The iPhone's own calendars (EventKit), read with the access the APP asked for. The widget extension inherits the
/// app's grant; it never asks. A status other than full access reads as nothing: the widget then shows the hub only.
public enum PhoneCalendars {
  public static func status(store: EKEventStore = EKEventStore()) -> PhoneCalendarAccess {
    _ = store
    return map(EKEventStore.authorizationStatus(for: .event))
  }

  static func map(_ status: EKAuthorizationStatus) -> PhoneCalendarAccess {
    if #available(iOS 17.0, macOS 14.0, *), status == .fullAccess { return .granted }
    switch status {
    case .notDetermined: return .notDetermined
    case .authorized: return .granted
    default: return .denied
    }
  }

  /// The system prompt. Full access: a read-only widget needs the events themselves, not only the right to add some.
  public static func requestAccess() async -> PhoneCalendarAccess {
    let store = EKEventStore()
    if #available(iOS 17.0, macOS 14.0, *) {
      _ = try? await store.requestFullAccessToEvents()
    } else {
      _ = try? await store.requestAccess(to: .event)
    }
    return status(store: store)
  }

  /// The calendars of the phone; empty without full access.
  public static func calendars(store: EKEventStore = EKEventStore()) -> [CalendarInfo] {
    guard PhoneCalendarAccess.granted == status(store: store) else { return [] }
    return store.calendars(for: .event).map {
      CalendarInfo(id: $0.calendarIdentifier, name: $0.title, colorHex: hex($0.cgColor), source: .phone)
    }
  }

  /// The events of `range`, in the selected calendars (`nil` = all). Empty without full access.
  public static func events(range: DateInterval, calendarIds: [String]?, store: EKEventStore = EKEventStore())
    -> [CalendarEventItem]
  {
    guard PhoneCalendarAccess.granted == status(store: store) else { return [] }
    let all = store.calendars(for: .event)
    let chosen = calendarIds.map { ids in all.filter { ids.contains($0.calendarIdentifier) } } ?? all
    guard !chosen.isEmpty else { return [] }
    let predicate = store.predicateForEvents(withStart: range.start, end: range.end, calendars: chosen)
    return store.events(matching: predicate).map { event in
      let color = hex(event.calendar.cgColor)
      // EventKit already reads an all-day event as local dates, and its end is the last instant of the last day.
      let end: Date = event.isAllDay ? Calendar.current.startOfDay(for: event.endDate.addingTimeInterval(1)) : event.endDate
      return CalendarEventItem(
        id: event.eventIdentifier ?? "\(event.calendar.calendarIdentifier)-\(event.startDate.timeIntervalSince1970)",
        calendarId: event.calendar.calendarIdentifier, source: .phone, title: event.title ?? "", start: event.startDate,
        end: end, allDay: event.isAllDay, colorHex: color)
    }
  }

  static func hex(_ color: CGColor?) -> String {
    guard let color, let space = CGColorSpace(name: CGColorSpace.sRGB), let srgb = color.converted(to: space, intent: .defaultIntent, options: nil),
      let c = srgb.components, c.count >= 3
    else { return CalendarWire.fallbackColor }
    func byte(_ value: CGFloat) -> Int { max(0, min(255, Int((value * 255).rounded()))) }
    return String(format: "#%02X%02X%02X", byte(c[0]), byte(c[1]), byte(c[2]))
  }
}
#endif
