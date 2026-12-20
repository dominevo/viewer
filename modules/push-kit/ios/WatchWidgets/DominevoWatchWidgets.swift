import SwiftUI
import WidgetKit

/// The watchOS widget extension (planning#1242 S3a): the launcher complication and the device complication.
@main
struct DominevoWatchWidgetBundle: WidgetBundle {
  var body: some Widget {
    DominevoLauncherWidget()
    DeviceComplicationWidget()
    TalkComplicationWidget()
    RunningComplicationWidget()
    NextEventComplicationWidget()
    CountdownComplicationWidget()
    TodayComplicationWidget()
    FreeUntilComplicationWidget()
    DesignComplicationWidget()
  }
}

// MARK: Launcher

/// The launcher carries no hub data: the icon, and a tap opens the watch app's home.
struct LauncherEntry: TimelineEntry {
  let date: Date
}

struct LauncherProvider: TimelineProvider {
  func placeholder(in context: Context) -> LauncherEntry { LauncherEntry(date: Date()) }

  func getSnapshot(in context: Context, completion: @escaping (LauncherEntry) -> Void) {
    completion(LauncherEntry(date: Date()))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<LauncherEntry>) -> Void) {
    completion(Timeline(entries: [LauncherEntry(date: Date())], policy: .never))
  }
}

struct LauncherView: View {
  @Environment(\.widgetFamily) private var family

  private var mark: some View {
    Image("DominevoMark").resizable().widgetAccentedRenderingMode(.fullColor).scaledToFit()
  }

  var body: some View {
    let name = WatchComplicationText.text(.appName)
    Group {
      switch family {
      case .accessoryCircular:
        ZStack {
          AccessoryWidgetBackground()
          mark.padding(5)
        }
      case .accessoryRectangular:
        HStack(spacing: 8) {
          mark.frame(width: 28, height: 28)
          Text(name).font(.headline)
          Spacer(minLength: 0)
        }
      case .accessoryCorner:
        mark.padding(4).widgetLabel { Text(name) }
      default:
        Text(name)
      }
    }
    .widgetURL(WatchDeepLink.url(for: .home))
    .containerBackground(.fill.tertiary, for: .widget)
  }
}

struct DominevoLauncherWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: WatchComplicationKind.launcher, provider: LauncherProvider()) { _ in
      LauncherView()
    }
    .configurationDisplayName(WatchComplicationText.text(.launcherName))
    .description(WatchComplicationText.text(.launcherDescription))
    .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline, .accessoryCorner])
  }
}
