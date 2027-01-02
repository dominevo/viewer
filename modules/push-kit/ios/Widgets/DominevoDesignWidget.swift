import AppIntents
import SwiftUI
import WidgetKit

/// The design widget (planning#1353): the operator composes a design in the app, adds this widget and picks the design.
/// A design is a tree of primitives per size class (planning#1399): `WidgetInterpreter` (Core) resolves it against the
/// data the sources read, `WidgetDrawView` paints it. Nothing here knows a template.

// MARK: Intent

// App Intents titles are read at BUILD time, so each one is a string literal: the English text of its
// `native.widget.intent.*` key, translated through this widget's Localizable.strings (the push-kit plugin writes it from
// the locale catalogs, keyed by the English text; a spec checks every literal is in the table).

struct DesignEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Widget design"
  static var defaultQuery = DesignQuery()

  let id: String
  let name: String

  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }

  init(_ design: WidgetDesign) {
    id = design.id
    name = design.name
  }

  /// A design the list no longer holds. Left out, the system would empty the parameter, and a deleted pick could not be told from
  /// one never made: the pick stays, and the widget asks for another.
  init(missing id: String) {
    self.id = id
    name = WidgetText.pickDesign()
  }
}

enum DesignList {
  /// The designs the app wrote for the phone (a watch design is not offered here). A store that cannot be opened is an empty list, never made-up designs.
  /// `trace`: the call site, logged with the reason when the list is empty (a reason only, never a design name).
  static func current(trace: String? = nil) -> [WidgetDesign] {
    let read = WidgetDesignStore.appGroup()?.read()
    let designs = (read?.list?.designs ?? []).filter(\.isOnPhone)
    if designs.isEmpty, let trace {
      let pick = WidgetDesignPick.resolve(read: read, pickedId: nil)
      DesignHub.log.warning("design widget \(trace) empty", ["reason": pick.reason])
      DesignHub.log.flush()
    }
    return designs
  }
}

struct DesignQuery: EntityQuery {
  /// A configured design keeps its pick whether or not the list still holds it (the entry then asks to pick again).
  func entities(for identifiers: [String]) async throws -> [DesignEntity] {
    let designs = DesignList.current(trace: "picker lookup")
    return identifiers.map { id in designs.first { $0.id == id }.map(DesignEntity.init) ?? DesignEntity(missing: id) }
  }

  func suggestedEntities() async throws -> [DesignEntity] {
    DesignList.current(trace: "picker").map(DesignEntity.init)
  }
}

/// The designs of one slot. A query is never told the family being edited, so each family has its own parameter with its own
/// query, and the editor shows the one of the widget it edits (`parameterSummary`).
protocol DesignSlotQuery: EntityQuery where Entity == DesignEntity {
  static var slot: WidgetSizeClass { get }
}

extension DesignSlotQuery {
  func entities(for identifiers: [String]) async throws -> [DesignEntity] { try await DesignQuery().entities(for: identifiers) }

  func suggestedEntities() async throws -> [DesignEntity] {
    WidgetDesignSlot.offered(DesignList.current(trace: "picker"), family: Self.slot).map(DesignEntity.init)
  }
}

struct DesignSmallQuery: DesignSlotQuery {
  static let slot = WidgetSizeClass.small
}

struct DesignMediumQuery: DesignSlotQuery {
  static let slot = WidgetSizeClass.medium
}

struct DesignLargeQuery: DesignSlotQuery {
  static let slot = WidgetSizeClass.large
}

struct DesignCircularQuery: DesignSlotQuery {
  static let slot = WidgetSizeClass.accessoryCircular
}

struct DesignRectangularQuery: DesignSlotQuery {
  static let slot = WidgetSizeClass.accessoryRectangular
}

struct DesignInlineQuery: DesignSlotQuery {
  static let slot = WidgetSizeClass.accessoryInline
}

struct DesignWidgetIntent: WidgetConfigurationIntent {
  static let title: LocalizedStringResource = "Widget design"
  static let description = IntentDescription("A widget you designed in the app.")

