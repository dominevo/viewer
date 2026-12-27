import AppIntents
import SwiftUI
import WidgetKit

/// The watch complication that draws a design made in the app (planning#1410). The phone queues the designs a face can
/// draw (`WatchDesignList`), the watch app stores them in its container, and this widget draws the picked one with the
/// same engine the phone's design widget uses (`WidgetInterpreter` into `WidgetDrawView`), reading the values with the
/// watch's own paired credential. A complication carries one URL and runs nothing: see `WatchDesignList.tapTarget`.

// MARK: Intent

// App Intents titles are read at BUILD time, so each one is a string literal: the English text of its
// `native.watch.complication.*` key, translated through this widget's Localizable.strings (the push-kit plugin writes it
// from the locale catalogs; a spec checks every literal is in the table).

struct WatchDesignEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Widget design"
  static var defaultQuery = WatchDesignQuery()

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

enum WatchDesigns {
  static func read() -> WidgetDesignRead? { WidgetDesignStore.appGroup()?.read() }

  /// Every design the phone sent that some face family can draw.
  static func all() -> [WidgetDesign] { (read()?.list?.designs ?? []).filter { $0.place == .watch } }
}

struct WatchDesignQuery: EntityQuery {
  /// A configured design keeps its pick whether or not the list still holds it (the entry then asks to pick again).
  func entities(for identifiers: [String]) async throws -> [WatchDesignEntity] {
    let designs = WatchDesigns.all()
    return identifiers.map { id in designs.first { $0.id == id }.map(WatchDesignEntity.init) ?? WatchDesignEntity(missing: id) }
  }

  /// Every synced design: no editor shows this list, each slot has its own (`WatchDesignSlotQuery`).
  func suggestedEntities() async throws -> [WatchDesignEntity] { WatchDesigns.all().map(WatchDesignEntity.init) }
}

/// The designs of one slot of a face. A query is never told the family being edited, so each family has its own parameter with
/// its own query, and the editor shows the one of the slot it edits (`parameterSummary`).
protocol WatchDesignSlotQuery: EntityQuery where Entity == WatchDesignEntity {
  static var slot: WidgetSizeClass { get }
}

extension WatchDesignSlotQuery {
  func entities(for identifiers: [String]) async throws -> [WatchDesignEntity] {
    try await WatchDesignQuery().entities(for: identifiers)
  }

  func suggestedEntities() async throws -> [WatchDesignEntity] {
    WatchDesignList.fitting(WatchDesigns.all(), family: Self.slot).map(WatchDesignEntity.init)
  }
}

struct WatchDesignCircularQuery: WatchDesignSlotQuery {
  static let slot = WidgetSizeClass.accessoryCircular
}

struct WatchDesignRectangularQuery: WatchDesignSlotQuery {
  static let slot = WidgetSizeClass.accessoryRectangular
}

struct WatchDesignInlineQuery: WatchDesignSlotQuery {
  static let slot = WidgetSizeClass.accessoryInline
}

struct WatchDesignCornerQuery: WatchDesignSlotQuery {
  static let slot = WidgetSizeClass.accessoryCorner
}

struct WatchDesignIntent: WidgetConfigurationIntent {
  static let title: LocalizedStringResource = "Widget design"
  static let description = IntentDescription("A widget you designed in the app.")

  /// The pick of the gallery's suggestions, and of a complication placed before each slot had its own list: it keeps drawing
  /// until another is chosen.
  @Parameter(title: "Design") var design: WatchDesignEntity?
  @Parameter(title: "Design", query: WatchDesignCircularQuery()) var circular: WatchDesignEntity?
  @Parameter(title: "Design", query: WatchDesignRectangularQuery()) var rectangular: WatchDesignEntity?
  @Parameter(title: "Design", query: WatchDesignInlineQuery()) var inline: WatchDesignEntity?
  @Parameter(title: "Design", query: WatchDesignCornerQuery()) var corner: WatchDesignEntity?

