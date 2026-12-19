import Foundation
import SwiftUI
import WatchKit
import os

/// The home's data (planning#1242 S2): the sections the hub lists and the tiles of every id on them, read with the
/// watch's own Bearer credential on the controls plane (a 401 there never unpairs). Everything decided is in
/// `WatchHome.swift`; this class performs the calls and publishes. Logs carry a status, a kind or a count.
@MainActor
final class WatchHomeModel: ObservableObject {
  private let log = Logger(subsystem: "watchprobe", category: "home")
  let controller = WatchRowController()
  @Published private(set) var load = WatchHomeLoad.loading
  @Published private(set) var sections: WatchSections?
  @Published private(set) var pool = WatchTilePool()
  /// A read of the sections and tiles is going (the refresh button shows a spinner meanwhile).
  @Published private(set) var refreshing = false
  /// Bumped by every refresh (appearing, the button, the scene): the camera thumbnails read the hub once per value.
  @Published private(set) var thumbnailEpoch = 0
  private var refreshTask: Task<Void, Never>?
  private var generation = 0
  private var lastFailure: WatchNetFailure?

  init() {
    controller.onSettled = { [weak self] tile, outcome in self?.settled(tile, outcome) }
  }

  /// Appearing, and the retry of the unreachable page. The pool keeps what it holds meanwhile; each batch asks with the
  /// revision of its last answer.
  func refresh() {
    refreshTask?.cancel()
    generation += 1
    thumbnailEpoch += 1
    let mine = generation
    refreshing = true
    refreshTask = Task { [weak self] in
      await self?.run(generation: mine)
      // A superseded run leaves the flag to the newer one.
      if let self, self.current(mine) { self.refreshing = false }
    }
  }

  /// The refresh button: the same read as appearing. The tile batches still ask with the pool's revision, which is a
  /// real read of the hub (an unchanged answer is the hub's own), not a cache.
  func manualRefresh() {
    guard WatchHomeRefresh.manualRefreshAllowed(inFlight: refreshing) else { return }
    refresh()
  }

  func sceneEnded() {
    refreshTask?.cancel()
    refreshTask = nil
    refreshing = false
    controller.sceneEnded()
  }

  private func current(_ mine: Int) -> Bool { !Task.isCancelled && mine == generation }

  private func run(generation mine: Int) async {
    guard await WatchHub.shared.record() != nil else {
      if current(mine) { load = .notPaired }
      return
    }
    if sections == nil { load = .loading }
    let locale = WatchTilesWire.locale()
    let listed = await WatchHub.shared.authorized(maxBody: 256 * 1024, plane: .controls) { base, token in
      WatchTilesWire.sectionsRequest(hub: base, token: token)
    }
    guard current(mine) else { return }
    switch listed {
    case .unpaired: load = .notPaired; return
    case .unreachable(let failure): fail(failure); return
    case .oversize: fail(nil); return
    case .response(let data, let http):
      switch WatchTilesWire.decodeSections(status: http.statusCode, data: data) {
      case .sections(let next):
        sections = next
        log.notice("sections cameras \(next.cameras.count, privacy: .public) devices \(next.devices.count, privacy: .public) rooms \(next.rooms.count, privacy: .public) of \(WatchTilesWire.listedRoomCount(data: data), privacy: .public) listed")
      case .unauthorized: load = .unauthorized; return
      case .unavailable: fail(.http(status: WatchTilesWire.effectiveStatus(http.statusCode, data: data))); return
      }
    }
    guard let sections else { return }
    let favourites = WatchFavouritesModel.shared.ids
    WatchComplicationSync.record(favourites: favourites, sections: sections)
    let wanted = WatchHomeRows.wanted(favourites: favourites, sections: sections)
    guard let failed = await fetchTiles(wanted, locale: locale, generation: mine) else { return }
    if failed { fail(lastFailure) } else { load = .loaded }
  }

  /// The page could not be read: the reason is kept on the state and logged (codes and a status only).
  private func fail(_ failure: WatchNetFailure?) {
    lastFailure = failure
    load = .unreachable(failure)
    log.error("home unreachable \(failure?.logLine ?? "no transport failure", privacy: .public)")
  }

