import AppIntents
import SwiftUI
import WidgetKit

/// The design widget (planning#1353): the operator composes a design in the app, adds this widget and picks the design.
/// One renderer (`WidgetDesignView`) draws every template in every family.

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
}

enum DesignList {
  /// The designs the app wrote. A store that cannot be opened is an empty list, never made-up designs.
  static func current() -> [WidgetDesign] { WidgetDesignStore.appGroup()?.load().designs ?? [] }
}

struct DesignQuery: EntityQuery {
  /// A configured design keeps its pick whether or not the list still holds it (the entry then asks to pick again).
  func entities(for identifiers: [String]) async throws -> [DesignEntity] {
    DesignList.current().filter { identifiers.contains($0.id) }.map(DesignEntity.init)
  }

  func suggestedEntities() async throws -> [DesignEntity] {
    DesignList.current().map(DesignEntity.init)
  }
}

struct DesignWidgetIntent: WidgetConfigurationIntent {
  static let title: LocalizedStringResource = "Widget design"
  static let description = IntentDescription("A widget you designed in the app.")

  @Parameter(title: "Design") var design: DesignEntity?

  init() {}
}

// MARK: Timeline

struct DesignEntry: TimelineEntry {
  let date: Date
  /// nil: no design picked yet, or the picked one is gone.
  let design: WidgetDesign?
  let values: WidgetDesignValues
}

struct DesignProvider: AppIntentTimelineProvider {
  /// How often the values are read again. The system decides the real cadence; this is the earliest it is asked for.
  static let refreshInterval: TimeInterval = 15 * 60

  /// No hub read exists yet (`deviceTiles.readValues`): every value draws as "—".
  // TODO(planning#1353): replace with the hub client behind `WidgetValueSource`.
  private let source: WidgetValueSource = UnavailableWidgetValueSource()

  func placeholder(in context: Context) -> DesignEntry {
    DesignEntry(date: Date(), design: nil, values: WidgetDesignValues())
  }

  func snapshot(for configuration: DesignWidgetIntent, in context: Context) async -> DesignEntry {
    await entry(for: configuration)
  }

  func timeline(for configuration: DesignWidgetIntent, in context: Context) async -> Timeline<DesignEntry> {
    let entry = await entry(for: configuration)
    return Timeline(entries: [entry], policy: .after(Date().addingTimeInterval(Self.refreshInterval)))
  }

  func recommendations() -> [AppIntentRecommendation<DesignWidgetIntent>] {
    DesignList.current().map { design in
      let intent = DesignWidgetIntent()
      intent.design = DesignEntity(design)
      return AppIntentRecommendation(intent: intent, description: Text(design.name))
    }
  }

  private func entry(for configuration: DesignWidgetIntent) async -> DesignEntry {
    guard let id = configuration.design?.id else { return DesignEntry(date: Date(), design: nil, values: WidgetDesignValues()) }
    guard let design = DesignList.current().first(where: { $0.id == id }) else {
      return DesignEntry(date: Date(), design: nil, values: WidgetDesignValues())
    }
    return DesignEntry(date: Date(), design: design, values: await WidgetDesignValues.read(design, from: source))
  }
}

// MARK: View

struct DesignEntryView: View {
  @Environment(\.widgetFamily) private var family
  @Environment(\.colorScheme) private var colorScheme
  let entry: DesignEntry

  var body: some View {
    Group {
      if let design = entry.design {
        let content = WidgetContent.make(design: design, values: entry.values)
        WidgetDesignView(design: design, values: entry.values, family: family)
          .widgetURL(Self.link(design))
          .containerBackground(for: .widget) {
            if family == .systemSmall {
              WidgetDesignView.containerColor(content: content, scheme: colorScheme)
            } else {
              Color.clear
            }
          }
      } else {
        Text(WidgetText.pickDesign())
          .font(.footnote)
          .containerBackground(.fill.tertiary, for: .widget)
      }
    }
  }

  /// The tap. A primary action runs nothing from a widget yet: it opens the device like `openDevice`.
  // TODO(planning#1353): primaryAction runs through an App Intent button with a confirmation for locks and alarms.
  static func link(_ design: WidgetDesign) -> URL? {
    let scheme = Bundle.main.object(forInfoDictionaryKey: WidgetDeepLink.schemeKey) as? String ?? ""
    return WidgetDeepLink.url(for: design, scheme: scheme)
  }
}

struct DominevoDesignWidget: Widget {
  static let kind = "DominevoDesign"

  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: Self.kind, intent: DesignWidgetIntent.self, provider: DesignProvider()) {
      DesignEntryView(entry: $0)
    }
    .configurationDisplayName("Dominevo widget")
    .description("A widget you designed in the app.")
    .supportedFamilies([.systemSmall, .accessoryCircular, .accessoryRectangular, .accessoryInline])
  }
}
