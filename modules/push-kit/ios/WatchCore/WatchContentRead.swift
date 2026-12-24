import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The one read of a notification's content on the watch (planning#1550): when it starts, when it is asked again, when its
/// answer still counts. The request and the wait are the caller's (`WatchContentLoader`), so all of it runs in a spec.
@MainActor
public final class WatchContentRead {
  public typealias Fetch = @Sendable (_ path: String) async -> WatchReview.Reply
  /// Throws when its task is cancelled, like `Task.sleep`.
  public typealias Sleep = @Sendable (_ seconds: TimeInterval) async throws -> Void

  public private(set) var phase = NotificationContentLoad.Phase.none
  /// Called after every change of `phase`.
  public var onChange: ((NotificationContentLoad.Phase) -> Void)?

  private let fetch: Fetch
  private let sleep: Sleep
  private var load = NotificationContentLoad()
  private var path: String?
  /// The read whose answer counts; nil when none runs. An answer that comes with any other ticket is dropped: a cancelled
  /// request answers too, as an unreachable hub.
  private var current: NotificationContentLoad.Ticket?
  private var task: Task<Void, Never>?

  public init(fetch: @escaping Fetch, sleep: @escaping Sleep) {
    self.fetch = fetch
    self.sleep = sleep
  }

  /// A push with no content (`path` nil) asks nothing and changes nothing.
  public func start(path: String?) {
    drop()
    self.path = path
    begin()
  }

  /// The scene went away: a read in flight is dropped, a content already drawn stays.
  public func sceneEnded() { drop() }

  /// The scene is on screen again: a read that was cut starts over. One that is running, and one that has its answer,
  /// whatever it was, is left alone.
  public func sceneActive() {
    guard phase == .loading, current == nil else { return }
    begin()
  }

  private func drop() {
    task?.cancel()
    task = nil
    current = nil
  }

  private func begin() {
    let ticket = load.begin(reference: path, hasCredentials: true)
    current = ticket
    publish()
    guard let path, let ticket else { return }
    task = Task { [weak self, fetch, sleep] in
      guard let reply = await Self.read(path: path, fetch: fetch, sleep: sleep) else { return }
      self?.finish(ticket, reply)
    }
  }

  private func finish(_ ticket: NotificationContentLoad.Ticket, _ reply: WatchReview.Reply) {
    guard ticket == current else { return }
    task = nil
    current = nil
    load.finish(ticket, WatchContent.outcome(of: reply))
    publish()
  }

  private func publish() {
    guard phase != load.phase else { return }
    phase = load.phase
    onChange?(phase)
  }

  /// Asked again only of a hub that said it is busy. nil: the wait was cancelled, and there is no answer to give.
  private nonisolated static func read(path: String, fetch: Fetch, sleep: Sleep) async -> WatchReview.Reply? {
    var attempt = 1
    while true {
      let reply = await fetch(path)
      guard let delay = WatchContent.retryDelay(after: reply, attempt: attempt) else { return reply }
      attempt += 1
      do { try await sleep(delay) } catch { return nil }
    }
  }
}