  static var parameterSummary: some ParameterSummary {
    Switch(.widgetFamily) {
      Case(.accessoryCircular) { Summary { \.$circular } }
      Case(.accessoryRectangular) { Summary { \.$rectangular } }
      Case(.accessoryInline) { Summary { \.$inline } }
      Case(.accessoryCorner) { Summary { \.$corner } }
      DefaultCase { Summary { \.$design } }
    }
  }

  init() {}

  /// Every pick the configuration holds, by the family whose list it was made in.
  var picks: WidgetDesignPicks {
    WidgetDesignPicks(
      placed: design?.id, circular: circular?.id, rectangular: rectangular?.id, inline: inline?.id, corner: corner?.id)
  }
}

// MARK: Timeline

struct DesignComplicationEntry: TimelineEntry {
  let date: Date
  /// nil: no design to draw (none synced, none picked, or the pick is gone or not offered in this family).
  let design: WidgetDesign?
  let data: WidgetData
  let sizeClass: WidgetSizeClass
  /// With no design: the phone has none to send (the empty state says to create one), not "pick one".
  let asksToCreate: Bool
  /// What a system widget draws from; nil for every other design.
  var system: SystemReading?
}

enum DesignComplicationSize {
  static func sizeClass(_ family: WidgetFamily) -> WidgetSizeClass {
    switch family {
    case .accessoryCircular: return .accessoryCircular
    case .accessoryInline: return .accessoryInline
    case .accessoryCorner: return .accessoryCorner
    default: return .accessoryRectangular
    }
  }
}

struct DesignComplicationProvider: AppIntentTimelineProvider {
  /// How often the values are read again; the system decides the real cadence.
  static let refreshInterval: TimeInterval = 15 * 60

  func placeholder(in context: Context) -> DesignComplicationEntry {
    DesignComplicationEntry(
      date: Date(), design: nil, data: WidgetData(), sizeClass: DesignComplicationSize.sizeClass(context.family), asksToCreate: false)
  }

  func snapshot(for configuration: WatchDesignIntent, in context: Context) async -> DesignComplicationEntry {
    await timeline(for: configuration, in: context).entries[0]
  }

  func timeline(for configuration: WatchDesignIntent, in context: Context) async -> Timeline<DesignComplicationEntry> {
    let now = Date()
    let sizeClass = DesignComplicationSize.sizeClass(context.family)
    let pick = WatchDesignList.resolve(read: WatchDesigns.read(), picks: configuration.picks, family: sizeClass)
    var entry = DesignComplicationEntry(date: now, design: nil, data: WidgetData(), sizeClass: sizeClass, asksToCreate: pick.asksToCreate)
    if case .picked(let design) = pick, design.isSystem {
      return await systemTimeline(design, sizeClass: sizeClass, now: now)
    }
    if case .picked(let design) = pick {
      entry = DesignComplicationEntry(
        date: now, design: design, data: await read(design, sizeClass: sizeClass, now: now), sizeClass: sizeClass, asksToCreate: false)
    }
    return Timeline(entries: [entry], policy: .after(now.addingTimeInterval(Self.refreshInterval)))
  }

  /// A summary of the hub (planning#1667), read with the watch's own credential. The second entry is the same answer once it is
  /// no longer current: the face then says when it was checked, whether or not the watch reached the hub meanwhile.
  private func systemTimeline(_ design: WidgetDesign, sizeClass: WidgetSizeClass, now: Date) async -> Timeline<DesignComplicationEntry> {
    var reading = SystemReading.problem(.oldApp)
    if let view = design.systemView {
      let reader = SystemReader(credentials: WatchWidgetHub.credentials(), slot: WatchWidgetHub.record()?.systemSlot, cache: SystemCache.appGroup())
      reading = await reader.read(view, everyRow: false, locale: SystemQuery.locale(), now: now)
    }
    var dates = [now]
    if case .answer(let answer) = reading, answer.freshUntil > now { dates.append(answer.freshUntil) }
    let entries = dates.map {
      DesignComplicationEntry(date: $0, design: design, data: WidgetData(), sizeClass: sizeClass, asksToCreate: false, system: reading)
    }
    return Timeline(entries: entries, policy: .after(now.addingTimeInterval(Self.refreshInterval)))
  }

