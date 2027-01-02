import AppIntents
import SwiftUI
import WidgetKit

/// The calendar widget a person already placed (planning#1364), kept under its own WidgetKit kind so it never goes blank
/// (planning#1399). It has no renderer: its configuration (view, calendars, first weekday) picks the calendar preset and
/// the source options, and the same interpreter that draws every design draws it. Intent titles are build-time
/// literals, translated through this widget's Localizable.strings (the push-kit plugin writes them from the locale
/// catalogs, keyed by the English text; a spec checks every literal is in the table).

// MARK: Configuration

enum CalendarViewOption: String, AppEnum {
  case agenda, week, month, day

  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Calendar view"
  static let caseDisplayRepresentations: [CalendarViewOption: DisplayRepresentation] = [
    .agenda: "Agenda", .week: "Week", .month: "Month", .day: "Day",
  ]

  var kind: CalendarViewKind { CalendarViewKind(rawValue: rawValue) ?? .agenda }
}

enum FirstWeekdayOption: String, AppEnum {
  case auto, monday, sunday, saturday

  static let typeDisplayRepresentation: TypeDisplayRepresentation = "First weekday"
  static let caseDisplayRepresentations: [FirstWeekdayOption: DisplayRepresentation] = [
    .auto: "Automatic", .monday: "Monday", .sunday: "Sunday", .saturday: "Saturday",
  ]

  var value: CalendarFirstWeekday { CalendarFirstWeekday(rawValue: rawValue) ?? .auto }
}

/// The widget's own colours, every one a role of the generated palette. The accent colours the today marker, the
/// chevrons and the month title; the background tints the whole widget with the role's fill. Event chips keep the
/// colour their calendar has on the hub in every combination.
enum CalendarAccentOption: String, AppEnum {
  case dominevo, green, blue, red, yellow

  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Accent"
  static let caseDisplayRepresentations: [CalendarAccentOption: DisplayRepresentation] = [
    .dominevo: "Dominevo", .green: "Green", .blue: "Blue", .red: "Red", .yellow: "Yellow",
  ]

  var tint: CalendarTint {
    switch self {
    case .dominevo: .primary
    case .green: .success
    case .blue: .info
    case .red: .danger
    case .yellow: .warning
    }
  }
}

enum CalendarBackgroundOption: String, AppEnum {
  case system, dominevo, green, blue, red, yellow

  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Background"
  static let caseDisplayRepresentations: [CalendarBackgroundOption: DisplayRepresentation] = [
    .system: "System", .dominevo: "Dominevo", .green: "Green", .blue: "Blue", .red: "Red", .yellow: "Yellow",
  ]

  /// nil keeps the system background.
  var tint: CalendarTint? {
    switch self {
    case .system: nil
    case .dominevo: .primary
    case .green: .success
    case .blue: .info
    case .red: .danger
    case .yellow: .warning
    }
  }
}

struct HubCalendarEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Hub calendars"
  static var defaultQuery = HubCalendarQuery()

  let id: String
  let name: String

  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }

  init(_ info: CalendarInfo) {
    id = info.id
    name = info.name
  }

  /// A pick the hub could not be asked about keeps its id, so a configuration is never silently emptied.
  init(id: String) {
    self.id = id
    name = id
  }
}

struct PhoneCalendarEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "iPhone calendars"
  static var defaultQuery = PhoneCalendarQuery()

  let id: String
  let name: String

  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }

  init(_ info: CalendarInfo) {
    id = info.id
    name = info.name
  }
}

/// The calendars the configuration offers. The hub's come from its last answer (a read of the hub is tried first when a
/// credential is held), the phone's from EventKit; neither is ever made up.
enum CalendarCatalog {
  /// The calendars the picker offers: a hidden or disabled one is not.
  static func hub() async -> [CalendarInfo] { await allHub().filter(\.visible) }

