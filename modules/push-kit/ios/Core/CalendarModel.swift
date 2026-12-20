import Foundation

// The calendar model (planning#1364): the first "core" widget, and the base a native calendar app reuses. Everything in
// the `Calendar*` files of Core is pure (no clock, no keychain, no EventKit): the sources, the transport and the clock
// are injected, so `swift test` covers the period math, the offset, the merge and the layout.

/// Where an event came from. The two sources are merged into one list and each keeps its own calendars.
public enum CalendarSource: String, Codable, Equatable, Sendable {
  case hub
  case phone
}

/// One calendar of a source. `colorHex` is `#RRGGBB`.
public struct CalendarInfo: Codable, Equatable, Hashable, Sendable {
  public let id: String
  public let name: String
  public let colorHex: String
  public let source: CalendarSource
  /// False for a hub calendar the hub hides or disables. Its events stay in the cache (unhiding it shows them at once)
  /// and are left out when a list is drawn; the picker does not offer it.
  public let visible: Bool

  public init(id: String, name: String, colorHex: String, source: CalendarSource, visible: Bool = true) {
    self.id = id
    self.name = name
    self.colorHex = colorHex
    self.source = source
    self.visible = visible
  }

  /// A cache written before `visible` existed reads as visible.
  public init(from decoder: Decoder) throws {
    let values = try decoder.container(keyedBy: CodingKeys.self)
    id = try values.decode(String.self, forKey: .id)
    name = try values.decode(String.self, forKey: .name)
    colorHex = try values.decode(String.self, forKey: .colorHex)
    source = try values.decode(CalendarSource.self, forKey: .source)
    visible = try values.decodeIfPresent(Bool.self, forKey: .visible) ?? true
  }
}

/// One event on the viewer's LOCAL clock. A timed event is `[start, end)`; an all-day event is a run of local dates
/// (`start` is local midnight of the first date, `end` local midnight after the last).
public struct CalendarEventItem: Codable, Equatable, Hashable, Sendable {
  public let id: String
  public let calendarId: String
  public let source: CalendarSource
  public let title: String
  public let start: Date
  public let end: Date
  public let allDay: Bool
  /// The colour of the source calendar (`#RRGGBB`).
  public let colorHex: String

  public init(
    id: String, calendarId: String, source: CalendarSource, title: String, start: Date, end: Date, allDay: Bool,
    colorHex: String
  ) {
    self.id = id
    self.calendarId = calendarId
    self.source = source
    self.title = title
    self.start = start
    self.end = end
    self.allDay = allDay
    self.colorHex = colorHex
  }

  /// Two calendars of different sources may share a local id.
  public var key: String { "\(source.rawValue):\(calendarId):\(id)" }
}

/// Which view a widget draws.
public enum CalendarViewKind: String, Codable, Equatable, CaseIterable, Sendable {
  case agenda
  case week
  case month
  case day
}

/// The widget sizes the calendar knows (the families without the lock screen).
public enum CalendarSize: Equatable, Sendable {
  case small
  case medium
  case large

  /// The views a size can hold, the default first.
  public var allowedViews: [CalendarViewKind] {
    switch self {
    case .small: return [.agenda, .day]
    case .medium: return [.week, .agenda, .day]
    case .large: return [.month, .week]
    }
  }

  /// The configured view when this size can draw it, the size's own default otherwise (a widget resized after it was
  /// configured must never draw an unreadable month in a small box).
  public func effective(_ view: CalendarViewKind) -> CalendarViewKind {
    allowedViews.contains(view) ? view : allowedViews[0]
  }
}

/// The week's first day. `auto` follows the locale (Monday in Italy), the others are the operator's pick.
public enum CalendarFirstWeekday: String, Codable, Equatable, CaseIterable, Sendable {
  case auto
  case monday
  case sunday
  case saturday

  /// `Calendar.firstWeekday` (1 = Sunday ... 7 = Saturday).
  public func value(locale: Locale) -> Int {
    switch self {
    case .auto:
      var probe = Calendar(identifier: .gregorian)
      probe.locale = locale
      return probe.firstWeekday
    case .monday: return 2
    case .sunday: return 1
    case .saturday: return 7
    }
  }
}