  /// The pick of a widget placed before each slot had its own list: it keeps drawing until another is chosen.
  @Parameter(title: "Design") var design: DesignEntity?
  @Parameter(title: "Design", query: DesignSmallQuery()) var small: DesignEntity?
  @Parameter(title: "Design", query: DesignMediumQuery()) var medium: DesignEntity?
  @Parameter(title: "Design", query: DesignLargeQuery()) var large: DesignEntity?
  @Parameter(title: "Design", query: DesignCircularQuery()) var circular: DesignEntity?
  @Parameter(title: "Design", query: DesignRectangularQuery()) var rectangular: DesignEntity?
  @Parameter(title: "Design", query: DesignInlineQuery()) var inline: DesignEntity?

  static var parameterSummary: some ParameterSummary {
    Switch(.widgetFamily) {
      Case(.systemSmall) { Summary { \.$small } }
      Case(.systemMedium) { Summary { \.$medium } }
      Case(.systemLarge) { Summary { \.$large } }
      Case(.accessoryCircular) { Summary { \.$circular } }
      Case(.accessoryRectangular) { Summary { \.$rectangular } }
      Case(.accessoryInline) { Summary { \.$inline } }
      DefaultCase { Summary { \.$design } }
    }
  }

  init() {}

  /// Every pick the configuration holds, by the family whose list it was made in.
  var picks: WidgetDesignPicks {
    WidgetDesignPicks(
      placed: design?.id, small: small?.id, medium: medium?.id, large: large?.id, circular: circular?.id,
      rectangular: rectangular?.id, inline: inline?.id)
  }
}

// MARK: Timeline

struct DesignEntry: TimelineEntry {
  let date: Date
  /// nil: no design picked yet, or the picked one is gone.
  let design: WidgetDesign?
  let data: WidgetData
  let sizeClass: WidgetSizeClass
  /// What a tap does: run the primary action here, or open the app.
  let tap: WidgetTapPlan
  /// The key the calendar's arrows keep their offset under.
  let offsetKey: String
  /// With no design: there is none to pick (the empty state says to create one in the app), not "pick one".
  let asksToCreate: Bool
  /// Where a calendar widget's tap lands in the Calendar app (`day:` / `event:`); nil for every other design.
  let calendarTarget: String?
  /// What a system widget draws from; nil for every other design.
  let system: DesignSystemState?
  /// When the events the lock screen lists next start or end today.
  let boundaries: [Date]

  init(
    date: Date, design: WidgetDesign?, data: WidgetData = WidgetData(), sizeClass: WidgetSizeClass = .small,
    tap: WidgetTapPlan = .open, offsetKey: String = "", asksToCreate: Bool = false, calendarTarget: String? = nil,
    system: DesignSystemState? = nil, boundaries: [Date] = []
  ) {
    self.boundaries = boundaries
    self.system = system
    self.calendarTarget = calendarTarget
    self.asksToCreate = asksToCreate
    self.date = date
    self.design = design
    self.data = data
    self.sizeClass = sizeClass
    self.tap = tap
    self.offsetKey = offsetKey
  }
}

/// The hub credential a widget reads with: the slot the app wrote the designs for (and never another hub's when that
/// one has none usable), else, for an unstamped list, the first usable one. Read only. A refused credential is acted on like the other extensions do (the slot, never the app's session).
enum DesignHub {
  struct Access {
    let credentials: ApiCredentials
    let onRefused: CredentialRefusedHandler
    /// The credential slot (the hub) the credentials belong to: what a stamped command or a cached list must match.
    let slot: String
  }

  /// The widget's own line in the shared log ring (planning#1364): reasons and classes, never a host, a token or a name.
  static let log = PushKitLog(subsystem: Bundle.main.bundleIdentifier ?? "push-kit", category: "widget", source: "nce")

  /// The credential of one widget's own server (planning#1391): the slot it was configured with, else the one the app is on.
  /// A server that has no usable credential any more reads nothing, never the active server.
  static func access(server: String?, trace: String? = nil) -> Access? {
    access(preferredSlot: WidgetServer.preferredSlot(picked: server, active: WidgetDesignStore.appGroup()?.load().slot), trace: trace)
  }

  /// The servers a widget can be bound to: the ones with a usable credential, the active one first.
  static func servers() -> [WidgetServerOption] {
    guard let config = try? PushKitConfig.load() else { return [] }
    let slots = PushKeyIndex(config: config, store: KeychainSecretStore(config: config)).slots()
    return WidgetServer.options(
      slots: slots, active: WidgetDesignStore.appGroup()?.load().slot,
      read: { ApiCredentials.stored(config: config, slot: $0) }, now: Date())
  }

