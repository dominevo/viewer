import ExpoModulesCore
import UIKit

/// Starts the native listeners at launch, the call-push registry first: a ring that wakes a terminated app
/// is delivered before any JS exists, and must be reported as a call at once.
public class RingAppDelegateSubscriber: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    RingCallCenter.shared.start()
    // A Live Activity's start push wakes a terminated app the same way (planning#1596).
    if #available(iOS 18.0, *) { LiveProgressCenter.shared.start() }
    return false
  }
}
