import SwiftUI
import WidgetKit

/// The lock-screen calendar widget (planning#1408). iOS gives the app no way to set the parameters of a widget already on
/// the lock screen, so this one has none: the calendars it reads are the app's global choice (`LockCalendarSelection`,
/// set in Settings -> Widgets). The home-screen calendar widget keeps its own pick in the edit sheet. Literals are
/// translated through the extension's Localizable.strings like the calendar widget's.
struct LockCalendarProvider: TimelineProvider {
  func placeholder(in context: Context) -> DesignEntry {
    DesignEntry(date: Date(), design: nil)
  }

  func getSnapshot(in context: Context, completion: @escaping (DesignEntry) -> Void) {
    Task { completion(await timeline(in: context).entries[0]) }
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<DesignEntry>) -> Void) {
    Task { completion(await timeline(in: context)) }
  }

  private func timeline(in context: Context) async -> Timeline<DesignEntry> {
    let selection = LockCalendarStore.appGroup()?.load() ?? .nothing
    let options = selection.options(readsPhone: true)
    let design = WidgetCalendarPresets.design(id: "calendar-lock", options: options, lock: selection.lines)
    return await DesignTimeline.build(design, offsetKey: "calendar-lock", family: context.family, gallery: context.isPreview)
  }
}

struct DominevoCalendarLockWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: LockCalendarSelection.widgetKind, provider: LockCalendarProvider()) {
      DesignEntryView(entry: $0)
    }
    .configurationDisplayName("Calendar")
    .description("Your next events, from the calendars chosen in the app.")
    .supportedFamilies([.accessoryRectangular, .accessoryCircular, .accessoryInline])
  }
}
