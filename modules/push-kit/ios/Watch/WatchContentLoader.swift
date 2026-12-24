import SwiftUI
import os

/// A notification's content area on the watch (planning#1550): the request, with the watch's own credential against the
/// notification's own hub, and what the views observe. When it is asked, asked again and dropped is `WatchContentRead`'s.
@MainActor
final class WatchContentLoader: ObservableObject {
  /// The watch often goes through the phone or a radio that is just waking up, as for the review.
  private nonisolated static let timeout: TimeInterval = 20

  private let log = Logger(subsystem: "watch", category: "content")
  @Published private(set) var phase = NotificationContentLoad.Phase.none
  /// The resolved tree, once: the views redraw it for every page and text size.
  private(set) var draw: WidgetDraw?
  let pages = NotificationPages()
  private var read: WatchContentRead?

  func start(userInfo: [AnyHashable: Any], hub: WatchHubTarget) {
    let read = WatchContentRead(
      fetch: { await Self.fetch(path: $0, hub: hub) },
      sleep: { try await Task.sleep(nanoseconds: UInt64($0 * 1_000_000_000)) })
    read.onChange = { [weak self] in self?.show($0) }
    self.read = read
    read.start(path: ContentHandOver.path(fromUserInfo: userInfo))
  }

  func sceneEnded() { read?.sceneEnded() }
  func sceneActive() { read?.sceneActive() }

  private func show(_ phase: NotificationContentLoad.Phase) {
    switch phase {
    case .none, .loading: break
    case .shown(let content):
      draw = content.draw()
      log.notice("content shown")
    case .refused(let reason): log.notice("content not shown: \(reason.rawValue, privacy: .public)")
    }
    self.phase = phase
  }

  private nonisolated static func fetch(path: String, hub: WatchHubTarget) async -> WatchReview.Reply {
    await WatchHub.shared.authorized(
      hub: hub, maxBody: NotificationContentLimits.maxBytes, plane: WatchContent.plane
    ) { base, token in
      var request = NotificationContentClient.request(path: path, credentials: ApiCredentials(endpoint: base, token: token))
      request?.timeoutInterval = timeout
      return request
    }.reply
  }
}
