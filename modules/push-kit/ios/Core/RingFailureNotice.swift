import Foundation

#if canImport(UserNotifications)
  import UserNotifications
#endif

/// The hub the app shows with somebody signed in to it, as JavaScript last said it: only its calls are said to have
/// failed. Kept where the ring reads it by itself.
public struct RingHubOnScreen {
  private static let key = "push-kit.ring.onScreenSlot"
  private let defaults: UserDefaults

  public init(defaults: UserDefaults = .standard) { self.defaults = defaults }

  var slotId: String? { defaults.string(forKey: Self.key) }

  /// `hubKey` `nil` is the one slot of an earlier build. `true`: it changed.
  @discardableResult
  public func set(isSignedIn: Bool, hubKey: String?) -> Bool {
    let next = isSignedIn ? (hubKey.map { PushSlot.hub(key: $0) } ?? .legacy).id : nil
    guard next != slotId else { return false }
    defaults.set(next, forKey: Self.key)
    return true
  }
}

/// Where a notice goes. Nothing here asks for a permission.
public protocol RingNoticeCenter {
  func isAllowed(_ answer: @escaping (Bool) -> Void)
  func add(_ notice: RingFailureNotice)
  func removeAll(prefix: String)
}

/// The one ordinary notification of an answered call that failed (planning#1756): the camera's name, one sentence, and
/// a tap that opens the camera's live view through the app's normal route.
public struct RingFailureNotice: Equatable, Sendable {
  public static let identifierPrefix = "push-kit.ring.failed."

  /// One per call: the same identifier replaces itself.
  public let identifier: String
  public let title: String
  public let body: String
  public let userInfo: [String: String]

  /// `nil`: this phone may not say it. `hubKey`: the slot whose key opened the ring. `failure`: `not-connected` or `lost`.
  public init?(
    callId: String, camera: Int, cameraName: String, hubKey: String?, failure: String,
    onScreen: RingHubOnScreen = RingHubOnScreen(), barrier: RingBarrier = RingBarrier(),
    preferredLanguages: [String] = Locale.preferredLanguages
  ) {
    guard let hubKey, hubKey == onScreen.slotId, barrier.mayRing(PushSlot(id: hubKey)) else { return nil }
    identifier = Self.identifierPrefix + callId
    title = cameraName
    body = NativeText.text(
      failure == "lost" ? "ring.failedLost" : "ring.failedConnect", preferredLanguages: preferredLanguages)
    userInfo = [PushKitUserInfo.tapURL: "dominevo://camera/\(camera)"]
  }

  /// With no permission for notifications nothing is shown.
  public func post(to center: RingNoticeCenter) {
    center.isAllowed { allowed in
      if allowed { center.add(self) }
    }
  }
}

#if canImport(UserNotifications) && os(iOS)
  /// The phone's own notification centre.
  public struct SystemRingNoticeCenter: RingNoticeCenter {
    public init() {}

    public func isAllowed(_ answer: @escaping (Bool) -> Void) {
      UNUserNotificationCenter.current().getNotificationSettings { settings in
        answer(settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional)
      }
    }

    public func add(_ notice: RingFailureNotice) {
      let content = UNMutableNotificationContent()
      content.title = notice.title
      content.body = notice.body
      content.userInfo = notice.userInfo
      content.sound = .default
      UNUserNotificationCenter.current().add(
        UNNotificationRequest(identifier: notice.identifier, content: content, trigger: nil))
    }

    public func removeAll(prefix: String) {
      let center = UNUserNotificationCenter.current()
      center.getDeliveredNotifications { delivered in
        center.removeDeliveredNotifications(
          withIdentifiers: delivered.map(\.request.identifier).filter { $0.hasPrefix(prefix) })
      }
    }
  }
#endif