  /// The favourites changed (a star on the watch, or the phone's list arrived): asks the hub only for the ids the pool
  /// has no answer for, so a new favourite's row appears without a full refresh. Nothing before the first refresh
  /// listed the sections (that refresh asks for the favourites itself).
  func topUp(_ favourites: [Int]) {
    guard let sections, load == .loaded else { return }
    WatchComplicationSync.record(favourites: favourites, sections: nil)
    let missing = WatchHomeRows.missing(wanted: WatchHomeRows.wanted(favourites: favourites, sections: sections), pool: pool)
    guard !missing.isEmpty else { return }
    let mine = generation
    Task { [weak self] in
      guard let self else { return }
      // A failure reads as unreachable (rows already drawn stay), never as a spinner that does not end.
      if await self.fetchTiles(missing, locale: WatchTilesWire.locale(), generation: mine) == true {
        self.fail(self.lastFailure)
      }
    }
  }

  /// Asks the hub for `ids` in batches; true when one failed, nil when the refresh was superseded or the credential
  /// was lost (the state is already set then).
  private func fetchTiles(_ ids: [Int], locale: String, generation mine: Int) async -> Bool? {
    var failed = false
    lastFailure = nil
    for batch in WatchTilesWire.batches(ids) {
      let since = pool.revision(for: batch)
      let result = await WatchHub.shared.authorized(maxBody: 512 * 1024, plane: .controls) { base, token in
        WatchTilesWire.batchRequest(hub: base, token: token, deviceIds: batch, locale: locale, ifChangedSince: since)
      }
      guard current(mine) else { return nil }
      switch result {
      case .unpaired: load = .notPaired; return nil
      case .unreachable(let failure):
        failed = true
        lastFailure = failure
      case .oversize: failed = true
      case .response(let data, let http):
        let answer = WatchTilesWire.decodeBatch(status: http.statusCode, data: data, expected: batch.count)
        switch answer {
        case .unauthorized: load = .unauthorized; return nil
        case .unavailable:
          failed = true
          lastFailure = .http(status: WatchTilesWire.effectiveStatus(http.statusCode, data: data))
        case .tiles, .unchanged:
          pool.apply(ids: batch, answer: answer)
          WatchComplicationSync.record(ids: batch, answer: answer)
        }
        log.notice("tiles status \(http.statusCode, privacy: .public) ids \(batch.count, privacy: .public)")
      }
    }
    return failed
  }

  /// A run the hub answered "still moving" (planning#1382): read again after 2, 4 and 8 s until the tile's state moved
  /// off what the run handed back, so a slow device does not stay stale. Every row of every page reads the one pool, so
  /// the room, container and favourites pages are covered by this. The row's spinner ends with the loop.
  private func rereadUntilChanged(tile baseline: WatchTile) {
    refreshTask?.cancel()
    generation += 1
    let mine = generation
    let id = baseline.id
    refreshTask = Task { [weak self] in
      // Every exit (settled, used up, superseded by another read) ends the row's spinner.
      defer { self?.controller.endAwaiting(id) }
      var attempt = 0
      while let delay = WatchPendingReread.delay(afterAttempts: attempt) {
        try? await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000))
        guard let self, self.current(mine) else { return }
        await self.run(generation: mine)
        guard self.current(mine) else { return }
        let now: WatchTile? = { if case .device(let device) = baseline.ref { return self.pool.tile(device) } else { return nil } }()
        if WatchPendingReread.settled(baseline: baseline, current: now) { return }
        attempt += 1
      }
    }
  }

  private func settled(_ tile: WatchTile, _ outcome: WatchRunOutcome) {
    switch outcome {
    case .done(let next, let pending):
      if let next {
        pool.replace(next)
        WatchComplicationSync.record(tile: next)
      }
      if pending { rereadUntilChanged(tile: next ?? tile) }
    case .refused(.stale), .refused(.notLinked): refresh()
    case .refused, .unavailable, .unpaired: break
    }
  }
}
