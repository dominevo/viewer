import AppIntents
import SwiftUI
import WidgetKit

/// The weather widget (planning#1733): the forecast of one of the hub's places, the home until another is picked in the
/// widget's settings. It never asks where the phone is. `WeatherFace` (Core) decides what it says. Its literals are
/// translated through the extension's Localizable.strings like the calendar widget's.

struct WeatherPlaceEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Place"
  static var defaultQuery = WeatherPlaceQuery()

  let id: String
  let name: String

  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }

  init(_ place: WeatherPlaceInfo) {
    id = place.id
    name = place.name ?? WeatherText.home()
  }

  /// A place that could not be looked up, or is gone, stays picked: the widget says so, and never moves to another place.
  init(id: String) {
    self.id = id
    name = id == WeatherPlaceInfo.homeId ? WeatherText.home() : id
  }
}

struct WeatherPlaceQuery: EntityQuery {
  func entities(for identifiers: [String]) async throws -> [WeatherPlaceEntity] {
    let places = await DesignWeather.places(naming: identifiers) ?? []
    return identifiers.map { id in places.first { $0.id == id }.map(WeatherPlaceEntity.init) ?? WeatherPlaceEntity(id: id) }
  }

  func suggestedEntities() async throws -> [WeatherPlaceEntity] {
    (await DesignWeather.places() ?? []).map(WeatherPlaceEntity.init)
  }

  /// The place the Calendar app starts from.
  func defaultResult() async -> WeatherPlaceEntity? { WeatherPlaceEntity(id: WeatherPlaceInfo.homeId) }
}

struct WeatherWidgetIntent: WidgetConfigurationIntent {
  static let title: LocalizedStringResource = "Weather"
  static let description = IntentDescription("The sky now, the next hours and five days, at one of your places.")

  @Parameter(title: "Place") var place: WeatherPlaceEntity?

  init() {}
}

struct WeatherEntry: TimelineEntry {
  let date: Date
  /// nil: the gallery's placeholder.
  let face: WeatherFace?
  let placeId: String
}

struct WeatherProvider: AppIntentTimelineProvider {
  /// The hours drawn from one read, should the system delay the next.
  private static let hoursAhead = 7

  func placeholder(in context: Context) -> WeatherEntry { WeatherEntry(date: Date(), face: nil, placeId: WeatherPlaceInfo.homeId) }

  func snapshot(for configuration: WeatherWidgetIntent, in context: Context) async -> WeatherEntry {
    await timeline(for: configuration, in: context).entries[0]
  }

  func timeline(for configuration: WeatherWidgetIntent, in context: Context) async -> Timeline<WeatherEntry> {
    let now = Date()
    let placeId = configuration.place?.id ?? WeatherPlaceInfo.homeId
    let name = placeId == WeatherPlaceInfo.homeId ? nil : configuration.place.flatMap { $0.name == $0.id ? nil : $0.name }
    let reading = await DesignWeather.read(placeId: placeId, now: now)
    let entries = WeatherFace.moments(from: now, count: Self.hoursAhead).map {
      WeatherEntry(date: $0, face: WeatherFace.make(reading, placeName: name, now: $0, locale: .current), placeId: placeId)
    }
    return Timeline(entries: entries, policy: .after(now.addingTimeInterval(DesignTimeline.refreshInterval)))
  }
}

struct WeatherEntryView: View {
  @Environment(\.widgetFamily) private var family
  let entry: WeatherEntry

  var body: some View {
    Group {
      if let face = entry.face { WeatherWidgetView(face: face, size: DesignTimeline.sizeClass(family)) } else { Color.clear }
    }
    .widgetURL(
      WidgetDeepLink.url(
        forLanding: WidgetDeepLink.calendarAppId, target: WidgetDeepLink.weatherTarget(placeId: entry.placeId), scheme: DeviceButton.scheme))
    .containerBackground(for: .widget) { (entry.face?.sky ?? .clouds).gradient }
  }
}

struct DominevoWeatherWidget: Widget {
  nonisolated static let kind = "DominevoWeather"

  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: Self.kind, intent: WeatherWidgetIntent.self, provider: WeatherProvider()) {
      WeatherEntryView(entry: $0)
    }
    .contentMarginsDisabled()
    .configurationDisplayName("Weather")
    .description("The sky now, the next hours and five days, at one of your places.")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
  }
}