  /// The gallery asks without naming a family. From watchOS 26 an empty answer lets the person pick in the face's editor, whose
  /// list is of one slot; before it the suggestions are the only way to pick, one per synced design.
  func recommendations() -> [AppIntentRecommendation<WatchDesignIntent>] {
    WatchDesignList.recommended(WatchDesigns.all(), editable: Self.editorPicks).map { design in
      let intent = WatchDesignIntent()
      intent.design = WatchDesignEntity(design)
      return AppIntentRecommendation(intent: intent, description: Text(design.name))
    }
  }

  /// Whether the watch's own editor configures a widget.
  private static var editorPicks: Bool {
    if #available(watchOS 26, *) { return true }
    return false
  }

  /// The value sources, camera pictures and tile collections of the design, through the watch's own credential. No
  /// credential is every value missing (the renderer's own empty state), never a made-up number. Calendar sources are
  /// not read here: the calendar complications are the watch's calendar.
  private func read(_ design: WidgetDesign, sizeClass: WidgetSizeClass, now: Date) async -> WidgetData {
    let credentials = WatchWidgetHub.credentials()
    var data = await WidgetData.read(
      design, values: HubWidgetValueSource(credentials: credentials), snapshots: HubWidgetSnapshotSource(credentials: credentials),
      width: WidgetSnapshotWire.width(for: sizeClass))
    let tileSource = HubWidgetTilesSource(credentials: credentials)
    for entry in design.sources where entry.kind == .deviceTiles || entry.kind == .running {
      let tiles = await tileSource.tiles(deviceIds: entry.deviceIds ?? [])
      data = data.with(tilesFor: entry, tiles: tiles, now: now, slot: nil)
    }
    return data
  }
}

// MARK: View

struct DesignComplicationView: View {
  let entry: DesignComplicationEntry

  var body: some View {
    Group {
      if let design = entry.design, let system = entry.system {
        systemFace(design, system).widgetURL(WatchDeepLink.url(for: WatchDesignList.tapTarget(design)))
      } else if let design = entry.design, entry.sizeClass == .accessoryCorner,
        let corner = WidgetInterpreter(design: design, data: entry.data).corner()
      {
        WidgetCornerView(corner: corner, name: design.name).widgetURL(WatchDeepLink.url(for: WatchDesignList.tapTarget(design)))
      } else if let design = entry.design {
        WidgetDrawView(draw: WidgetInterpreter(design: design, data: entry.data).draw(entry.sizeClass))
          .frame(
            maxWidth: .infinity, maxHeight: .infinity, alignment: WatchDesignList.centred(entry.sizeClass) ? .center : .leading
          )
          .widgetURL(WatchDeepLink.url(for: WatchDesignList.tapTarget(design)))
      } else {
        Text(entry.asksToCreate ? WidgetText.createInApp() : WidgetText.pickDesign())
          .font(.footnote)
          .widgetURL(WatchDeepLink.url(for: .home))
      }
    }
    .containerBackground(.fill.tertiary, for: .widget)
  }

  @ViewBuilder private func systemFace(_ design: WidgetDesign, _ reading: SystemReading) -> some View {
    let faces = SystemFaces(now: entry.date)
    if entry.sizeClass == .accessoryCorner {
      WidgetCornerView(corner: faces.corner(reading, view: design.systemView), name: design.name)
    } else {
      SystemWidgetView(face: faces.face(reading, view: design.systemView, size: entry.sizeClass), size: entry.sizeClass)
    }
  }
}

struct DesignComplicationWidget: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: WatchDesignList.widgetKind, intent: WatchDesignIntent.self, provider: DesignComplicationProvider()) {
      DesignComplicationView(entry: $0)
    }
    .configurationDisplayName(WatchComplicationText.text(.designName))
    .description(WatchComplicationText.text(.designDescription))
    .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline, .accessoryCorner])
  }
}
