import ExpoModulesCore

/// Re-attaches significant-change monitoring at launch, so a background relaunch caused by a movement gets its fix, and
/// takes up the upload the last run left to the system.
public class SignificantLocationAppDelegateSubscriber: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    SignificantLocationMonitor.shared.resumeIfEnabled()
    TrailUploader.shared.resume()
    return true
  }

  /// Expo asks every subscriber and answers the system once all of them have: this one must always answer.
  public func application(
    _ application: UIApplication,
    handleEventsForBackgroundURLSession identifier: String,
    completionHandler: @escaping () -> Void
  ) {
    TrailUploader.shared.handleEvents(identifier: identifier, completion: completionHandler)
  }
}