  /// The picked calendars, for a configuration's lookup (`CalendarPickLookup`): the list last read when it names them all,
  /// else one bounded read of the hub, whose outcome the process remembers. A pick the hub could not be asked about keeps
  /// its id; one the hub's list does not hold, or hides, is not returned (as when the picker lists them).
  static func picked(_ identifiers: [String]) async -> [HubCalendarEntity] {
    let store = CalendarStore.appGroup()
    let file = store?.load() ?? CalendarCacheFile()
    let answer = await CalendarPickLookup.calendars(naming: identifiers, file: file, gate: .process) {
      await readHub(store: store, slot: file.slot, trace: nil)
    }
    let known = Dictionary(answer.calendars.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
    return identifiers.compactMap { id in
      guard let info = known[id] else { return answer.complete ? nil : HubCalendarEntity(id: id) }
      return info.visible ? HubCalendarEntity(info) : nil
    }
  }

  /// The hub's calendars, kept in the store; nil when there is no credential or the hub did not answer.
  private static func readHub(store: CalendarStore?, slot: String?, trace: String?) async -> [CalendarInfo]? {
    guard let access = DesignHub.access(preferredSlot: slot, trace: trace) else { return nil }
    let source = HubCalendarSource(credentials: access.credentials, calendar: .current, onCredentialRefused: access.onRefused)
    let probe = await source.calendarsProbe()
    DesignHub.log.info("calendar picker hub read", ["outcome": probe.outcome, "count": probe.calendars?.count ?? -1])
    DesignHub.log.flush()
    guard let fresh = probe.calendars else { return nil }
    store?.update { var next = $0; next.calendars = fresh; next.calendarsUpdatedAt = Date(); return next }
    return fresh
  }

  private static func allHub() async -> [CalendarInfo] {
    let store = CalendarStore.appGroup()
    // Each silent way to an empty list says why (a reason only, never a name): no shared container, no stamped file.
    if store == nil { logPicker("calendar picker no app group") }
    let file = store?.load()
    if let file, file.slot == nil, file.calendars.isEmpty { logPicker("calendar picker file empty or unreadable") }
    if let fresh = await readHub(store: store, slot: file?.slot, trace: "calendar picker") { return fresh }
    let cached = file?.calendars ?? []
    DesignHub.log.info("calendar picker cached fallback", ["count": cached.count, "hidden": cached.filter { !$0.visible }.count])
    DesignHub.log.flush()
    return cached
  }

  private static func logPicker(_ line: String) {
    DesignHub.log.warning(line, [:])
    DesignHub.log.flush()
  }

  static func phone() -> [CalendarInfo] { PhoneCalendars.calendars() }
}

struct HubCalendarQuery: EntityQuery {
  func entities(for identifiers: [String]) async throws -> [HubCalendarEntity] {
    await CalendarCatalog.picked(identifiers)
  }

  func suggestedEntities() async throws -> [HubCalendarEntity] {
    await CalendarCatalog.hub().map(HubCalendarEntity.init)
  }
}

struct PhoneCalendarQuery: EntityQuery {
  func entities(for identifiers: [String]) async throws -> [PhoneCalendarEntity] {
    CalendarCatalog.phone().filter { identifiers.contains($0.id) }.map(PhoneCalendarEntity.init)
  }

  func suggestedEntities() async throws -> [PhoneCalendarEntity] {
    CalendarCatalog.phone().map(PhoneCalendarEntity.init)
  }
}

struct CalendarWidgetIntent: WidgetConfigurationIntent {
  static let title: LocalizedStringResource = "Calendar widget"
  static let description = IntentDescription("Your next events, from the hub and the iPhone.")

  @Parameter(title: "Calendar view", default: .agenda) var view: CalendarViewOption
  /// Once any calendar is picked (hub or iPhone), only the picked ones are shown and this source's empty list reads
  /// nothing; with none picked anywhere the widget asks to choose.
  @Parameter(title: "Hub calendars") var hubCalendars: [HubCalendarEntity]?
  /// Same rule as the hub calendars: an empty list reads no iPhone calendar once the hub has a pick.
  @Parameter(title: "iPhone calendars") var phoneCalendars: [PhoneCalendarEntity]?
  @Parameter(title: "First weekday", default: .auto) var firstWeekday: FirstWeekdayOption
  @Parameter(title: "Accent", default: .dominevo) var accent: CalendarAccentOption
  @Parameter(title: "Background", default: .system) var background: CalendarBackgroundOption

  init() {}

  var config: CalendarWidgetConfig {
    CalendarWidgetConfig.picked(
      view: view.kind, hub: hubCalendars?.map(\.id), phone: phoneCalendars?.map(\.id), firstWeekday: firstWeekday.value)
  }
}

// MARK: Timeline

struct CalendarProvider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> DesignEntry {
    DesignEntry(date: Date(), design: nil)
  }

  func snapshot(for configuration: CalendarWidgetIntent, in context: Context) async -> DesignEntry {
    await timeline(for: configuration, in: context).entries[0]
  }

  func timeline(for configuration: CalendarWidgetIntent, in context: Context) async -> Timeline<DesignEntry> {
    let config = configuration.config
    let options = WidgetCalendarOptions(
      view: config.view, firstWeekday: config.firstWeekday, hub: config.hubCalendarIds, phone: config.phoneCalendarIds,
      accent: configuration.accent.tint, background: configuration.background.tint)
    let design = WidgetCalendarPresets.design(id: "calendar", options: options)
    // The offset a placed widget already holds is kept under the configuration's own key, as before.
    return await DesignTimeline.build(design, offsetKey: config.key, family: context.family, gallery: context.isPreview)
  }
}

/// The margin the Calendar widget draws itself, from the token scale, after turning the system content margin off: less than the
/// system's, still clear of the rounded corners.
enum CalendarWidgetInset {
  static let points = WidgetScale.space(.l)
}

struct DominevoCalendarWidget: Widget {
  nonisolated static let kind = "DominevoCalendar"
  /// The system content margin is off, so the calendar draws its own.
  nonisolated static let inset = CalendarWidgetInset.points

  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: Self.kind, intent: CalendarWidgetIntent.self, provider: CalendarProvider()) {
      DesignEntryView(entry: $0, inset: Self.inset)
    }
    .contentMarginsDisabled()
    .configurationDisplayName("Calendar")
    .description("Your next events, from the hub and the iPhone.")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
  }
}
