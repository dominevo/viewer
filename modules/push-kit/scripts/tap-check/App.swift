import UIKit
import UserNotifications

/// Debug only. The app the opened notification belongs to: it allows notifications, registers the category and stores a
/// credential for the local stand-in of the hub (`server.py`).
@main final class AppDelegate: UIResponder, UIApplicationDelegate {
  var window: UIWindow?

  func application(_ app: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
    window = UIWindow(frame: UIScreen.main.bounds)
    window?.rootViewController = UIViewController()
    window?.makeKeyAndVisible()
    guard let config = try? PushKitConfig.load() else { fatalError("no push kit keys in the Info.plist") }
    do {
      try RegistrationStore(config: config).write(
        Registration(apiEndpoint: "https://localhost:18618", accessToken: "test-only", expiresAt: 4_000_000_000_000))
    } catch { fatalError("registration: \(error)") }
    let center = UNUserNotificationCenter.current()
    center.setNotificationCategories([UNNotificationCategory(identifier: config.mediaCategoryId, actions: [], intentIdentifiers: [])])
    center.requestAuthorization(options: [.alert]) { _, _ in center.removeAllDeliveredNotifications() }
    return true
  }
}
