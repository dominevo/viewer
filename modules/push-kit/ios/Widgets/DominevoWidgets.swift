import SwiftUI
import WidgetKit

/// The iOS widget extension: the design, calendar and devices widgets, drawn by the widget engine, and the widgets
/// that have their own layouts: "Today and tomorrow" and the Live Activity.
@main
struct DominevoWidgetBundle: WidgetBundle {
  var body: some Widget {
    DominevoDesignWidget()
    DominevoCalendarWidget()
    DominevoCalendarLockWidget()
    DominevoTwoDaysWidget()
    DominevoDeviceWidget()
    DominevoDevicesGridWidget()
    DominevoDevicesListWidget()
    DominevoLiveActivity()
  }
}
