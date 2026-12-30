import Foundation

/// What the content extension knows about the media of the notification on screen: which tile is selected,
/// which files are ready, loading or failed. It opens by fetching the stills that are not on disk yet, in
/// parallel; a GIF, a clip or audio is fetched when its tile is selected (`select`), and a failed one is fetched again
/// only when the viewer asks (`retry`). An item the hub is still making is the one thing asked for again by itself, from the
/// opening until it comes or never will (`PendingMediaRun`, planning#1754).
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
  private var waits: [String: PendingMediaRun<Result<URL, Error>>] = [:]

  /// A tile's state changed (also called for the first state of each tile).
  var onStateChange: ((String) -> Void)?
  /// An item the hub was still making came; its tile is `ready` already.
  var onArrival: ((String) -> Void)?
  /// An item the hub was still making will never come, and its tile left the model.
  var onLoss: ((String) -> Void)?

  /// `preloaded`: tiles whose file is already on disk (the notification attachment).
  init(model: MediaTileModel, preloaded: [String: URL], prefetcher: MediaPrefetcher, log: PushKitLog) {
    self.model = model
    self.prefetcher = prefetcher
    self.log = log
    self.selectedID = model.defaultID
    for (id, url) in preloaded { states[id] = .ready(url) }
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
    resume()
  }

  /// Asks for every item still being made that nobody is asking for: at the opening, and when the view comes back.
  func resume() {
    for tile in model.pendingTiles where waits[tile.id] == nil && (states[tile.id] == nil || states[tile.id] == .loading) {
      if let item = tile.item { wait(tile.id, item) }
    }
  }

  func retry(_ id: String) {
    guard let item = model.tile(id: id)?.item, states[id] == .failed else { return }
    if item.pending { wait(id, item) } else { fetch(id, item) }
  }

  private func wait(_ id: String, _ item: MediaItem) {
    set(id, .loading)
    let (prefetcher, log) = (self.prefetcher, self.log)
    let run = PendingMediaRun<Result<URL, Error>>(
      kind: item.kind,
      ports: .init(
        ask: {
          do { return PendingMediaReply(answer: .ready, value: .success(try await prefetcher.fetch(item)), reason: "") } catch {
            return PendingMediaReply(answer: PendingMediaAnswer(error: error), value: .failure(error), reason: Self.category(of: error))
          }
        },
        log: { log.info($0, $1) }))
    waits[id] = run
    run.start { [weak self] outcome, result in self?.waitEnded(id, outcome, result) }
  }

  private func waitEnded(_ id: String, _ outcome: PendingMediaOutcome, _ result: Result<URL, Error>) {
    waits[id] = nil
    switch outcome {
    case .ready:
      guard case .success(let url) = result else { return set(id, .failed) }
      model = model.arrived(id)
      set(id, .ready(url))
      onArrival?(id)
    case .gone, .gaveUp:
      guard let rest = model.losing(id) else { return set(id, .gone) }
      model = rest
      states[id] = nil
      onLoss?(id)
    case .refused, .failed: set(id, .failed)
    case .closed: break
    }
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
    waits.values.forEach { $0.close() }
    waits = [:]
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
