import Foundation

/// The read of the content area by the service extension when the push arrives (planning#1502), so that the expanded
/// notification draws it from a file. It is one GET, the one the content extension would make, bounded like the read of
/// the device controls. Unlike that one, the delivery never waits for it: `start` returns at once and hands nothing back.
/// Every way it can end without a file leaves the opening to ask the hub, as it did before.
public enum NotificationContentPrefetch {
  /// How the read ended, by shape: the word, the size of the answer and the time it took.
  public struct Report: Equatable {
    /// `stored`, or why there is no file: a `ContentRefusal` word, or one of the words below.
    public let outcome: String
    public let bytes: Int
    public let ms: Int
  }

  static let stored = "stored"
  static let timedOut = "timeout"
  static let noTimeLeft = "no-time-left"
  static let notWritten = "not-written"

  /// Starts the read. `elapsed` is how long the service extension has been running. `report` is called once, on any thread.
  ///
  /// A 401 is not reported to the credential handler: that would remove the credential while the same push is still being
  /// prepared with it. The opening makes the request again and reports it.
  public static func start(
    path: String, slot: PushSlot, credentials: ApiCredentials?, elapsed: TimeInterval, transport: CameraControls.Transport,
    cache: NotificationContentCache, bound: TimeInterval = NotificationContentClient.timeout, now: @escaping () -> Date = Date.init,
    report: @escaping (Report) -> Void
  ) {
    let startedAt = now()
    let once = Once()
    func end(_ outcome: String, bytes: Int = 0) {
      report(Report(outcome: outcome, bytes: bytes, ms: max(0, Int((now().timeIntervalSince(startedAt) * 1000).rounded()))))
    }
    guard let credentials else { return end(ContentRefusal.noCredentials.rawValue) }
    guard elapsed + bound + ControlsPreview.Budget.reserve <= ControlsPreview.Budget.extensionBudget else { return end(noTimeLeft) }
    // Off the caller's thread, the request included: the caller is preparing the notification.
    DispatchQueue.global().async {
      guard let request = NotificationContentClient.request(path: path, credentials: credentials) else {
        return end(ContentRefusal.unavailable.rawValue)
      }
      DispatchQueue.global().asyncAfter(deadline: .now() + bound) { if once.claim() { end(timedOut) } }
      transport.send(request, maxBodyBytes: NotificationContentLimits.maxBytes) { response in
        // An answer past the bound is dropped: what was reported stands.
        guard once.claim() else { return }
        switch NotificationContentClient.outcome(for: response) {
        case .failure(let refusal): end(refusal.rawValue, bytes: response.body.count)
        case .success: end(cache.write(response.body, slot: slot, path: path) ? stored : notWritten, bytes: response.body.count)
        }
      }
    }
  }

  private final class Once {
    private let lock = NSLock()
    private var claimed = false
    func claim() -> Bool {
      lock.lock()
      defer { lock.unlock() }
      guard !claimed else { return false }
      claimed = true
      return true
    }
  }
}