  /// `trace`: a label that makes this call log how it resolved (the slot kind asked for, the slot found, why none).
  static func access(preferredSlot: String?, trace: String? = nil) -> Access? {
    let asked = preferredSlot.map { $0 == PushSlot.legacy.id ? "legacy" : "hub" } ?? "unstamped"
    guard let config = try? PushKitConfig.load() else {
      if let trace { log.warning("\(trace) access", ["preferred": asked, "result": "no-config"]); log.flush() }
      return nil
    }
    let slots = PushKeyIndex(config: config, store: KeychainSecretStore(config: config)).slots()
    let preferred = preferredSlot.map { PushSlot(id: $0) }
    let read: (PushSlot) -> ApiCredentials? = { ApiCredentials.stored(config: config, slot: $0) }
    guard let pick = WidgetCredentialPick.pick(preferred: preferred, slots: slots, read: read, now: Date()) else {
      if let trace {
        let reason = WidgetCredentialPick.missReason(preferred: preferred, slots: slots, read: read, now: Date())
        log.warning("\(trace) access", ["preferred": asked, "result": "nil", "reason": reason, "slots": slots.count])
        log.flush()
      }
      return nil
    }
    if let trace {
      log.info(
        "\(trace) access",
        ["preferred": asked, "used": pick.slot.isLegacy ? "legacy" : "hub", "endpoint": EndpointClass.of(pick.credentials.endpoint)])
      log.flush()
    }
    return Access(
      credentials: pick.credentials, onRefused: RegistrationStore(config: config, slot: pick.slot).credentialRefused(), slot: pick.slot.id)
  }
}

/// The calendar half of a design: the offset the arrows keep, the periods to read and the snapshot a calendar source draws.
enum DesignCalendar {
  static func offsetKey(_ designId: String) -> String { "design:" + designId }

  static func size(_ sizeClass: WidgetSizeClass) -> CalendarSize {
    switch sizeClass {
    case .m, .medium: return .medium
    case .l, .large: return .large
    default: return .small
    }
  }

  static func isLockScreen(_ sizeClass: WidgetSizeClass) -> Bool {
    switch sizeClass {
    case .accessoryCircular, .accessoryRectangular, .accessoryInline, .accessoryCorner: return true
    default: return false
    }
  }

  static func config(_ options: WidgetCalendarOptions) -> CalendarWidgetConfig {
    CalendarWidgetConfig.options(options)
  }

  static func calendar(_ options: WidgetCalendarOptions) -> Calendar {
    CalendarPeriods.calendar(base: .current, firstWeekday: options.firstWeekday, locale: .current)
  }

  static func kind(_ options: WidgetCalendarOptions, sizeClass: WidgetSizeClass) -> CalendarViewKind {
    isLockScreen(sizeClass) ? .agenda : size(sizeClass).effective(options.view)
  }
}

/// What a refresh read once; the entries (the current period and the one the offset lapses into) are drawn from it.
struct DesignLoaded {
  var data: WidgetData
  var loads: [String: CalendarLoad] = [:]
  var phoneStatus: PhoneCalendarAccess = .denied
  /// The forecast of the home, for a month. A person with no access to it gets a calendar without weather, and no error.
  var weather: WeatherForecast?
}

struct DesignProvider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> DesignEntry {
    DesignEntry(date: Date(), design: nil)
  }

  func snapshot(for configuration: DesignWidgetIntent, in context: Context) async -> DesignEntry {
    await timeline(for: configuration, in: context).entries[0]
  }

  func timeline(for configuration: DesignWidgetIntent, in context: Context) async -> Timeline<DesignEntry> {
    let sizeClass = DesignTimeline.sizeClass(context.family)
    let pick = WidgetDesignSlot.resolve(
      read: WidgetDesignStore.appGroup()?.read(), picks: configuration.picks, family: sizeClass)
    guard case .picked(let design) = pick else {
      DesignHub.log.warning("design widget placeholder", ["reason": pick.reason])
      DesignHub.log.flush()
      return DesignTimeline.empty(sizeClass, asksToCreate: pick.asksToCreate)
    }
    return await DesignTimeline.build(design, offsetKey: DesignCalendar.offsetKey(design.id), family: context.family, gallery: context.isPreview)
  }
}

