import AppIntents
import SwiftUI
import WidgetKit

// The system widgets (planning#1667), hosted by the design widget: a design whose source is `system` is drawn by `SystemFaces` from
// one of the hub's summaries, read with the credential every design widget reads with.

/// What the hub answered, and how many times the arrow was tapped.
struct DesignSystemState {
  let reading: SystemReading
  let offset: Int
}

enum DesignSystem {
  static func timeline(_ design: WidgetDesign, family: WidgetFamily) async -> Timeline<DesignEntry> {
    let now = Date()
    let sizeClass = DesignTimeline.sizeClass(family)
    let key = SystemPaging.key(design.id)
    let calendar = Calendar.current
    let turned = sizeClass.isAccessory ? nil : DesignTimeline.offsets()?.effective(for: key, now: now, calendar: calendar)
    let offset = turned?.offset ?? 0
    let reading = await read(design, sizeClass: sizeClass, afterTap: turned?.isTapReload(at: now) ?? false, now: now)

    // The page goes back to the first by itself, and an answer that nobody renewed starts to say when it was checked.
    let lapse = offset == 0 ? nil : turned?.expiry(calendar: calendar)
    var dates = [now]
    if let lapse, lapse > now { dates.append(lapse) }
    if case .answer(let answer) = reading, answer.freshUntil > now { dates.append(answer.freshUntil) }
    let entries = Set(dates).sorted().map { date in
      DesignEntry(
        date: date, design: design, sizeClass: sizeClass, offsetKey: key,
        system: DesignSystemState(reading: reading, offset: lapse.map { date >= $0 } ?? false ? 0 : offset))
    }
    return Timeline(entries: entries, policy: .after(now.addingTimeInterval(DesignTimeline.refreshInterval)))
  }

  private static func read(_ design: WidgetDesign, sizeClass: WidgetSizeClass, afterTap: Bool, now: Date) async -> SystemReading {
    guard let view = design.systemView else { return .problem(.oldApp) }
    let listed = WidgetDesignStore.appGroup()?.load().slot
    let access = DesignHub.access(preferredSlot: listed)
    let reader = SystemReader(
      credentials: access?.credentials, slot: access?.slot ?? listed, cache: SystemCache.appGroup(), onCredentialRefused: access?.onRefused,
      log: DesignHub.log)
    let reading = await reader.read(view, everyRow: !sizeClass.isAccessory, afterTap: afterTap, locale: SystemQuery.locale(), now: now)
    if case .problem(let why) = reading { DesignHub.log.warning("system widget has no numbers", ["reason": why.rawValue]) }
    DesignHub.log.flush()
    return reading
  }
}

/// The arrow of a system widget with more rows than fit: the next page, and after the last the first. The page is kept per
/// design in the App Group, beside the calendar's offsets, and lapses five minutes after the last tap.
struct TurnSystemPageIntent: AppIntent {
  static let title: LocalizedStringResource = "Next page"

  @Parameter(title: "Widget") var configKey: String

  init() {}

  init(configKey: String) { self.configKey = configKey }

  func perform() async throws -> some IntentResult {
    if let config = try? PushKitConfig.load(), let store = CalendarOffsetStore(config: config) {
      store.apply(key: configKey, delta: 1, now: Date(), calendar: .current)
    }
    // The arrow belongs to a system design or to the gallery's own widget: the key says which, and only that kind is redrawn.
    WidgetCenter.shared.reloadTimelines(ofKind: AttentionWidgetChoice.owns(pagingKey: configKey) ? DominevoAttentionWidget.kind : DominevoDesignWidget.kind)
    return .result()
  }
}

struct DesignSystemView: View {
  @Environment(\.colorScheme) private var colorScheme
  let design: WidgetDesign
  let state: DesignSystemState
  let date: Date
  let sizeClass: WidgetSizeClass

  var body: some View {
    let face = SystemFaces(now: date).face(state.reading, view: design.systemView, size: sizeClass, offset: state.offset)
    let links = WidgetDeepLink.regionLinksAllowed(sizeClass)
    SystemWidgetView(
      face: face, size: sizeClass,
      turnPage: { label in
        // The tapped arrow dims at once: the pre-rendered pending look the calendar's arrows have.
        AnyView(Toggle(isOn: false, intent: TurnSystemPageIntent(configKey: SystemPaging.key(design.id))) { label }.toggleStyle(PendingButtonStyle()))
      },
      destination: { links ? WidgetDeepLink.url(for: $0, scheme: DeviceButton.scheme) : nil }
    )
    .widgetURL(DesignEntryView.link(design))
    .containerBackground(for: .widget) { SystemBackdrop.view(scheme: colorScheme, accessory: sizeClass.isAccessory) }
  }
}
