import SwiftUI
import WidgetKit

/// The iOS widget extension: the design, calendar and devices widgets, drawn by the widget engine, and the widgets
/// that have their own layouts: "Today and tomorrow", the weather, the app shortcuts and the Live Activity.
@main
struct DominevoWidgetBundle: WidgetBundle {
  var body: some Widget {
    DominevoDesignWidget()
    DominevoCalendarWidget()
    DominevoCalendarLockWidget()
    DominevoTwoDaysWidget()
    DominevoWeatherWidget()
    DominevoDeviceWidget()
    DominevoDevicesGridWidget()
    DominevoDevicesListWidget()
    DominevoAttentionWidget()
    DominevoAppShortcutWidget()
    DominevoAppShortcutsWidget()
    DominevoLiveActivity()
  }
}
