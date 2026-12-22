import Foundation
import SwiftUI
import os

/// The long look's linked-device rows (planning#1282, phase N3): the tiles the hub lists for the camera of the
/// notification. The rows, the confirm sheet and the runs are `WatchRowController`'s (shared with the home pages);
/// this class owns the camera's tiles query and what a settled run does to the list. Log lines carry a status or a
/// count, never the credential, an address or a name.
@MainActor
final class WatchTilesModel: ObservableObject {
  private let log = Logger(subsystem: "watchprobe", category: "tiles")
  private let cameraId: Int
  let controller = WatchRowController()
  /// The last answer; nil until the query answered, so a row is never drawn (or its absence claimed) before then.
  @Published private(set) var answer: WatchTilesAnswer?
  private var tiles: [WatchTile] = []
  /// The tiles query in flight; a newer load cancels it, and a generation check drops an answer that still lands.
  private var loadTask: Task<Void, Never>?
  private var loadGeneration = 0
  private var coalescer = WatchReadCoalescer()
  private var pendingReread: Task<Void, Never>?

  /// The hub these rows belong to: a long look of a notification from another hub reads and runs on that hub.
  let hub: WatchHubTarget

  init(cameraId: Int, hub: WatchHubTarget = .active) {
    self.cameraId = cameraId
    self.hub = hub
    controller.hub = hub
    controller.onSettled = { [weak self] tile, outcome in self?.settled(tile, outcome) }
  }

  var presentation: WatchTileRows.Presentation { WatchTileRows.presentation(for: answer) }

  /// Coalesced (planning#1389): a request while a read is going owes one follow-up and never cancels it.
  func load() {
    guard coalescer.request() == .start else { return }
    startLoad()
  }

  private func startLoad() {
    loadTask?.cancel()
    loadGeneration += 1
    let generation = loadGeneration
    loadTask = Task { [weak self] in
      await self?.fetchTiles(generation: generation)
      guard let self, generation == self.loadGeneration, !Task.isCancelled else { return }
      if self.coalescer.finish() { self.startLoad() } else { self.controller.clearAwaiting() }
    }
  }

  private func fetchTiles(generation: Int) async {
    let camera = cameraId
    let locale = WatchTilesWire.locale()
    let result = await WatchHub.shared.authorized(hub: hub, maxBody: 256 * 1024, plane: .controls) { base, token in
      WatchTilesWire.tilesRequest(hub: base, token: token, cameraId: camera, locale: locale)
    }
    // An older query that lands after a newer one began (a refetch after `stale`) must not overwrite it.
    guard !Task.isCancelled, generation == loadGeneration else { return }
    let next: WatchTilesAnswer
    switch result {
    case .unpaired: next = .unpaired
    case .unreachable, .oversize: next = .unavailable
    case .response(let data, let http):
      next = WatchTilesWire.decodeTiles(status: http.statusCode, data: data)
      log.notice("tiles status \(http.statusCode, privacy: .public) count \(Self.count(next), privacy: .public)")
    }
    if case .tiles(let list, _) = next { tiles = list }
    if next != .unchanged { answer = next }
  }

  private static func count(_ answer: WatchTilesAnswer) -> Int {
    if case .tiles(let list, _) = answer { return list.count }
    return 0
  }

  func sceneEnded() {
    loadTask?.cancel()
    loadTask = nil
    pendingReread?.cancel()
    loadGeneration += 1
    coalescer.reset()
    controller.sceneEnded()
  }

  private func settled(_ tile: WatchTile, _ outcome: WatchRunOutcome) {
    switch WatchHomeSettle.action(for: tile, outcome: outcome) {
    case .none: break
    case .repaint(let next):
      tiles = WatchTileRows.replacing(tiles, with: next)
      answer = .tiles(tiles, revision: nil)
    case .rereadDevice, .refreshAll:
      // The camera's tiles are one small query: it is the single read here. The row ignores taps until it lands.
      controller.beginAwaiting(tile.id)
      load()
    }
    if case .done(_, true) = outcome {
      pendingReread?.cancel()
      // A lock or cover still moving is read again shortly, after the read in flight if there is one.
      pendingReread = Task { [weak self] in
        try? await Task.sleep(nanoseconds: 2_000_000_000)
        if !Task.isCancelled { self?.load() }
      }
    }
  }
}

/// The rows under the strip: at most three, then "Open on iPhone"; or the single "Controls · Open on iPhone" row.
struct LongLookRows: View {
  @ObservedObject var model: WatchTilesModel
  @ObservedObject private var controller: WatchRowController

  init(model: WatchTilesModel) {
    self.model = model
    controller = model.controller
  }

  var body: some View {
    Group {
      switch model.presentation {
      case .hidden: EmptyView()
      case .controlsUnavailable: phoneRow(WatchRowText.text(.controlsUnavailable))
      case .rows(let listing):
        VStack(alignment: .leading, spacing: 6) {
          ForEach(listing.shown) { tile in
            TileRow(controller: controller, tile: tile)
          }
          if listing.overflow { phoneRow(WatchRowText.text(.openOnPhone)) }
        }
      }
    }
    .tileConfirmSheet(controller)
  }

  private func phoneRow(_ text: String) -> some View {
    CatalogLabel(text, key: "smartphone").font(.footnote).foregroundStyle(WatchPalette.muted)
  }
}
