import ExpoModulesCore
import UIKit

/// Starts the call-push registry at launch: a ring that wakes a terminated app
/// is delivered before any JS exists, and must be reported as a call at once.
public class RingAppDelegateSubscriber: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    RingCallCenter.shared.start()
    return false
  }
}