/// What both widgets that draw a design (the design widget and the calendar widget) read and how they build their
/// entries: one pipeline, so a calendar is drawn by the same interpreter whichever widget hosts it.
enum DesignTimeline {
  /// How often the values are read again. The system decides the real cadence; this is the earliest it is asked for.
  static let refreshInterval: TimeInterval = 15 * 60
  /// The starts and ends of today's events the lock screen follows by itself.
  static let maxBoundaries = 8

  static func empty(_ sizeClass: WidgetSizeClass, asksToCreate: Bool = false) -> Timeline<DesignEntry> {
    let now = Date()
    return Timeline(entries: [DesignEntry(date: now, design: nil, sizeClass: sizeClass, asksToCreate: asksToCreate)], policy: .after(now.addingTimeInterval(refreshInterval)))
  }

  /// `offsetKey`: where the calendar arrows of this widget keep their offset. `gallery`: drawn for the widget gallery, so
  /// nobody has added it.
  static func build(_ design: WidgetDesign, offsetKey: String, family: WidgetFamily, gallery: Bool) async -> Timeline<DesignEntry> {
    if design.isSystem { return await DesignSystem.timeline(design, family: family) }
    let now = Date()
    let sizeClass = Self.sizeClass(family)
    // No credential is every value missing (the renderer's own empty state), never a made-up number.
    let access = DesignHub.access(preferredSlot: WidgetDesignStore.appGroup()?.load().slot)
    let tap = await tapPlan(design, access: access)

    var loaded = await read(design, access: access, sizeClass: sizeClass, now: now)
    let calendars = design.sources.filter { $0.kind == .calendar }
    var expiry: Date?
    var offset = 0
    var afterTap = false
    if let options = calendars.first?.calendar {
      if !gallery { markCalendarPlaced() }
      let calendar = DesignCalendar.calendar(options)
      let lock = DesignCalendar.isLockScreen(sizeClass)
      let state = lock ? nil : offsets()?.effective(for: offsetKey, now: now, calendar: calendar)
      offset = state?.offset ?? 0
      afterTap = state?.isTapReload(at: now) ?? false
      if offset != 0, let state, state.expiry(calendar: calendar) > now { expiry = state.expiry(calendar: calendar) }
      loaded = await readCalendars(design, loaded: loaded, sizeClass: sizeClass, offset: offset, now: now, mode: afterTap ? .afterTap : .regular)
    }
    var entries = [entry(design, loaded: loaded, sizeClass: sizeClass, offset: offset, now: now, tap: tap, offsetKey: offsetKey)]
    // The widget snaps back to the current period by itself when the offset lapses.
    if let expiry {
      entries.append(entry(design, loaded: loaded, sizeClass: sizeClass, offset: 0, now: expiry, tap: tap, offsetKey: offsetKey))
    }
    // The lock screen says "now" and drops what ended without waiting for the next read.
    if DesignCalendar.isLockScreen(sizeClass) {
      entries += entries[0].boundaries.map {
        entry(design, loaded: loaded, sizeClass: sizeClass, offset: 0, now: $0, tap: tap, offsetKey: offsetKey)
      }
    }
    var next = now.addingTimeInterval(refreshInterval)
    if let options = calendars.first?.calendar {
      let calendar = DesignCalendar.calendar(options)
      if let midnight = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: now)) { next = min(next, midnight) }
    }
    // A period drawn from an old cache (or a neighbour left unread) after an arrow tap is read by this reload, past the tap
    // window so it is a regular, fresh one. Nothing runs after the timeline is returned: this is the refresh. WidgetKit
    // may serve it later than asked (the reload budget is the system's).
    next = CalendarOffsetState.nextReload(regular: next, now: now, refreshPending: loaded.loads.values.contains(where: \.refreshPending))
    return Timeline(entries: entries, policy: .after(next))
  }

  /// A calendar widget that was added is what makes the app ask for the phone's calendars, once. A look at the gallery is not.
  static func markCalendarPlaced() {
    if let config = try? PushKitConfig.load() { CalendarAccessAsk(config: config)?.markWidgetPlaced() }
  }

  // MARK: Reading

  /// The value sources, the camera pictures and the tile collections: everything that does not depend on the offset.
  private static func read(_ design: WidgetDesign, access: DesignHub.Access?, sizeClass: WidgetSizeClass, now: Date) async -> DesignLoaded {
    let source = HubWidgetValueSource(credentials: access?.credentials, onCredentialRefused: access?.onRefused)
    // A camera snapshot reads its picture with the same credential, at the width the size needs (cache-only).
    let snapshots = HubWidgetSnapshotSource(credentials: access?.credentials, onCredentialRefused: access?.onRefused)
    var data = await WidgetData.read(design, values: source, snapshots: snapshots, width: WidgetSnapshotWire.width(for: sizeClass))
    // Every command this read produces names the hub it came from, so a tap under another hub is refused.
    data = data.stamped(slot: access?.slot)
    let tileSource = HubWidgetTilesSource(credentials: access?.credentials)
    for entry in design.sources where entry.kind == .deviceTiles || entry.kind == .running {
      let tiles = await tileSource.tiles(deviceIds: entry.deviceIds ?? [])
      data = data.with(tilesFor: entry, tiles: tiles, now: now, slot: access?.slot)
    }
    return DesignLoaded(data: data)
  }

  /// The hub's and the phone's events for the periods a calendar source draws (the period shown and its neighbours, and
  /// the current one the widget snaps back to).
  private static func readCalendars(
    _ design: WidgetDesign, loaded: DesignLoaded, sizeClass: WidgetSizeClass, offset: Int, now: Date, mode: CalendarReadMode
  ) async -> DesignLoaded {
    var next = loaded
    next.phoneStatus = PhoneCalendars.status()
    let store = CalendarStore.appGroup()
    let access = DesignHub.access(preferredSlot: store?.load().slot)
    let drawsSky = design.sources.contains { $0.calendar.map { DesignCalendar.kind($0, sizeClass: sizeClass) == .month } ?? false }
    async let weather = drawsSky ? DesignWeather.read(cachedOnly: mode == .afterTap, now: now).forecast : nil
    for source in design.sources where source.kind == .calendar {
      guard let options = source.calendar else { continue }
      let calendar = DesignCalendar.calendar(options)
      let kind = DesignCalendar.kind(options, sizeClass: sizeClass)
      let shown = CalendarPeriods.period(kind: kind, now: now, offset: offset, calendar: calendar)
      // The neighbours ahead, and the current period the widget snaps back to.
      var others = CalendarPeriods.readAhead(kind: kind, now: now, offset: offset, calendar: calendar)
      if offset != 0 { others.append(CalendarPeriods.period(kind: kind, now: now, offset: 0, calendar: calendar)) }
      var seen = Set([shown.rangeKey])
      others = others.filter { seen.insert($0.rangeKey).inserted }
      let hub = access.map { HubCalendarSource(credentials: $0.credentials, calendar: calendar, onCredentialRefused: $0.onRefused) }
      let load = await CalendarLoader.load(shown: shown, others: others, mode: mode, hub: hub, store: store, now: now)
      next.loads[source.key] = load
      DesignHub.log.info(
        "design widget calendar read",
        [
          "ms": load.stats.milliseconds, "cache": load.stats.cache, "hub": load.stats.hub, "missing": load.stats.missing,
          "afterTap": mode == .afterTap, "pending": load.refreshPending,
        ])
      DesignHub.log.flush()
    }
    next.weather = await weather
    return next
  }

  // MARK: Entry

  static func entry(
    _ design: WidgetDesign, loaded: DesignLoaded, sizeClass: WidgetSizeClass, offset: Int, now: Date, tap: WidgetTapPlan,
    offsetKey: String
  ) -> DesignEntry {
    var data = loaded.data
    var calendarTarget: String?
    var boundaries: [Date] = []
    let locale = Locale.current
    let lock = DesignCalendar.isLockScreen(sizeClass)
    for source in design.sources where source.kind == .calendar {
      guard let options = source.calendar, let load = loaded.loads[source.key] else { continue }
      let config = DesignCalendar.config(options)
      let calendar = DesignCalendar.calendar(options)
      let size = DesignCalendar.size(sizeClass)
      let kind = DesignCalendar.kind(options, sizeClass: sizeClass)
      let period = CalendarPeriods.period(kind: kind, now: now, offset: lock ? 0 : offset, calendar: calendar)
      let phoneRead = CalendarAccessAsk.readsPhone(loaded.phoneStatus)
      let phone = config.phoneEvents(phoneRead: phoneRead) { PhoneCalendars.events(range: period.range, calendarIds: $0) }
      let snapshot =
        lock
        ? CalendarSnapshot.lockScreen(config: config, now: now, calendar: calendar, locale: locale, load: load, phone: phone, phoneRead: phoneRead)
        : CalendarSnapshot.make(config: config, size: size, offset: offset, now: now, calendar: calendar, locale: locale, load: load, phone: phone, phoneRead: phoneRead)
      data = data.with(
        calendar: source.key, snapshot: snapshot, options: options, weather: loaded.weather, now: now, calendar: calendar, locale: locale)
      if lock, boundaries.isEmpty {
        boundaries = CalendarLayout.boundaries(snapshot.events, now: now, calendar: calendar, limit: maxBoundaries)
      }
      if calendarTarget == nil { calendarTarget = landingTarget(snapshot, lock: lock, now: now, calendar: calendar) }
    }
    return DesignEntry(date: now, design: design, data: data, sizeClass: sizeClass, tap: tap, offsetKey: offsetKey, calendarTarget: calendarTarget, boundaries: boundaries)
  }

  /// What a calendar tap opens: on the lock screen the next event of the hub (the one the widget lists first), else the
  /// day shown (today, or the first day of the period the arrows moved to).
  private static func landingTarget(_ snapshot: CalendarSnapshot, lock: Bool, now: Date, calendar: Calendar) -> String {
    if lock, let first = snapshot.upcoming.first, let target = WidgetDeepLink.eventTarget(first) { return target }
    return WidgetDeepLink.dayTarget(snapshot.offCurrent ? snapshot.period.focusStart : now, calendar: calendar)
  }

  static func sizeClass(_ family: WidgetFamily) -> WidgetSizeClass {
    switch family {
    case .systemMedium: return .medium
    case .systemLarge, .systemExtraLarge: return .large
    case .accessoryCircular: return .accessoryCircular
    case .accessoryRectangular: return .accessoryRectangular
    case .accessoryInline: return .accessoryInline
    default: return .small
    }
  }

  static func offsets() -> CalendarOffsetStore? {
    (try? PushKitConfig.load()).flatMap { CalendarOffsetStore(config: $0) }
  }

  /// Only a primary-action design looks at the device's tile: a plain device runs from the widget, a lock, gate, garage
  /// or alarm (a tile the hub guards) and a tile that cannot be read open the app.
  private static func tapPlan(_ design: WidgetDesign, access: DesignHub.Access?) async -> WidgetTapPlan {
    guard design.tap == .primaryAction, let access, let id = design.primaryDeviceId, id > 0 else { return .open }
    let tile = await WidgetPrimaryAction.tile(deviceId: id, credentials: access.credentials, http: URLSessionHTTP())
    return WidgetTapPlan.resolve(design: design, tile: tile)
  }
}

