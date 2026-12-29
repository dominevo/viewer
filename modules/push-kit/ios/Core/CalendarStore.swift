import Foundation

/// The calendar widget's shared state in the App Group container: the hub slot the app stamped, the hub calendars last
/// read, and the events last read per range (what a tap on an arrow draws from, and what an unreachable hub keeps
/// showing). The widget writes the cache, the app writes the slot; both go through `CalendarStore` so neither drops the
/// other's field.
public struct CalendarCacheFile: Codable, Equatable, Sendable {
  /// The hub the widget belongs to. A stamped file never reads another hub's credential. nil: unstamped, the first usable one.
  public var slot: String?
  public var calendars: [CalendarInfo]
  public var calendarsUpdatedAt: Date?
  public var ranges: [String: CalendarCachedRange]

  public init(
    slot: String? = nil, calendars: [CalendarInfo] = [], calendarsUpdatedAt: Date? = nil,
    ranges: [String: CalendarCachedRange] = [:]
  ) {
    self.slot = slot
    self.calendars = calendars
    self.calendarsUpdatedAt = calendarsUpdatedAt
    self.ranges = ranges
  }

  /// The file after a sign-out of the hub it belongs to: nothing cached, and STILL stamped with its slot. An unstamped
  /// file means "the first usable credential", which could be another hub's (the no-cross-hub rule).
  public func cleared() -> CalendarCacheFile { CalendarCacheFile(slot: slot) }

  /// The calendars last read, when the hub answered at least once and they name every one of `identifiers`; nil otherwise.
  /// A configuration's lookup is asked before every timeline (planning#1443): it answers from this, and reads the hub
  /// only for a calendar the file does not hold. The timeline's own read keeps the list current.
  public func heldCalendars(naming identifiers: [String]) -> [CalendarInfo]? {
    guard calendarsUpdatedAt != nil else { return nil }
    let known = Set(calendars.map(\.id))
    return identifiers.allSatisfy(known.contains) ? calendars : nil
  }

  /// The most ranges the file keeps: the three periods of the widget, with room for a few widgets and a few steps.
  public static let maxRanges = 24

  /// The cache with `range` set, the oldest answers dropped past `maxRanges`.
  public func setting(_ range: CalendarCachedRange, for key: String) -> CalendarCacheFile {
    var next = self
    next.ranges[key] = range
    if next.ranges.count > Self.maxRanges {
      let drop = next.ranges.sorted { $0.value.updatedAt < $1.value.updatedAt }.prefix(next.ranges.count - Self.maxRanges)
      for (name, _) in drop { next.ranges[name] = nil }
    }
    return next
  }
}

public struct CalendarStore {
  public static let fileName = "calendar-widget.json"
  /// The WidgetKit kinds that draw a calendar (a calendar is a design): the design widget, and the calendar widget the
  /// operator already placed (its kind is kept so a placed widget never goes blank), the lock-screen one, "Today and
  /// tomorrow", and the weather one, which reads the same hub. The app and the arrows reload them all.
  public static let widgetKinds = ["DominevoDesign", "DominevoCalendar", LockCalendarSelection.widgetKind, twoDaysKind, weatherKind]
  public static let twoDaysKind = "DominevoTwoDays"
  public static let weatherKind = "DominevoWeather"
  private let url: URL

  public init(directory: URL) { url = directory.appendingPathComponent(Self.fileName) }

  public static func appGroup(bundle: Bundle = .main) -> CalendarStore? {
    guard let group = bundle.object(forInfoDictionaryKey: PushKitConfig.Key.appGroup) as? String, !group.isEmpty,
      let directory = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
    else { return nil }
    return CalendarStore(directory: directory)
  }

  /// An absent or unreadable file is an empty cache: the widget then reads again, it never fails.
  public func load() -> CalendarCacheFile {
    guard let data = try? Data(contentsOf: url) else { return CalendarCacheFile() }
    let decoder = JSONDecoder()
    decoder.dateDecodingStrategy = .secondsSince1970
    return (try? decoder.decode(CalendarCacheFile.self, from: data)) ?? CalendarCacheFile()
  }

  @discardableResult
  public func save(_ file: CalendarCacheFile) -> Bool {
    let encoder = JSONEncoder()
    encoder.dateEncodingStrategy = .secondsSince1970
    guard let data = try? encoder.encode(file) else { return false }
    return (try? data.write(to: url, options: .atomic)) != nil
  }

  /// Changes one part of the file and keeps the rest.
  @discardableResult
  public func update(_ change: (CalendarCacheFile) -> CalendarCacheFile) -> Bool { save(change(load())) }
}

/// What the phone's calendars may be read with.
public enum PhoneCalendarAccess: String, Equatable, Sendable {
  case notDetermined
  case granted
  /// Denied, restricted, or write-only: the widget reads the hub only.
  case denied
}

/// The in-app ask for the phone's calendars ("Mostrare anche i calendari dell'iPhone?"). The widget cannot ask, so it
/// leaves a note when it is placed; the app, next time it is open, asks once. "Solo hub" is remembered and never
/// asked again.
public struct CalendarAccessAsk {
  private let defaults: UserDefaults
  private let placedKey: String
  private let declinedKey: String

  public init(defaults: UserDefaults, servicePrefix: String) {
    self.defaults = defaults
    placedKey = "\(servicePrefix).calendar.widgetPlaced"
    declinedKey = "\(servicePrefix).calendar.hubOnly"
  }

  public init?(config: PushKitConfig) {
    guard let defaults = UserDefaults(suiteName: config.appGroup) else { return nil }
    self.init(defaults: defaults, servicePrefix: config.servicePrefix)
  }

  public var widgetPlaced: Bool { defaults.bool(forKey: placedKey) }
  public var hubOnly: Bool { defaults.bool(forKey: declinedKey) }

  public func markWidgetPlaced() { defaults.set(true, forKey: placedKey) }
  public func chooseHubOnly() { defaults.set(true, forKey: declinedKey) }

  /// Ask when a calendar widget exists, the system has not been asked, and the operator did not pick "Solo hub".
  public func shouldAsk(status: PhoneCalendarAccess) -> Bool {
    widgetPlaced && status == .notDetermined && !hubOnly
  }

  /// The phone's calendars are read only when the system granted full access.
  public static func readsPhone(_ status: PhoneCalendarAccess) -> Bool { status == .granted }
}
