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
}

enum WatchDesigns {
  static func read() -> WidgetDesignRead? { WidgetDesignStore.appGroup()?.read() }

  /// Every design the phone sent that some face family can draw.
  static func all() -> [WidgetDesign] { (read()?.list?.designs ?? []).filter { $0.place == .watch } }
}

struct WatchDesignQuery: EntityQuery {
  /// A configured design keeps its pick whether or not the list still holds it (the entry then asks to pick again).
  func entities(for identifiers: [String]) async throws -> [WatchDesignEntity] {
    WatchDesigns.all().filter { identifiers.contains($0.id) }.map(WatchDesignEntity.init)
  }

  /// The family being edited is not known here, so every synced design is offered; the timeline draws the pick only in a
  /// family it offers, and an unpicked complication takes the first design that fits its family.
  func suggestedEntities() async throws -> [WatchDesignEntity] { WatchDesigns.all().map(WatchDesignEntity.init) }
}

struct WatchDesignIntent: WidgetConfigurationIntent {
  static let title: LocalizedStringResource = "Widget design"
  static let description = IntentDescription("A widget you designed in the app.")

  @Parameter(title: "Design") var design: WatchDesignEntity?

  init() {}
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
    let pick = WatchDesignList.resolve(read: WatchDesigns.read(), pickedId: configuration.design?.id, family: sizeClass)
    var entry = DesignComplicationEntry(date: now, design: nil, data: WidgetData(), sizeClass: sizeClass, asksToCreate: pick.asksToCreate)
    if case .picked(let design) = pick {
      entry = DesignComplicationEntry(
        date: now, design: design, data: await read(design, sizeClass: sizeClass, now: now), sizeClass: sizeClass, asksToCreate: false)
    }
    return Timeline(entries: [entry], policy: .after(now.addingTimeInterval(Self.refreshInterval)))
  }

  /// One gallery suggestion per synced design (watchOS asks for them; the family is not known here either).
  func recommendations() -> [AppIntentRecommendation<WatchDesignIntent>] {
    WatchDesigns.all().map { design in
      let intent = WatchDesignIntent()
      intent.design = WatchDesignEntity(design)
      return AppIntentRecommendation(intent: intent, description: Text(design.name))
    }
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
      if let design = entry.design, entry.sizeClass == .accessoryCorner,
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