// MARK: The arrows

/// The calendar's chevrons and "Today": move the widget one period, or back to the current one. The offset is kept per
/// design in the App Group and lapses five minutes after the last tap and at midnight (`CalendarOffsetState`).
struct MoveCalendarIntent: AppIntent {
  static let title: LocalizedStringResource = "Move the calendar"

  @Parameter(title: "Calendar widget") var configKey: String
  @Parameter(title: "Move the calendar") var delta: Int
  @Parameter(title: "Today") var today: Bool

  init() {}

  init(configKey: String, delta: Int, today: Bool) {
    self.configKey = configKey
    self.delta = delta
    self.today = today
  }

  func perform() async throws -> some IntentResult {
    if let config = try? PushKitConfig.load(), let store = CalendarOffsetStore(config: config) {
      store.apply(key: configKey, delta: today ? nil : delta, now: Date(), calendar: .current)
    }
    CalendarStore.widgetKinds.forEach { WidgetCenter.shared.reloadTimelines(ofKind: $0) }
    return .result()
  }
}

/// Runs the primary action of the widget's device. Reads the tile again and runs only what a widget may: see
/// `WidgetTapPlan`. A LOCK or an ALARM never reaches here (the entry's tap is `.open` and the widget URL opens the
/// device page), because a widget cannot confirm; the check in `WidgetPrimaryAction.run` is the second line.
struct RunPrimaryActionIntent: AppIntent {
  static let title: LocalizedStringResource = "Run the widget action"

