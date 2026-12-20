import SwiftUI
import WidgetKit

/// The iOS widget extension: the design widget and the calendar widget, both drawn by the widget engine.
@main
struct DominevoWidgetBundle: WidgetBundle {
  var body: some Widget {
    DominevoDesignWidget()
    DominevoCalendarWidget()
    DominevoCalendarLockWidget()
    DominevoDeviceWidget()
    DominevoDevicesGridWidget()
    DominevoDevicesListWidget()
  }
}
