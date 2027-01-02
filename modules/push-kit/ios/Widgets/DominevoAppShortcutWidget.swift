import AppIntents
import SwiftUI
import WidgetKit

// The app shortcut widgets (planning#1824), straight from the widget gallery: "Shortcut" is one app of a server (small, and
// the glyph alone on the Lock Screen), "My apps" is four of them, each with its own tap. Edit Widget says the server, the
// app and the background. Everything drawn is in the app group (`AppShortcutCatalog`, written by the app from the list the
// shell shows), so neither drawing nor a tap asks the hub anything. A tap opens the app through the shell's landing link.
// Titles are build-time literals, translated through this extension's Localizable.strings.

// MARK: Configuration

/// An app of the picked server. Its id is what the widget stores (`AppShortcutPick`): the app's id with the name it had.
struct AppShortcutEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "App"
  static var defaultQuery = AppShortcutQuery()

  let id: String
  let name: String

  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }

  init(_ pick: AppShortcutPick) {
    id = pick.stored
    name = pick.label
  }

  var pick: AppShortcutPick? { AppShortcutPick(stored: id) }
}

struct AppShortcutQuery: EntityQuery {
  /// The server of the widget being configured: the apps offered are the ones of that server.
  @IntentParameterDependency<AppShortcutWidgetIntent>(\.$server) var single
  @IntentParameterDependency<AppShortcutsWidgetIntent>(\.$server) var several

  private var server: String? { single?.server.id ?? several?.server.id }

  /// A picked app stays picked whatever the list says: the widget says when it is gone, and never moves to another app.
  func entities(for identifiers: [String]) async throws -> [AppShortcutEntity] {
    identifiers.compactMap { AppShortcutPick(stored: $0).map(AppShortcutEntity.init) }
  }

  func suggestedEntities() async throws -> [AppShortcutEntity] {
    (AppShortcutSource.apps(server: server) ?? []).map { AppShortcutEntity(AppShortcutPick(id: $0.id, label: $0.label)) }
  }
}

/// The background of the single shortcut. A case name is the stored word, so none is ever renamed.
enum AppShortcutBackgroundOption: String, AppEnum {
  case system, app

  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Background"
  static let caseDisplayRepresentations: [AppShortcutBackgroundOption: DisplayRepresentation] = [.system: "System", .app: "App colour"]
}

struct AppShortcutWidgetIntent: WidgetConfigurationIntent {
  static let title: LocalizedStringResource = "Shortcut widget"

  @Parameter(title: "Server", description: "Which server the widget reads. Unset: the one the app uses.")
  var server: ServerEntity?
  @Parameter(title: "App") var app: AppShortcutEntity?
  @Parameter(title: "Background", default: .system) var background: AppShortcutBackgroundOption

  static var parameterSummary: some ParameterSummary {
    Summary {
      \.$server
      \.$app
      \.$background
    }
  }

  init() {}
}

struct AppShortcutsWidgetIntent: WidgetConfigurationIntent {
  static let title: LocalizedStringResource = "My apps widget"

  @Parameter(title: "Server", description: "Which server the widget reads. Unset: the one the app uses.")
  var server: ServerEntity?
  @Parameter(title: "App 1") var first: AppShortcutEntity?
  @Parameter(title: "App 2") var second: AppShortcutEntity?
  @Parameter(title: "App 3") var third: AppShortcutEntity?
  @Parameter(title: "App 4") var fourth: AppShortcutEntity?
  @Parameter(title: "Background", default: .system) var background: CalendarBackgroundOption

  static var parameterSummary: some ParameterSummary {
    Summary {
      \.$server
      \.$first
      \.$second
      \.$third
      \.$fourth
      \.$background
    }
  }

  init() {}
}

// MARK: What the app group holds

enum AppShortcutSource {
  /// The slot the widget reads under: the server picked on it, else the one the app stamped.
  static func slot(server: String?) -> PushSlot? {
    WidgetServer.preferredSlot(picked: server, active: WidgetDesignStore.appGroup()?.load().slot).map(PushSlot.init(id:))
  }

  /// The apps of that server; nil while the app never wrote its list.
  static func apps(server: String?) -> [AppShortcutApp]? {
    guard let config = try? PushKitConfig.load(), let slot = slot(server: server) else { return nil }
    return AppShortcutCatalog(config: config)?.apps(slot: slot)
  }

  /// What the gallery shows before anything was picked: the first apps of the person's own list. Once added, a place nobody
  /// picked says so, because its tap would open nothing.
  static func picks(_ picked: [AppShortcutPick?], server: String?, gallery: Bool) -> [AppShortcutPick?] {
    guard gallery, picked.allSatisfy({ $0 == nil }), let apps = apps(server: server), !apps.isEmpty else { return picked }
    let first = apps.prefix(picked.count).map { AppShortcutPick(id: $0.id, label: $0.label) }
    return first + Array(repeating: nil, count: picked.count - first.count)
  }