/// What a widget instance is configured with. A `nil` selection keeps a whole source and is only the state of a widget
/// with nothing picked anywhere; once a calendar is picked in any source, the other source is an empty list (nothing).
public struct CalendarWidgetConfig: Codable, Equatable, Sendable {
  public var view: CalendarViewKind
  public var hubCalendarIds: [String]?
  public var phoneCalendarIds: [String]?
  public var firstWeekday: CalendarFirstWeekday

  public init(
    view: CalendarViewKind = .agenda, hubCalendarIds: [String]? = nil, phoneCalendarIds: [String]? = nil,
    firstWeekday: CalendarFirstWeekday = .auto
  ) {
    self.view = view
    self.hubCalendarIds = hubCalendarIds
    self.phoneCalendarIds = phoneCalendarIds
    self.firstWeekday = firstWeekday
  }

  /// The identity of a configuration: the offset and the cache are kept per key. Two widgets configured alike share
  /// it, which is an iOS limit the mockup states (a button cannot tell two identical widgets apart).
  public var key: String {
    func list(_ ids: [String]?) -> String { ids.map { $0.sorted().joined(separator: ",") } ?? "*" }
    return "\(view.rawValue)|h:\(list(hubCalendarIds))|p:\(list(phoneCalendarIds))|w:\(firstWeekday.rawValue)"
  }

  /// The one selection rule (planning#1415): when ANY calendar is picked in ANY source, only the picked calendars are
  /// shown, so a source with no pick contributes nothing (an empty list). Only when nothing is picked anywhere does the
  /// caller's `whenNothingPicked` apply (both `nil` = every calendar, or both empty = nothing).
  static func scoped(hub: [String]?, phone: [String]?, whenNothingPicked: [String]?) -> (hub: [String]?, phone: [String]?) {
    let hubIds = (hub?.isEmpty ?? true) ? nil : hub
    let phoneIds = (phone?.isEmpty ?? true) ? nil : phone
    if hubIds == nil && phoneIds == nil { return (whenNothingPicked, whenNothingPicked) }
    return (hubIds ?? [], phoneIds ?? [])
  }

  /// The configuration of a person's own picks. With none picked in either source nothing is chosen (both lists empty)
  /// and no event is drawn; otherwise only the picked calendars are shown, and a source with no pick reads nothing.
  public static func picked(view: CalendarViewKind, hub: [String]?, phone: [String]?, firstWeekday: CalendarFirstWeekday) -> CalendarWidgetConfig {
    let ids = scoped(hub: hub, phone: phone, whenNothingPicked: [])
    return CalendarWidgetConfig(view: view, hubCalendarIds: ids.hub, phoneCalendarIds: ids.phone, firstWeekday: firstWeekday)
  }

  /// The configuration a design's calendar options carry: the same rule, but nothing picked anywhere means every
  /// calendar (the empty pick of a person's own widget is flagged separately, by `nothingSelected`).
  public static func options(_ options: WidgetCalendarOptions) -> CalendarWidgetConfig {
    if options.nothingSelected {
      return CalendarWidgetConfig(view: options.view, hubCalendarIds: [], phoneCalendarIds: [], firstWeekday: options.firstWeekday)
    }
    let ids = scoped(hub: options.hub, phone: options.phone, whenNothingPicked: nil)
    return CalendarWidgetConfig(view: options.view, hubCalendarIds: ids.hub, phoneCalendarIds: ids.phone, firstWeekday: options.firstWeekday)
  }

  /// The iPhone's events of the selection. A selection that picks no phone calendar never reaches EventKit: `read` is
  /// not called, so a hub-only pick cannot add a phone calendar.
  public func phoneEvents(phoneRead: Bool, read: ([String]?) -> [CalendarEventItem]) -> [CalendarEventItem] {
    guard phoneRead, phoneCalendarIds?.isEmpty != true else { return [] }
    return read(phoneCalendarIds)
  }

  /// Both sources carry an explicit, empty selection: nothing is chosen, so nothing is drawn.
  public var selectsNothing: Bool { (hubCalendarIds?.isEmpty ?? false) && (phoneCalendarIds?.isEmpty ?? false) }

  /// Keeps the events of a selected calendar. `nil` keeps a whole source; an empty list keeps none of it.
  public func filter(_ events: [CalendarEventItem]) -> [CalendarEventItem] {
    events.filter { event in
      let selected = event.source == .hub ? hubCalendarIds : phoneCalendarIds
      return selected?.contains(event.calendarId) ?? true
    }
  }
}
