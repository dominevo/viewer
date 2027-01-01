import Foundation

/// Which calendars the lock-screen calendar widgets and the watch calendar complications read (planning#1408). iOS does
/// not let the app set the parameters of a widget already placed on the lock screen, so these widgets have none: the app
/// holds one global choice, written here, and every one of them reads it. A home-screen calendar widget keeps its own
/// pick in the iOS edit sheet and never reads this.
public struct LockCalendarSelection: Codable, Equatable, Sendable {
  /// The calendars explicitly picked, per source. There is no "all": an empty list reads nothing of its source.
  public var hubIds: [String]
  public var phoneIds: [String]
  /// How the lock-screen widget writes its rows (planning#1729). A value stored before the choice existed, and a word this
  /// build does not know, read as compact. The watch is not sent it: its complications do not draw a schedule.
  public var lines: ScheduleLines

  public init(hubIds: [String] = [], phoneIds: [String] = [], lines: ScheduleLines = .compact) {
    self.hubIds = hubIds
    self.phoneIds = phoneIds
    self.lines = lines
  }

  private enum Key: String, CodingKey { case hubIds, phoneIds, lines }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    hubIds = try container.decode([String].self, forKey: .hubIds)
    phoneIds = try container.decode([String].self, forKey: .phoneIds)
    lines = (try? container.decodeIfPresent(String.self, forKey: .lines)).flatMap { $0 }.flatMap(ScheduleLines.init(rawValue:)) ?? .compact
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.container(keyedBy: Key.self)
    try container.encode(hubIds, forKey: .hubIds)
    try container.encode(phoneIds, forKey: .phoneIds)
    try container.encode(lines, forKey: .lines)
  }

  /// The choice nobody made: no calendar, so the widgets draw nothing and say where to choose.
  public static let nothing = LockCalendarSelection()

  /// The WidgetKit kind of the lock-screen calendar widget.
  public static let widgetKind = "DominevoCalendarLock"

  /// An absent or unreadable value is the default: the widget then asks to choose calendars, it never fails.
  public static func decode(_ data: Data?) -> LockCalendarSelection {
    guard let data, let value = try? JSONDecoder().decode(LockCalendarSelection.self, from: data) else { return .nothing }
    return value
  }

  /// The calendar options a widget reads with: `base` (view, first weekday, look) carrying this choice. `readsPhone` is
  /// false on the watch, which has no EventKit: the phone's picks do not apply there.
  public func options(base: WidgetCalendarOptions = WidgetCalendarOptions(), readsPhone: Bool) -> WidgetCalendarOptions {
    WidgetCalendarOptions(
      view: base.view, firstWeekday: base.firstWeekday, weekNumbers: base.weekNumbers, palette: base.palette, hub: hubIds,
      phone: readsPhone ? phoneIds : [], accent: base.accent, background: base.background)
  }

  // MARK: The watch

  /// The `transferUserInfo` kind that carries the choice to the watch.
  public static let watchKind = "watch-calendar-selection"

  /// What the phone sends the watch: the phone's own calendars mean nothing there, so they are not sent.
  public var watchBody: [String: Any] { ["kind": Self.watchKind, "hubIds": hubIds] }

  /// The choice the watch received; nil when the body is not one.
  public init?(watchBody body: [String: Any]) {
    guard body["kind"] as? String == Self.watchKind, let hubIds = body["hubIds"] as? [String] else { return nil }
    self.init(hubIds: hubIds, phoneIds: [])
  }
}

/// The choice in the App Group container: the app writes it, the lock-screen widget (iPhone) and the complications
/// (watch, in the watch's own container, written by the watch app from what the phone sent) read it.
public struct LockCalendarStore {
  public static let fileName = "lock-calendar.json"
  private let url: URL

  public init(directory: URL) { url = directory.appendingPathComponent(Self.fileName) }

  public static func appGroup(bundle: Bundle = .main) -> LockCalendarStore? {
    guard let group = bundle.object(forInfoDictionaryKey: PushKitConfig.Key.appGroup) as? String, !group.isEmpty,
      let directory = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
    else { return nil }
    return LockCalendarStore(directory: directory)
  }

  public func load() -> LockCalendarSelection { LockCalendarSelection.decode(try? Data(contentsOf: url)) }

  @discardableResult
  public func save(_ selection: LockCalendarSelection) -> Bool {
    guard let data = try? JSONEncoder().encode(selection) else { return false }
    return (try? data.write(to: url, options: .atomic)) != nil
  }
}
