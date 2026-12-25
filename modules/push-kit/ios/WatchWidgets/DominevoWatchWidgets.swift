import SwiftUI
import WidgetKit

/// The watchOS widget extension (planning#1242 S3a): every complication the watch app offers.
@main
struct DominevoWatchWidgetBundle: WidgetBundle {
  var body: some Widget {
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
