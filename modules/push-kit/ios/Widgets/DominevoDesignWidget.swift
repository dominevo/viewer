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
  /// What a tap does: run the primary action here, or open the app.
  let tap: WidgetTapPlan

  init(date: Date, design: WidgetDesign?, values: WidgetDesignValues, tap: WidgetTapPlan = .open) {
    self.date = date
    self.design = design
    self.values = values
    self.tap = tap
  }
}

/// The hub credential a widget reads with: the slot the app wrote the designs for (and never another hub's when that
/// one has none usable), else, for an unstamped list, the first usable one. Read only. A refused credential is acted on like the other extensions do (the slot, never the app's session).
enum DesignHub {
  struct Access {
    let credentials: ApiCredentials
    let onRefused: CredentialRefusedHandler
  }

  static func access(preferredSlot: String?) -> Access? {
    guard let config = try? PushKitConfig.load() else { return nil }
    let slots = PushKeyIndex(config: config, store: KeychainSecretStore(config: config)).slots()
    guard
      let pick = WidgetCredentialPick.pick(
        preferred: preferredSlot.map { PushSlot(id: $0) }, slots: slots,
        read: { ApiCredentials.stored(config: config, slot: $0) }, now: Date())
    else { return nil }
    return Access(credentials: pick.credentials, onRefused: RegistrationStore(config: config, slot: pick.slot).credentialRefused())
  }
}

struct DesignProvider: AppIntentTimelineProvider {
  /// How often the values are read again. The system decides the real cadence; this is the earliest it is asked for.
  static let refreshInterval: TimeInterval = 15 * 60

  func placeholder(in context: Context) -> DesignEntry {
    DesignEntry(date: Date(), design: nil, values: WidgetDesignValues())
  }

  func snapshot(for configuration: DesignWidgetIntent, in context: Context) async -> DesignEntry {
    await entry(for: configuration, family: context.family)
  }

  func timeline(for configuration: DesignWidgetIntent, in context: Context) async -> Timeline<DesignEntry> {
    let entry = await entry(for: configuration, family: context.family)
    return Timeline(entries: [entry], policy: .after(Date().addingTimeInterval(Self.refreshInterval)))
  }

  func recommendations() -> [AppIntentRecommendation<DesignWidgetIntent>] {
    DesignList.current().map { design in
      let intent = DesignWidgetIntent()
      intent.design = DesignEntity(design)
      return AppIntentRecommendation(intent: intent, description: Text(design.name))
    }
  }

  private func entry(for configuration: DesignWidgetIntent, family: WidgetFamily) async -> DesignEntry {
    guard let id = configuration.design?.id else { return DesignEntry(date: Date(), design: nil, values: WidgetDesignValues()) }
    let list = WidgetDesignStore.appGroup()?.load()
    guard let design = list?.designs.first(where: { $0.id == id }) else {
      return DesignEntry(date: Date(), design: nil, values: WidgetDesignValues())
    }
    // No credential is every value missing (the renderer's own empty state), never a made-up number.
    let access = DesignHub.access(preferredSlot: list?.slot)
    let source = HubWidgetValueSource(credentials: access?.credentials, onCredentialRefused: access?.onRefused)
    // A camera snapshot reads its picture with the same credential, at the width the family needs (cache-only).
    let snapshots = HubWidgetSnapshotSource(credentials: access?.credentials, onCredentialRefused: access?.onRefused)
    async let values = WidgetDesignValues.read(
      design, values: source, snapshots: snapshots, family: family == .systemMedium ? .medium : .small)
    async let tap = tapPlan(design, access: access)
    return await DesignEntry(date: Date(), design: design, values: values, tap: tap)
  }

  /// Only a primary-action design looks at the device's tile: a plain device runs from the widget, a lock, gate, garage
  /// or alarm (a tile the hub guards) and a tile that cannot be read open the app.
  private func tapPlan(_ design: WidgetDesign, access: DesignHub.Access?) async -> WidgetTapPlan {
    guard design.tap == .primaryAction, let access, let id = design.primary?.deviceId, id > 0 else { return .open }
    let tile = await WidgetPrimaryAction.tile(deviceId: id, credentials: access.credentials, http: URLSessionHTTP())
    return WidgetTapPlan.resolve(design: design, tile: tile)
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

struct DesignEntryView: View {
  @Environment(\.widgetFamily) private var family
  @Environment(\.colorScheme) private var colorScheme
  let entry: DesignEntry

  var body: some View {
    Group {
      if let design = entry.design {
        let content = WidgetContent.make(design: design, values: entry.values)
        tapTarget(design, content: WidgetDesignView(design: design, values: entry.values, family: family))
          .containerBackground(for: .widget) {
            if content.isSnapshot && (family == .systemSmall || family == .systemMedium) {
              WidgetDesignView.snapshotFill(values: entry.values, scheme: colorScheme)
            } else if family == .systemSmall || family == .systemMedium {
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

  /// The tap: an App Intent button for a primary action a widget may run, the widget URL otherwise (which opens the
  /// device, the camera or the home).
  @ViewBuilder
  private func tapTarget(_ design: WidgetDesign, content: some View) -> some View {
    if case .run(let deviceId) = entry.tap {
      Button(intent: RunPrimaryActionIntent(deviceId: deviceId)) { content }.buttonStyle(.plain)
    } else {
      content.widgetURL(Self.link(design))
    }
  }

  static func link(_ design: WidgetDesign) -> URL? {
    let scheme = Bundle.main.object(forInfoDictionaryKey: WidgetDeepLink.schemeKey) as? String ?? ""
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
    .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular, .accessoryInline])
  }
}
