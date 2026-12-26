import AppIntents
import SwiftUI
import WidgetKit

/// The running-appliance complication (planning#1369): the operator picks a device whose tile carries an `activity` and
/// what to show (time left, running since, end time, progress, this cycle's energy). The countdown and the elapsed time
/// are drawn by the system from their date, so they tick without a reload; a tap opens the device's page or the app.

// MARK: Intent

enum RunningMetric: String, AppEnum {
  case showRemaining
  case showSince
  case showEndTime
  case showProgress
  case showEnergy

  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Display"

  static let caseDisplayRepresentations: [RunningMetric: DisplayRepresentation] = [
    .showRemaining: "Time remaining",
    .showSince: "Running since",
    .showEndTime: "End time",
    .showProgress: "Progress",
    .showEnergy: "Energy this cycle",
  ]

  var metric: WatchRunningMetric {
    switch self {
    case .showRemaining: return .remaining
    case .showSince: return .since
    case .showEndTime: return .endTime
    case .showProgress: return .progress
    case .showEnergy: return .energy
    }
  }
}

/// A device whose tile carries an `activity`.
struct RunningDeviceEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Device"
  static var defaultQuery = RunningDeviceQuery()

  let id: Int
  let name: String

  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }

  init(_ device: WatchDeviceSnapshot) {
    id = device.deviceId
    name = device.name
  }

  init(missing id: Int) {
    self.id = id
    name = WatchComplicationText.text(.deviceFallbackName)
  }
}

struct RunningDeviceQuery: EntityQuery {
  func entities(for identifiers: [Int]) async throws -> [RunningDeviceEntity] {
    let snapshot = WatchComplicationStore.appGroup()?.load() ?? WatchComplicationSnapshot()
    return identifiers.map { id in snapshot.device(id).map(RunningDeviceEntity.init) ?? RunningDeviceEntity(missing: id) }
  }

  /// Only the devices that carry an `activity`: the same bounded hub read as the device picker, then the filter.
  func suggestedEntities() async throws -> [RunningDeviceEntity] {
    guard let store = WatchComplicationStore.appGroup() else { return [] }
    await withTaskGroup(of: Void.self) { group in
      group.addTask { await DeviceQuery.refresh(store, order: WatchRunningPicker.wanted) }
      group.addTask { try? await Task.sleep(nanoseconds: UInt64(DeviceQuery.hubDeadline * 1_000_000_000)) }
      await group.next()
      group.cancelAll()
    }
    return WatchRunningPicker.order(store.load()).map(RunningDeviceEntity.init)
  }
}

struct RunningComplicationIntent: WidgetConfigurationIntent {
  static let title: LocalizedStringResource = "Running"
  static let description = IntentDescription("A running appliance: the time left, its progress or when it finished. Tap to open it or the app.")

  @Parameter(title: "Device") var device: RunningDeviceEntity?
  @Parameter(title: "Show", default: .showRemaining) var metric: RunningMetric
  @Parameter(title: "When tapped", default: .openDevice) var tap: TapAction

  init() {}
}

// MARK: Timeline

struct RunningEntry: TimelineEntry {
  let date: Date
  let look: WatchRunningLook
  let url: URL
}

struct RunningProvider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> RunningEntry {
    RunningEntry(date: Date(), look: .prompt(), url: WatchDeepLink.url(for: .home))
  }

  func snapshot(for configuration: RunningComplicationIntent, in context: Context) async -> RunningEntry {
    let now = Date()
    let id = configuration.device?.id
    let entry = id.flatMap { WatchComplicationStore.appGroup()?.load().device($0) }
    return RunningEntry(date: now, look: look(configuration, entry: entry, at: now, failed: false), url: link(configuration))
  }

  func timeline(for configuration: RunningComplicationIntent, in context: Context) async -> Timeline<RunningEntry> {
    let now = Date()
    let url = link(configuration)
    guard let id = configuration.device?.id else {
      return Timeline(entries: [RunningEntry(date: now, look: .prompt(), url: url)], policy: .never)
    }
    let store = WatchComplicationStore.appGroup()
    var failed = true
    if let tiles = await WatchWidgetHub.tiles([id]), let store {
      let stamp = Date().timeIntervalSince1970
      store.update { $0.apply(ids: [id], tiles: tiles, now: stamp) }
      failed = false
    }
    let entry = store?.load().device(id)
    let dates = WatchRunningTimeline.entryDates(entry: entry, now: now.timeIntervalSince1970, lastReadFailed: failed)
    let entries = dates.map { seconds in
      let at = Date(timeIntervalSince1970: seconds)
      return RunningEntry(date: at, look: look(configuration, entry: entry, at: at, failed: failed), url: url)
    }
    return Timeline(entries: entries, policy: .after(now.addingTimeInterval(WatchComplicationFreshness.refreshInterval)))
  }

  func recommendations() -> [AppIntentRecommendation<RunningComplicationIntent>] {
    guard let store = WatchComplicationStore.appGroup() else { return [] }
    return WatchRunningPicker.order(store.load()).prefix(4).map { device in
      let intent = RunningComplicationIntent()
      intent.device = RunningDeviceEntity(device)
      return AppIntentRecommendation(intent: intent, description: Text(device.name))
    }
  }

  private func link(_ configuration: RunningComplicationIntent) -> URL {
    WatchDeepLink.url(tap: configuration.tap.tap, deviceId: configuration.device?.id)
  }

  private func look(_ configuration: RunningComplicationIntent, entry: WatchDeviceSnapshot?, at: Date, failed: Bool)
    -> WatchRunningLook
  {
    guard configuration.device != nil else { return .prompt() }
    return .make(entry: entry, metric: configuration.metric.metric, now: at.timeIntervalSince1970, lastReadFailed: failed)
  }
}

