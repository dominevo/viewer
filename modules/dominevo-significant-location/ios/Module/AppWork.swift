import UIKit

/// Keeps the app running in the background for as long as the system lets it (about 30 s, not promised), so that a
/// position that woke it can be reported (planning#1317).
final class AppWork {
  static let shared = AppWork()

  /// After the system said the time is over: enough to hand the positions to it, and no more, or it ends the app.
  private static let lastWords: TimeInterval = 1

  private let holds = WorkHolds<UIBackgroundTaskIdentifier>(
    begin: { onExpire in
      let id = UIApplication.shared.beginBackgroundTask(withName: "position report", expirationHandler: onExpire)
      return id == .invalid ? nil : id
    },
    end: { UIApplication.shared.endBackgroundTask($0) }
  )
  /// Set while the app's own code listens.
  var onExpiring: (() -> Void)?
  /// From the position until the app's own code is done with it; it may not even be loaded yet. Main queue only.
  private var wake: Int?

  /// nil = the system does not allow any.
  func begin() -> Int? {
    holds.begin { [weak self] id in
      self?.onExpiring?()
      DispatchQueue.main.asyncAfter(deadline: .now() + Self.lastWords) { self?.holds.end(id) }
    }
  }

  func end(_ id: Int) { holds.end(id) }

  /// Main queue. The open app needs none.
  func holdForWake() {
    guard wake == nil, UIApplication.shared.applicationState != .active else { return }
    wake = holds.begin { [weak self] id in
      self?.holds.end(id)
      DispatchQueue.main.async { if self?.wake == id { self?.wake = nil } }
    }
  }

  func releaseWake() {
    DispatchQueue.main.async {
      guard let id = self.wake else { return }
      self.wake = nil
      self.holds.end(id)
    }
  }
}
