import Foundation

/// Which calendars the lock-screen calendar widgets and the watch calendar complications read (planning#1408). iOS does
/// not let the app set the parameters of a widget already placed on the lock screen, so these widgets have none: the app
/// holds one global choice, written here, and every one of them reads it. A home-screen calendar widget keeps its own
/// pick in the iOS edit sheet and never reads this.
public struct LockCalendarSelection: Codable, Equatable, Sendable {
  /// Every calendar of every source. The two lists are kept while it is on, so switching it off restores the last pick.
  public var all: Bool
  public var hubIds: [String]
  public var phoneIds: [String]

  public init(all: Bool = true, hubIds: [String] = [], phoneIds: [String] = []) {
    self.all = all
    self.hubIds = hubIds
    self.phoneIds = phoneIds
  }

  /// The choice nobody made: everything.
  public static let everything = LockCalendarSelection()

  /// An id no calendar has. A source with no calendar picked while the other has some must read NOTHING, but an empty list
  /// of a calendar option means "all"; this stands in for the empty list.
  public static let noCalendar = "-"

  /// The WidgetKit kind of the lock-screen calendar widget.
  public static let widgetKind = "DominevoCalendarLock"

  /// An absent or unreadable value is the default: the widget then reads everything, it never fails.
  public static func decode(_ data: Data?) -> LockCalendarSelection {
    guard let data, let value = try? JSONDecoder().decode(LockCalendarSelection.self, from: data) else { return .everything }
    return value
  }

  /// The calendar options a widget reads with: `base` (view, first weekday, look) carrying this choice. `readsPhone` is
  /// false on the watch, which has no EventKit: the phone's picks do not apply there.
  public func options(base: WidgetCalendarOptions = WidgetCalendarOptions(), readsPhone: Bool) -> WidgetCalendarOptions {
    func made(hub: [String]?, phone: [String]?, nothing: Bool) -> WidgetCalendarOptions {
      WidgetCalendarOptions(
        view: base.view, firstWeekday: base.firstWeekday, weekNumbers: base.weekNumbers, palette: base.palette, hub: hub,
        phone: phone, nothingSelected: nothing, accent: base.accent, background: base.background)
    }
    if all { return made(hub: nil, phone: nil, nothing: false) }
    let phone = readsPhone ? phoneIds : []
    if hubIds.isEmpty && phone.isEmpty { return made(hub: nil, phone: nil, nothing: true) }
    return made(
      hub: hubIds.isEmpty ? [Self.noCalendar] : hubIds, phone: readsPhone ? (phone.isEmpty ? [Self.noCalendar] : phone) : nil,
      nothing: false)
  }

  // MARK: The watch

  /// The `transferUserInfo` kind that carries the choice to the watch.
  public static let watchKind = "watch-calendar-selection"

  /// What the phone sends the watch: the phone's own calendars mean nothing there, so they are not sent.
  public var watchBody: [String: Any] { ["kind": Self.watchKind, "all": all, "hubIds": hubIds] }

  /// The choice the watch received; nil when the body is not one.
  public init?(watchBody body: [String: Any]) {
    guard body["kind"] as? String == Self.watchKind, let all = body["all"] as? Bool, let hubIds = body["hubIds"] as? [String]
    else { return nil }
    self.init(all: all, hubIds: hubIds, phoneIds: [])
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