  @Parameter(title: "Device") var deviceId: Int

  init() {}

  init(deviceId: Int) { self.deviceId = deviceId }

  func perform() async throws -> some IntentResult {
    let list = WidgetDesignStore.appGroup()?.load()
    // A list stamped for a hub runs only with that hub's credential; without one nothing runs (no other hub's).
    let outcome: WidgetPrimaryAction.Outcome
    if let access = DesignHub.access(preferredSlot: list?.slot) {
      outcome = await WidgetPrimaryAction.run(deviceId: deviceId, credentials: access.credentials, http: URLSessionHTTP())
    } else {
      outcome = .unavailable
    }
    // Kept for the app's diagnostics: a tap that did nothing says why.
    if let config = try? PushKitConfig.load(), let flag = WidgetActionOutcomeFlag(config: config) {
      flag.set(outcome.flag.outcome, reason: outcome.flag.reason)
    }
    WidgetCenter.shared.reloadTimelines(ofKind: DominevoDesignWidget.kind)
    return .result()
  }
}

// MARK: View

/// What a device button does in a widget: run its command through the existing intent, or open the device's page (with the word of
/// the confirmation it asks first). A button with no command is drawn, never tappable, and said once per `owner`.
enum DeviceButton {
  /// The app's URL scheme, as the plugin wrote it.
  static var scheme: String { Bundle.main.object(forInfoDictionaryKey: WidgetDeepLink.schemeKey) as? String ?? "" }

