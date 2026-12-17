import AppIntents
import SwiftUI
import WidgetKit

/// The device complication (planning#1242 S3a): the operator picks one device on the watch face's edit sheet, and the
/// complication draws that device's state by kind. A tap opens the device's row in the watch app or the app's home,
/// as configured; nothing ever runs from a tap.

// MARK: Intent

private func resource(_ label: WatchComplicationText.Label) -> LocalizedStringResource {
  LocalizedStringResource(String.LocalizationValue(WatchComplicationText.text(label)))
}

enum TapAction: String, AppEnum {
  case openDevice
  case openApp

  static var typeDisplayRepresentation: TypeDisplayRepresentation { TypeDisplayRepresentation(name: resource(.tapTypeName)) }

  static var caseDisplayRepresentations: [TapAction: DisplayRepresentation] {
    [
      .openDevice: DisplayRepresentation(title: resource(.tapOpenDevice)),
      .openApp: DisplayRepresentation(title: resource(.tapOpenApp)),
    ]
  }

  var tap: WatchComplicationTap { self == .openDevice ? .openDevice : .openApp }
}

struct DeviceEntity: AppEntity {
  static var typeDisplayRepresentation: TypeDisplayRepresentation { TypeDisplayRepresentation(name: resource(.deviceTypeName)) }
  static var defaultQuery = DeviceQuery()

  let id: Int
  let name: String

  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }

  init(_ device: WatchDeviceSnapshot) {
    id = device.deviceId
    name = device.name
  }

  /// A device the snapshot does not hold (trimmed, or the container was wiped): the pick stays, and draws Unknown.
  init(missing id: Int) {
    self.id = id
    name = WatchComplicationText.text(.deviceFallbackName)
  }
}

struct DeviceQuery: EntityQuery {
  /// The whole hub read of the picker gives up after this long, so the edit sheet never waits on a dead network.
  static let hubDeadline: Double = 8

  /// A configured device keeps its pick whether or not the snapshot still holds it.
  func entities(for identifiers: [Int]) async throws -> [DeviceEntity] {
    let snapshot = WatchComplicationStore.appGroup()?.load() ?? WatchComplicationSnapshot()
    return identifiers.map { id in snapshot.device(id).map(DeviceEntity.init) ?? DeviceEntity(missing: id) }
  }

  /// The favourites first, then the other devices: the hub is read under one overall deadline, and whatever the
  /// snapshot holds when it ends (the hub's answers folded in, or the old one offline) is the list.
  func suggestedEntities() async throws -> [DeviceEntity] {
    guard let store = WatchComplicationStore.appGroup() else { return [] }
    await withTaskGroup(of: Void.self) { group in
      group.addTask { await Self.refresh(store) }
      group.addTask { try? await Task.sleep(nanoseconds: UInt64(Self.hubDeadline * 1_000_000_000)) }
      await group.next()
      group.cancelAll()
    }
    return WatchComplicationPicker.order(store.load()).map(DeviceEntity.init)
  }

  private static func refresh(_ store: WatchComplicationStore) async {
    guard let sections = await WatchWidgetHub.sections() else { return }
    let known = store.load()
    let wanted = Array(
      WatchHomeRows.wanted(favourites: known.favourites, sections: sections).prefix(WatchWidgetHub.listingLimit))
    store.update { $0.setListed(sections.cameras + sections.devices) }
    for batch in WatchTilesWire.batches(wanted) {
      guard let tiles = await WatchWidgetHub.tiles(batch) else { continue }
      let now = Date().timeIntervalSince1970
      store.update { $0.apply(ids: batch, tiles: tiles, now: now) }
    }
  }
}

struct DeviceComplicationIntent: WidgetConfigurationIntent {
  static var title: LocalizedStringResource { resource(.deviceName) }
  static var description: IntentDescription { IntentDescription(resource(.deviceDescription)) }

  // The parameter titles are macro literals: the system shows them as written.
  @Parameter(title: "Device") var device: DeviceEntity?
  @Parameter(title: "When tapped", default: .openDevice) var tap: TapAction

  init() {}
}

// MARK: Timeline

struct DeviceEntry: TimelineEntry {
  let date: Date
  let look: WatchComplicationLook
  let url: URL
}

