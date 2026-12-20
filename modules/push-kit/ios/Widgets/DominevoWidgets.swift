import SwiftUI
import WidgetKit

/// The iOS widget extension shell (planning#1242 S3): one placeholder widget, no data, no controls yet.
@main
struct DominevoWidgetBundle: WidgetBundle {
  var body: some Widget {
    DominevoPlaceholderWidget()
    DominevoDesignWidget()
    DominevoCalendarWidget()
  }
}

struct PlaceholderEntry: TimelineEntry {
  let date: Date
}

struct PlaceholderProvider: TimelineProvider {
  func placeholder(in context: Context) -> PlaceholderEntry { PlaceholderEntry(date: Date()) }

  func getSnapshot(in context: Context, completion: @escaping (PlaceholderEntry) -> Void) {
    completion(PlaceholderEntry(date: Date()))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<PlaceholderEntry>) -> Void) {
    completion(Timeline(entries: [PlaceholderEntry(date: Date())], policy: .never))
  }
}

struct DominevoPlaceholderWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "DominevoPlaceholder", provider: PlaceholderProvider()) { _ in
      Text("Dominevo")
        .containerBackground(.fill.tertiary, for: .widget)
    }
    .configurationDisplayName("Dominevo")
    .description("Dominevo")
    .supportedFamilies([.systemSmall])
  }
}