  static func wrap(_ asked: WidgetAction, _ command: WidgetCommand?, _ child: AnyView, owner: String) -> AnyView {
    let action = WidgetDeepLink.effectiveAction(asked, command)
    guard let command else { return inert(action, child, owner: owner) }
    switch action {
    case .deviceRun:
      // The pending look of THIS button only. `invalidatableContent` would dim every button carrying it while any intent
      // runs; a `Toggle(isOn:intent:)` is pre-rendered by WidgetKit in both values and flips only the tapped one the
      // moment it is pressed. `isOn` says only "this command is in flight" (the widget knows no state to show here), so the
      // on-drawing is only ever the wait, and `PendingButtonStyle` draws it as the button dimmed. The new state comes from the
      // hub alone: a command always reloads the timelines when it ends. iOS runs the commands of several buttons at once, so
      // that reload may come while ANOTHER button's command is still running: that button is redrawn on, still waiting, and
      // only its own command's reload draws it off (planning#1819). A guarded command is the other intent TYPE: its static
      // policy makes iOS ask for an unlocked phone.
      let waiting = command.json.map(WidgetCommandsInFlight.process.contains) ?? false
      if command.guarded { return pending(RunGuardedTileCommandIntent(command: command), child, waiting: waiting) }
      return pending(RunTileCommandIntent(command: command), child, waiting: waiting)
    case .deviceOpen:
      guard let url = WidgetDeepLink.url(for: command, scheme: scheme) else { return inert(action, child, owner: owner) }
      return AnyView(Link(destination: url) { child })
    case .deviceRemote:
      guard let url = WidgetDeepLink.url(forRemoteOf: command, scheme: scheme) else { return inert(action, child, owner: owner) }
      return AnyView(Link(destination: url) { child })
    default: return child
    }
  }

  private static func pending(_ intent: some AppIntent, _ child: AnyView, waiting: Bool) -> AnyView {
    AnyView(Toggle(isOn: waiting, intent: intent) { child }.toggleStyle(PendingButtonStyle()))
  }

  private static func inert(_ action: WidgetAction, _ child: AnyView, owner: String) -> AnyView {
    WidgetNotices.deviceButtonUnbound(designId: owner, action: action, log: DesignHub.log)
    return child
  }
}

/// A device button as a toggle whose "on" drawing is the wait for the hub: the same content, dimmed. It reads as a button
/// (never as a switch with a value) and keeps the label the content already carries.
struct PendingButtonStyle: ToggleStyle {
  /// How much of the button is left while its command is in flight.
  static let pendingOpacity: Double = 0.4

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .opacity(configuration.isOn ? Self.pendingOpacity : 1)
      .accessibilityAddTraits(.isButton)
      .accessibilityRemoveTraits(.isToggle)
  }
}

