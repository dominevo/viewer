import Foundation

/// What the content extension knows about the media of the notification on screen: which tile is selected,
/// which files are ready, loading or failed. It opens by fetching the stills that are not on disk yet, in
/// parallel; a GIF, a clip or audio is fetched when its tile is selected (`select`), and a failed one is fetched again
/// only when the viewer asks (`retry`). No polling, no timers.
@MainActor
final class MediaSession {
  enum State: Equatable {
    case loading
    case ready(URL)
    case failed
    /// 404 unknown|expired or 410: the media is gone. Never fetched again, not even on `retry`.
    case gone
  }

  private(set) var model: MediaTileModel
  private(set) var selectedID: String?
  private(set) var states: [String: State] = [:]
  private let prefetcher: MediaPrefetcher
  private let log: PushKitLog
  private var tasks: [String: Task<Void, Never>] = [:]

  /// A tile's state changed (also called for the first state of each tile).
  var onStateChange: ((String) -> Void)?

  /// `preloaded`: tiles whose file is already on disk (the notification attachment).
  init(model: MediaTileModel, preloaded: [String: URL], prefetcher: MediaPrefetcher, log: PushKitLog) {
    self.model = model
    self.prefetcher = prefetcher
    self.log = log
    self.selectedID = model.defaultID
    for (id, url) in preloaded { states[id] = .ready(url) }
  }

  /// The review tile joins the strip once its frame is there; the other tiles, their states and the selection stay.
  /// `attachment` is the notification's own file when it had no tile (`MediaTileModel.addingReview`): it gets one, ready.
  func adoptReview(attachment: (url: URL, kind: MediaTileKind)? = nil) {
    model = model.addingReview(attachment: attachment?.kind)
    if let attachment, model.tile(id: MediaTileModel.attachmentTileID) != nil {
      states[MediaTileModel.attachmentTileID] = .ready(attachment.url)
    }
    onStateChange?(MediaTileModel.reviewTileID)
  }

  func select(_ id: String) {
    guard model.tile(id: id) != nil else { return }
    selectedID = id
    ensureLoaded(id)
  }

  /// A tile that is selected and not on disk yet is fetched now; a tile already loading, ready or failed is left to its
  /// own state (a failed one waits for `retry`).
  func ensureLoaded(_ id: String) {
    guard let item = model.tile(id: id)?.item, states[id] == nil else { return }
    fetch(id, item)
  }

  /// The stills not on disk yet, fetched in parallel.
  func start() {
    let pending = model.fetchedAtOpen.filter { states[$0.id] == nil }
    for tile in pending { set(tile.id, .loading) }
    let prefetcher = self.prefetcher
    let batch = pending.compactMap { tile in tile.item.map { (tile.id, $0) } }
    tasks["all"] = Task { [weak self] in
      await withTaskGroup(of: (String, Result<URL, Error>).self) { group in
        for (id, item) in batch {
          group.addTask {
            do { return (id, .success(try await prefetcher.fetch(item))) } catch { return (id, .failure(error)) }
          }
        }
        for await (id, result) in group { self?.finish(id, result) }
      }
    }
  }

  func retry(_ id: String) {
    guard let item = model.tile(id: id)?.item, states[id] == .failed else { return }
    fetch(id, item)
  }

  private func fetch(_ id: String, _ item: MediaItem) {
    set(id, .loading)
    let prefetcher = self.prefetcher
    tasks[id] = Task { [weak self] in
      let result: Result<URL, Error>
      do { result = .success(try await prefetcher.fetch(item)) } catch { result = .failure(error) }
      self?.finish(id, result)
    }
  }

  func cancel() {
    tasks.values.forEach { $0.cancel() }
    tasks = [:]
  }

  private func finish(_ id: String, _ result: Result<URL, Error>) {
    // The view went away: nothing is listening, and a cancelled fetch is not a failure to report.
    guard !Task.isCancelled else { return }
    switch result {
    case .success(let url): set(id, .ready(url))
    case .failure(let error):
      let item = model.tile(id: id)?.item
      var refusal: HubRefusal?
      if case DownloadError.refused(let found) = error { refusal = found }
      // Only the category is logged: no path, no URL, no credential.
      log.warning(
        "media item was not fetched",
        ["kind": item?.kind.rawValue ?? "", "reason": refusal?.logReason ?? Self.category(of: error)])
      set(id, refusal == .gone ? .gone : .failed)
    }
  }

  /// A category word for a failure that is not a hub refusal: never `"\(error)"`, a URLError describes its URL.
  private static func category(of error: Error) -> String {
    if let fetch = error as? MediaFetchError {
      switch fetch {
      case .noCredentials: return "no-credentials"
      case .badPath: return "bad-path"
      case .insecureEndpoint: return "insecure-endpoint"
      case .notKept: return "not-kept"
      }
    }
    if let url = error as? URLError { return "network-\(url.code.rawValue)" }
    if let download = error as? DownloadError { return download.reason }
    return "error"
  }

  private func set(_ id: String, _ state: State) {
    states[id] = state
    onStateChange?(id)
  }
}