struct DeviceProvider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> DeviceEntry {
    DeviceEntry(date: Date(), look: .prompt(), url: WatchDeepLink.url(for: .home))
  }

  func snapshot(for configuration: DeviceComplicationIntent, in context: Context) async -> DeviceEntry {
    let now = Date()
    let id = configuration.device?.id
    let entry = id.flatMap { WatchComplicationStore.appGroup()?.load().device($0) }
    return DeviceEntry(date: now, look: look(id: id, entry: entry, at: now, failed: false), url: link(configuration))
  }

  func timeline(for configuration: DeviceComplicationIntent, in context: Context) async -> Timeline<DeviceEntry> {
    let now = Date()
    let url = link(configuration)
    guard let id = configuration.device?.id else {
      return Timeline(entries: [DeviceEntry(date: now, look: .prompt(), url: url)], policy: .never)
    }
    let store = WatchComplicationStore.appGroup()
    var failed = true
    if let tiles = await WatchWidgetHub.tiles([id]), let store {
      let stamp = Date().timeIntervalSince1970
      store.update { $0.apply(ids: [id], tiles: tiles, now: stamp) }
      failed = false
    }
    let entry = store?.load().device(id)
    let dates = WatchComplicationTimeline.entryDates(
      readAt: entry?.readAt, now: now.timeIntervalSince1970, lastReadFailed: failed)
    let entries = dates.map { seconds in
      let at = Date(timeIntervalSince1970: seconds)
      return DeviceEntry(date: at, look: look(id: id, entry: entry, at: at, failed: failed), url: url)
    }
    return Timeline(entries: entries, policy: .after(now.addingTimeInterval(WatchComplicationFreshness.refreshInterval)))
  }

  /// The gallery and the Smart Stack suggest the favourites the watch holds.
  func recommendations() -> [AppIntentRecommendation<DeviceComplicationIntent>] {
    guard let store = WatchComplicationStore.appGroup() else { return [] }
    return WatchComplicationPicker.suggestions(store.load()).map { device in
      let intent = DeviceComplicationIntent()
      intent.device = DeviceEntity(device)
      return AppIntentRecommendation(intent: intent, description: Text(device.name))
    }
  }

  private func link(_ configuration: DeviceComplicationIntent) -> URL {
    WatchDeepLink.url(tap: configuration.tap.tap, deviceId: configuration.device?.id)
  }

  private func look(id: Int?, entry: WatchDeviceSnapshot?, at: Date, failed: Bool) -> WatchComplicationLook {
    guard id != nil else { return .prompt() }
    return .make(entry: entry, now: at.timeIntervalSince1970, lastReadFailed: failed)
  }
}

// MARK: Views

private extension WatchTileTone {
  var color: Color {
    switch self {
    case .success: return .green
    case .warning: return .orange
    case .danger: return .red
    case .primary: return .accentColor
    case .info: return .blue
    case .muted: return .secondary
    }
  }
}

struct DeviceComplicationView: View {
  @Environment(\.widgetFamily) private var family
  let entry: DeviceEntry

  var body: some View {
    let look = entry.look
    let tint = look.unknown ? Color.secondary : look.tone.color
    Group {
      switch family {
      case .accessoryCircular:
        ZStack {
          AccessoryWidgetBackground()
          VStack(spacing: 1) {
            Image(systemName: look.symbol).font(.body).foregroundStyle(tint)
            if !look.stateLine.isEmpty {
              Text(look.stateLine).font(.system(size: 11)).lineLimit(1).minimumScaleFactor(0.5)
            }
          }
          .padding(2)
        }
      case .accessoryRectangular:
        VStack(alignment: .leading, spacing: 1) {
          Label { Text(look.title).lineLimit(1) } icon: { Image(systemName: look.symbol) }
            .font(.headline).foregroundStyle(tint)
          if !look.stateLine.isEmpty { Text(look.stateLine).font(.body).lineLimit(2).minimumScaleFactor(0.7) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
      case .accessoryInline:
        Text(inline(look))
      case .accessoryCorner:
        Image(systemName: look.symbol).font(.title3).foregroundStyle(tint)
          .widgetLabel { Text(look.stateLine.isEmpty ? look.title : look.stateLine) }
      default:
        Text(look.title)
      }
    }
    .widgetAccentable()
    .widgetURL(entry.url)
    .containerBackground(.fill.tertiary, for: .widget)
  }

  private func inline(_ look: WatchComplicationLook) -> String {
    look.stateLine.isEmpty ? look.title : "\(look.title) · \(look.stateLine)"
  }
}

struct DeviceComplicationWidget: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: WatchComplicationKind.device, intent: DeviceComplicationIntent.self, provider: DeviceProvider()) {
      DeviceComplicationView(entry: $0)
    }
    .configurationDisplayName(WatchComplicationText.text(.deviceName))
    .description(WatchComplicationText.text(.deviceDescription))
    .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline, .accessoryCorner])
  }
}
