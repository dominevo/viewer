import SwiftUI
import WidgetKit

/// The iOS widget extension: the design, calendar and devices widgets, drawn by the widget engine, and the Live
/// Activity, which has its own layouts.
@main
struct DominevoWidgetBundle: WidgetBundle {
  var body: some Widget {
    DominevoDesignWidget()
    DominevoCalendarWidget()
    DominevoCalendarLockWidget()
    DominevoDeviceWidget()
    DominevoDevicesGridWidget()
    DominevoDevicesListWidget()
    DominevoLiveActivity()
  }
}