struct DesignEntryView: View {
  @Environment(\.widgetFamily) private var family
  @Environment(\.colorScheme) private var colorScheme
  let entry: DesignEntry
  /// What the design is inset by. The Devices widgets disable the system content margin and draw a smaller one of their own.
  var inset: CGFloat = 2

  var body: some View {
    Group {
      if let design = entry.design, let system = entry.system {
        DesignSystemView(design: design, state: system, date: entry.date, sizeClass: entry.sizeClass)
      } else if let design = entry.design {
        let interpreter = WidgetInterpreter(design: design, data: entry.data)
        let draw = interpreter.draw(entry.sizeClass)
        let accessory = DesignCalendar.isLockScreen(entry.sizeClass)
        let links = WidgetDeepLink.regionLinksAllowed(entry.sizeClass)
        tapTarget(
          design,
          content: WidgetDrawView(
            draw: draw, action: arrow, landing: links ? landing : nil, dimsWhileBusy: !accessory && WidgetPendingLook.calendarContentMayDim(design)
          ).padding(accessory ? 0 : inset))
          .containerBackground(for: .widget) {
            WidgetBackdrop.view(interpreter: interpreter, draw: draw, scheme: colorScheme, accessory: accessory, sizeClass: entry.sizeClass)
          }
      } else {
        Text(entry.asksToCreate ? WidgetText.createInApp() : WidgetText.pickDesign())
          .font(.footnote)
          .containerBackground(.fill.tertiary, for: .widget)
      }
    }
  }

  /// The calendar's chevrons and "Today": each moves the offset this entry keeps.
  private func arrow(_ action: WidgetAction, _ command: WidgetCommand?, _ child: AnyView) -> AnyView {
    let intent: MoveCalendarIntent
    switch action {
    case .calendarPrevious: intent = MoveCalendarIntent(configKey: entry.offsetKey, delta: -1, today: false)
    case .calendarNext: intent = MoveCalendarIntent(configKey: entry.offsetKey, delta: 1, today: false)
    case .calendarToday: intent = MoveCalendarIntent(configKey: entry.offsetKey, delta: 0, today: true)
    case .deviceRun, .deviceOpen, .deviceRemote: return DeviceButton.wrap(action, command, child, owner: entry.design?.id ?? "none")
    }
    // The tapped arrow dims at once: the same pre-rendered pending look a device button has, on this control only.
    return AnyView(Toggle(isOn: false, intent: intent) { child }.toggleStyle(PendingButtonStyle()))
  }

  /// The URL of a calendar box's target, on the widget's own sizes that can have a link.
  private func landing(_ target: String) -> URL? {
    let scheme = Bundle.main.object(forInfoDictionaryKey: WidgetDeepLink.schemeKey) as? String ?? ""
    return WidgetDeepLink.url(forLanding: WidgetDeepLink.calendarAppId, target: target, scheme: scheme)
  }

  /// The tap: an App Intent button for a primary action a widget may run, the widget URL otherwise (which opens the
  /// device, the camera or the home).
  @ViewBuilder
  private func tapTarget(_ design: WidgetDesign, content: some View) -> some View {
    if case .run(let deviceId) = entry.tap {
      Button(intent: RunPrimaryActionIntent(deviceId: deviceId)) { content }.buttonStyle(.plain).invalidatableContent()
    } else {
      content.widgetURL(Self.link(design, calendarTarget: entry.calendarTarget))
    }
  }

  static func link(_ design: WidgetDesign, calendarTarget: String? = nil) -> URL? {
    let scheme = Bundle.main.object(forInfoDictionaryKey: WidgetDeepLink.schemeKey) as? String ?? ""
    if design.tap == .openApp, let calendarTarget {
      return WidgetDeepLink.url(forLanding: WidgetDeepLink.calendarAppId, target: calendarTarget, scheme: scheme)
    }
    return WidgetDeepLink.url(for: design, scheme: scheme)
  }
}

struct DominevoDesignWidget: Widget {
  nonisolated static let kind = "DominevoDesign"

  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: Self.kind, intent: DesignWidgetIntent.self, provider: DesignProvider()) {
      DesignEntryView(entry: $0)
    }
    .configurationDisplayName("Dominevo widget")
    .description("A widget you designed in the app.")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryCircular, .accessoryRectangular, .accessoryInline])
    .reloadedByPush()
  }
}