  /// One place per pick, with the picture of an app whose icon is an image.
  static func places(server: String?, picks: [AppShortcutPick?]) -> [AppShortcutPlace] {
    let config = try? PushKitConfig.load()
    let slot = slot(server: server)
    let apps = apps(server: server)
    let pictures = config.flatMap(AppShortcutPictures.init(config:))
    return picks.map { pick in
      let face = AppShortcutFace.face(picked: pick.map { ($0.id, $0.label) }, apps: apps)
      guard case .app(let app) = face, let slot else { return AppShortcutPlace(face: face) }
      return AppShortcutPlace(face: face, picture: pictures?.data(slot: slot, appId: app.id))
    }
  }
}

// MARK: Timeline

struct AppShortcutEntry: TimelineEntry {
  let date: Date
  let places: [AppShortcutPlace]
  /// The role whose fill tints the widget; nil is the surface.
  let tint: PaletteRole?
}

struct AppShortcutProvider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> AppShortcutEntry { AppShortcutEntry(date: Date(), places: [AppShortcutPlace(face: .choose)], tint: nil) }

  func snapshot(for configuration: AppShortcutWidgetIntent, in context: Context) async -> AppShortcutEntry {
    await timeline(for: configuration, in: context).entries[0]
  }

  /// Read again a few times an hour, only to notice an app that was withdrawn; the app reloads it when its list changes.
  func timeline(for configuration: AppShortcutWidgetIntent, in context: Context) async -> Timeline<AppShortcutEntry> {
    let now = Date()
    let server = configuration.server?.id
    let picks = AppShortcutSource.picks([configuration.app?.pick], server: server, gallery: context.isPreview)
    let places = AppShortcutSource.places(server: server, picks: picks)
    var tint: PaletteRole?
    if configuration.background == .app, case .app(let app)? = places.first?.face { tint = app.tone?.role }
    return Timeline(entries: [AppShortcutEntry(date: now, places: places, tint: tint)], policy: .after(now.addingTimeInterval(DesignTimeline.refreshInterval)))
  }
}

struct AppShortcutsProvider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> AppShortcutEntry {
    AppShortcutEntry(date: Date(), places: Array(repeating: AppShortcutPlace(face: .choose), count: AppShortcutsMediumView.places), tint: nil)
  }

  func snapshot(for configuration: AppShortcutsWidgetIntent, in context: Context) async -> AppShortcutEntry {
    await timeline(for: configuration, in: context).entries[0]
  }

  func timeline(for configuration: AppShortcutsWidgetIntent, in context: Context) async -> Timeline<AppShortcutEntry> {
    let now = Date()
    let server = configuration.server?.id
    let picked = [configuration.first, configuration.second, configuration.third, configuration.fourth].map { $0?.pick }
    let picks = AppShortcutSource.picks(picked, server: server, gallery: context.isPreview)
    let entry = AppShortcutEntry(
      date: now, places: AppShortcutSource.places(server: server, picks: picks), tint: configuration.background.tint?.role)
    return Timeline(entries: [entry], policy: .after(now.addingTimeInterval(DesignTimeline.refreshInterval)))
  }
}

// MARK: View

struct AppShortcutEntryView: View {
  @Environment(\.widgetFamily) private var family
  @Environment(\.colorScheme) private var colorScheme
  let entry: AppShortcutEntry

  private var accessory: Bool { DesignTimeline.sizeClass(family).isAccessory }

  var body: some View {
    let place = entry.places.first ?? AppShortcutPlace(face: .choose)
    Group {
      if accessory { AppShortcutCircularView(place: place) } else { AppShortcutSmallView(place: place) }
    }
    .widgetURL(place.face.url(scheme: DeviceButton.scheme))
    .containerBackground(for: .widget) { AppShortcutBackdrop.view(scheme: colorScheme, tone: entry.tint, accessory: accessory) }
  }
}

struct AppShortcutsEntryView: View {
  @Environment(\.colorScheme) private var colorScheme
  let entry: AppShortcutEntry

  var body: some View {
    AppShortcutsMediumView(places: entry.places) { $0.url(scheme: DeviceButton.scheme) }
      .widgetURL(WidgetDeepLink.home(scheme: DeviceButton.scheme))
      .containerBackground(for: .widget) { AppShortcutBackdrop.view(scheme: colorScheme, tone: entry.tint, accessory: false) }
  }
}

// MARK: Widgets

struct DominevoAppShortcutWidget: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: AppShortcutKinds.single, intent: AppShortcutWidgetIntent.self, provider: AppShortcutProvider()) {
      AppShortcutEntryView(entry: $0)
    }
    .contentMarginsDisabled()
    .configurationDisplayName("Shortcut")
    .description("One tap opens one of your apps.")
    .supportedFamilies([.systemSmall, .accessoryCircular])
  }
}

struct DominevoAppShortcutsWidget: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: AppShortcutKinds.several, intent: AppShortcutsWidgetIntent.self, provider: AppShortcutsProvider()) {
      AppShortcutsEntryView(entry: $0)
    }
    .contentMarginsDisabled()
    .configurationDisplayName("My apps")
    .description("Four of your apps, each with its own tap.")
    .supportedFamilies([.systemMedium])
  }
}
