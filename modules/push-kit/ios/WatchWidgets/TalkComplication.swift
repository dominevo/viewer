import AppIntents
import SwiftUI
import WidgetKit

/// The walkie complication (planning#1305): the operator picks one device or group on the watch face's edit sheet, and a
/// tap opens the watch app on that target's talk page, ready to hold-to-talk. The tap never opens the microphone. The
/// look is the device complication's own view (`DeviceComplicationView`), so the two share one set of families and tones.

// MARK: Intent

// Same rule as the device complication: the App Intents metadata processor reads these titles at BUILD time, so each is
// a string literal whose English text is a row of the widget's Localizable.strings (`native.watch.complication.*`).

struct TalkTargetEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Target"
  static var defaultQuery = TalkTargetQuery()

  let id: String
  let name: String

  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }

  init(_ target: WatchTalkTarget) {
    id = target.key
    name = target.name
  }

  /// A target the snapshot no longer holds: the pick stays, and is drawn with the generic name.
  init(missing key: String) {
    id = key
    name = WatchComplicationText.text(.talkFallbackName)
  }
}

struct TalkTargetQuery: EntityQuery {
  func entities(for identifiers: [String]) async throws -> [TalkTargetEntity] {
    let snapshot = WatchComplicationStore.appGroup()?.load() ?? WatchComplicationSnapshot()
    return identifiers.map { key in snapshot.talkTarget(key).map(TalkTargetEntity.init) ?? TalkTargetEntity(missing: key) }
  }

  /// What the app last read from the hub: groups first, then the devices.
  func suggestedEntities() async throws -> [TalkTargetEntity] {
    (WatchComplicationStore.appGroup()?.load().talkTargets ?? []).map(TalkTargetEntity.init)
  }
}

struct TalkComplicationIntent: WidgetConfigurationIntent {
  static let title: LocalizedStringResource = "Walkie-talkie"
  static let description = IntentDescription("Talk to one device or group. Tap to open the app ready to talk.")

  @Parameter(title: "Target") var target: TalkTargetEntity?

  init() {}
}

// MARK: Timeline

struct TalkProvider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> DeviceEntry { entry(key: nil) }

  func snapshot(for configuration: TalkComplicationIntent, in context: Context) async -> DeviceEntry {
    entry(key: configuration.target?.id)
  }

  /// Nothing here goes stale: the entry is the target's name, redrawn when the app reloads the kind after a new list.
  func timeline(for configuration: TalkComplicationIntent, in context: Context) async -> Timeline<DeviceEntry> {
    Timeline(entries: [entry(key: configuration.target?.id)], policy: .never)
  }

  func recommendations() -> [AppIntentRecommendation<TalkComplicationIntent>] {
    guard let store = WatchComplicationStore.appGroup() else { return [] }
    return store.load().talkTargets.prefix(4).map { target in
      let intent = TalkComplicationIntent()
      intent.target = TalkTargetEntity(target)
      return AppIntentRecommendation(intent: intent, description: Text(target.name))
    }
  }

  private func entry(key: String?) -> DeviceEntry {
    let snapshot = WatchComplicationStore.appGroup()?.load() ?? WatchComplicationSnapshot()
    return DeviceEntry(date: Date(), look: WatchTalkLook.make(key: key, snapshot: snapshot), url: WatchTalkLook.url(key: key))
  }
}

struct TalkComplicationWidget: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: WatchComplicationKind.talk, intent: TalkComplicationIntent.self, provider: TalkProvider()) {
      DeviceComplicationView(entry: $0)
    }
    .configurationDisplayName(WatchComplicationText.text(.talkName))
    .description(WatchComplicationText.text(.talkDescription))
    .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline, .accessoryCorner])
  }
}
