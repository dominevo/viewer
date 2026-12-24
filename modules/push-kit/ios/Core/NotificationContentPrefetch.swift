import Foundation

/// The read of the content area by the service extension when the push arrives (planning#1502), so that the expanded
/// notification draws it from a file. It is one GET, the one the content extension would make, bounded like the read of
/// the device controls and inside the same `DeliveryGrace`: `start` returns at once, and the delivery waits for the read only
/// as long as that grace lasts. Every way it can end without a file leaves the opening to ask the hub, as it did before.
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
  /// The grace of the delivery was over first.
  static let notAwaited = "not-awaited"

  /// Starts the read. `elapsed` is how long the service extension has been running. `report` is called once, on any thread:
  /// after the file is written, and before `grace` lets the delivery go on. A read the grace ran out on is dropped: its
  /// answer writes nothing.
  ///
  /// A 401 is not reported to the credential handler: that would remove the credential while the same push is still being
  /// prepared with it. The opening makes the request again and reports it.
  public static func start(
    path: String, slot: PushSlot, credentials: ApiCredentials?, elapsed: TimeInterval, transport: CameraControls.Transport,
    cache: NotificationContentCache, grace: DeliveryGrace, bound: TimeInterval = NotificationContentClient.timeout, now: @escaping () -> Date = Date.init,
    report: @escaping (Report) -> Void
  ) {
    let startedAt = now()
    let once = Once()
    func end(_ outcome: String, bytes: Int = 0) {
      report(Report(outcome: outcome, bytes: bytes, ms: max(0, Int((now().timeIntervalSince(startedAt) * 1000).rounded()))))
    }
    guard let credentials else { return end(ContentRefusal.noCredentials.rawValue) }
    guard elapsed + bound + ControlsPreview.Budget.reserve <= ControlsPreview.Budget.extensionBudget else { return end(noTimeLeft) }
    let finish = grace.begin { _ in if once.claim() { end(notAwaited) } }
    // Off the caller's thread, the request included: the caller is preparing the notification.
    DispatchQueue.global().async {
      guard let request = NotificationContentClient.request(path: path, credentials: credentials) else {
        if once.claim() { end(ContentRefusal.unavailable.rawValue) }
        return finish()
      }
      DispatchQueue.global().asyncAfter(deadline: .now() + bound) {
        guard once.claim() else { return }
        end(timedOut)
        finish()
      }
      transport.send(request, maxBodyBytes: NotificationContentLimits.maxBytes) { response in
        // An answer past the bound or the grace is dropped: what was reported stands.
        guard once.claim() else { return }
        switch NotificationContentClient.outcome(for: response) {
        case .failure(let refusal): end(refusal.rawValue, bytes: response.body.count)
        case .success:
          let written = cache.write(response.body, slot: slot, path: path, readAt: credentials.loadedAt)
          end(written ? stored : notWritten, bytes: response.body.count)
        }
        finish()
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