// MARK: Views

struct RunningComplicationView: View {
  @Environment(\.widgetFamily) private var family
  let entry: RunningEntry

  private var look: WatchRunningLook { entry.look }
  private var tint: Color { WatchPalette.tone(look.tone) }

  /// The leading line: a countdown or an elapsed time the system keeps ticking, or the finished text.
  @ViewBuilder private func primary() -> some View {
    switch look.primary {
    case .countdown(let end, let estimate):
      let finish = Date(timeIntervalSince1970: end)
      HStack(spacing: 0) {
        if estimate { Text("~") }
        Text(timerInterval: min(entry.date, finish)...finish, pauseTime: nil, countsDown: true, showsHours: true)
          .monospacedDigit()
      }
    case .elapsed(let start):
      Text(Date(timeIntervalSince1970: start), style: .timer).monospacedDigit()
    case .text(let text):
      Text(text)
    }
  }

  var body: some View {
    Group {
      switch family {
      case .accessoryCircular:
        ZStack {
          AccessoryWidgetBackground()
          if let progress = look.progress {
            Gauge(value: progress) { CatalogGlyph(key: look.icon, side: 16) }
              .gaugeStyle(.accessoryCircularCapacity)
              .tint(tint)
          } else {
            VStack(spacing: 1) {
              CatalogGlyph(key: look.icon, side: 18).foregroundStyle(tint)
              primary().font(.system(size: 11)).lineLimit(1).minimumScaleFactor(0.5)
            }
            .padding(2)
          }
        }
      case .accessoryRectangular:
        VStack(alignment: .leading, spacing: 1) {
          Label { Text(look.title).lineLimit(1) } icon: { CatalogGlyph(key: look.icon, side: 16) }
            .font(.headline).foregroundStyle(tint)
          primary().font(.body).lineLimit(1).minimumScaleFactor(0.7)
          if look.phase == .running {
            if let ends = look.endText, !isEndLine { Text(ends).font(.caption).lineLimit(1) }
            if let energy = look.energyText, !isEnergyLine { Text(energy).font(.caption).lineLimit(1) }
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
      case .accessoryInline:
        // A timer is drawn by the system and cannot be joined into a string: it stands alone, and a finished line
        // carries the device's name.
        if case .text(let text) = look.primary { Text("\(look.title) · \(text)") } else { primary() }
      case .accessoryCorner:
        CatalogGlyph(key: look.icon, side: 22).foregroundStyle(tint)
        .widgetLabel {
          if let progress = look.progress {
            Gauge(value: progress) { Text(look.title) }.tint(tint)
          } else {
            primary()
          }
        }
      default:
        Text(look.title)
      }
    }
    .widgetAccentable()
    .widgetURL(entry.url)
    .containerBackground(.fill.tertiary, for: .widget)
  }

  /// The primary line already is the end time / energy: do not repeat it under itself.
  private var isEndLine: Bool { if case .text(let text) = look.primary { return text == look.endText } else { return false } }
  private var isEnergyLine: Bool { if case .text(let text) = look.primary { return text == look.energyText } else { return false } }
}

struct RunningComplicationWidget: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(
      kind: WatchComplicationKind.running, intent: RunningComplicationIntent.self, provider: RunningProvider()
    ) {
      RunningComplicationView(entry: $0)
    }
    .configurationDisplayName(WatchComplicationText.text(.runningName))
    .description(WatchComplicationText.text(.runningDescription))
    .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline, .accessoryCorner])
  }
}
