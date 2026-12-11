import ExpoModulesCore

/// Re-attaches significant-change monitoring at launch, so a background relaunch caused by a movement gets its fix.
public class SignificantLocationAppDelegateSubscriber: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    SignificantLocationMonitor.shared.resumeIfEnabled()
    return true
  }
}
