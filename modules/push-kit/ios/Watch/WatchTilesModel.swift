import Foundation
import SwiftUI
import WatchKit
import os

/// The long look's linked-device rows (planning#1282, phase N3): the tiles the hub lists for the camera of the
/// notification, and the runs of their primary actions. Everything decided lives in `WatchTiles.swift`; this class only
/// performs the effects (the Bearer calls, the haptics) and publishes the result. Log lines carry a status, a tile kind
/// or a count, never the credential, an address or a name.
@MainActor
final class WatchTilesModel: ObservableObject {
  private let log = Logger(subsystem: "watchprobe", category: "tiles")
  private let cameraId: Int
  /// The last answer; nil until the query answered, so a row is never drawn (or its absence claimed) before then.
  @Published private(set) var answer: WatchTilesAnswer?
  @Published private(set) var board = WatchRowBoard()
  /// The tile the confirm sheet is up for.
  @Published var confirming: WatchTile?
  /// A row whose action needs the iPhone, to say so under it.
  @Published private(set) var phoneHint: String?
  private var tiles: [WatchTile] = []
  /// The tiles query in flight; a newer load cancels it, and a generation check drops an answer that still lands.
  private var loadTask: Task<Void, Never>?
  private var loadGeneration = 0
  /// Runs in flight, by tile id; each removes itself when it ends.
  private var runTasks: [String: Task<Void, Never>] = [:]

  init(cameraId: Int) { self.cameraId = cameraId }

  var presentation: WatchTileRows.Presentation { WatchTileRows.presentation(for: answer) }

  func load() {
    loadTask?.cancel()
    loadGeneration += 1
    let generation = loadGeneration
    loadTask = Task { [weak self] in await self?.fetchTiles(generation: generation) }
  }

  private func fetchTiles(generation: Int) async {
    let camera = cameraId
    let locale = WatchTilesWire.locale()
    let result = await WatchHub.shared.authorized(maxBody: 256 * 1024, plane: .controls) { base, token in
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

  func phase(of tile: WatchTile) -> WatchRowPhase { board.phase(of: tile.id) }

  func tap(_ tile: WatchTile) {
    phoneHint = nil
    switch board.tap(tile) {
    case .none: break
    case .run: send(tile)
    case .confirm: confirming = tile
    case .openPhone: phoneHint = tile.id
    }
  }

  /// Unlock / the action's own label on the sheet.
  func confirm() {
    guard let tile = confirming else { return }
    confirming = nil
    if board.confirm(tile.id) == .run { send(tile) }
  }

  /// Cancel, double tap and the back gesture all end here; sending nothing.
  func cancel() {
    guard let tile = confirming else { return }
    confirming = nil
    board.cancel(tile.id)
  }

  func sceneEnded() {
    loadTask?.cancel()
    loadTask = nil
    runTasks.values.forEach { $0.cancel() }
    runTasks = [:]
  }

  private func send(_ tile: WatchTile) {
    let locale = WatchTilesWire.locale()
    let id = tile.id
    runTasks[id] = Task { [weak self] in
      let result = await WatchHub.shared.authorized(maxBody: 64 * 1024, plane: .controls) { base, token in
        WatchTilesWire.runRequest(hub: base, token: token, tile: tile, locale: locale)
      }
      guard let self, !Task.isCancelled else { return }
      self.runTasks[id] = nil
      self.settle(tile, result)
    }
  }

  private func settle(_ tile: WatchTile, _ result: WatchHubResult) {
    let outcome: WatchRunOutcome
    switch result {
    case .unpaired: outcome = .unpaired
    case .unreachable, .oversize: outcome = .unavailable
    case .response(let data, let http):
      outcome = WatchTilesWire.decodeRun(status: http.statusCode, data: data)
      log.notice("run status \(http.statusCode, privacy: .public) kind \(tile.kind, privacy: .public)")
    }
    board.finish(tile.id, outcome)
    switch outcome {
    case .done(let next, let pending):
      WKInterfaceDevice.current().play(.success)
      tiles = WatchTileRows.replacing(tiles, with: next)
      answer = .tiles(tiles, revision: nil)
      // A lock or cover still moving is read again shortly.
      if pending {
        loadTask?.cancel()
        loadGeneration += 1
        let generation = loadGeneration
        loadTask = Task { [weak self] in
          try? await Task.sleep(nanoseconds: 2_000_000_000)
          if !Task.isCancelled { await self?.fetchTiles(generation: generation) }
        }
      }
    case .refused(.stale), .refused(.notLinked):
      WKInterfaceDevice.current().play(.failure)
      load()
    case .refused, .unavailable, .unpaired:
      WKInterfaceDevice.current().play(.failure)
    }
  }
}

// MARK: Views

/// The rows under the strip: at most three, then "Open on iPhone"; or the single "Controls · Open on iPhone" row.
struct LongLookRows: View {
  @ObservedObject var model: WatchTilesModel

  var body: some View {
    Group {
      switch model.presentation {
      case .hidden: EmptyView()
      case .controlsUnavailable: phoneRow(WatchRowText.text(.controlsUnavailable))
      case .rows(let listing):
        VStack(alignment: .leading, spacing: 6) {
          ForEach(listing.shown) { tile in
            TileRow(model: model, tile: tile)
          }
          if listing.overflow { phoneRow(WatchRowText.text(.openOnPhone)) }
        }
      }
    }
    .sheet(item: $model.confirming, onDismiss: { model.cancel() }) { tile in
      TileConfirmSheet(model: model, tile: tile)
    }
  }

  private func phoneRow(_ text: String) -> some View {
    Label(text, systemImage: "iphone").font(.footnote).foregroundStyle(Color.secondary)
  }
}

private struct TileRow: View {
  @ObservedObject var model: WatchTilesModel
  let tile: WatchTile

  var body: some View {
    let look = WatchRowText.look(of: tile, phase: model.phase(of: tile))
    VStack(alignment: .leading, spacing: 2) {
      HStack(spacing: 6) {
        Image(systemName: TileSymbol.name(for: tile.kind)).font(.footnote)
          .foregroundStyle(TileTone.color(tile.tone)).frame(width: 18)
        VStack(alignment: .leading, spacing: 0) {
          Text(tile.name).font(.footnote.weight(.semibold)).lineLimit(1)
          Text(look.line).font(.caption2).foregroundStyle(TileTone.color(look.tone)).lineLimit(1)
        }
        Spacer(minLength: 2)
        pill(look.pill)
      }
      if model.phoneHint == tile.id {
        Text(WatchRowText.text(.openOnPhone)).font(.caption2).foregroundStyle(Color.secondary)
      }
    }
  }

  @ViewBuilder private func pill(_ pill: WatchRowLook.Pill) -> some View {
    switch pill {
    case .none: EmptyView()
    case .spinner: ProgressView()
    case .action(let label): pillButton(label)
    case .retry: pillButton(WatchRowText.text(.retry))
    }
  }

  private func pillButton(_ label: String) -> some View {
    Button { model.tap(tile) } label: { Text(label).font(.caption2).lineLimit(1) }
      .buttonStyle(.bordered).controlSize(.mini).tint(Color.accentColor)
  }
}

/// The full-screen question of a guarded action. Cancel is the primary hand gesture (double tap), and the back gesture
/// dismisses the sheet, which cancels too: nothing runs unless the action's own button is tapped.
private struct TileConfirmSheet: View {
  @ObservedObject var model: WatchTilesModel
  let tile: WatchTile

  var body: some View {
    let action = tile.primary?.label ?? ""
    ScrollView {
      VStack(spacing: 6) {
        Text(WatchRowText.text(.confirmQuestion(action: action, device: tile.name))).font(.headline)
          .multilineTextAlignment(.center)
        Text(WatchRowText.consequence(of: tile)).font(.footnote).foregroundStyle(Color.secondary)
          .multilineTextAlignment(.center)
        Button(action: model.confirm) { Text(action).frame(maxWidth: .infinity) }.tint(Color.red)
        Button(action: model.cancel) { Text(WatchRowText.text(.cancel)).frame(maxWidth: .infinity) }
          .cancelOnDoubleTap()
      }
    }
  }
}

private extension View {
  /// watchOS 11's double tap triggers the primary action of the screen; here that is Cancel, never the device action.
  /// Earlier systems have no double tap, and the back gesture cancels everywhere.
  @ViewBuilder func cancelOnDoubleTap() -> some View {
    if #available(watchOS 11.0, *) { handGestureShortcut(.primaryAction) } else { self }
  }
}

/// The hub's tone to the colours the watch already uses (the live pill, the notices).
private enum TileTone {
  static func color(_ tone: WatchTileTone) -> Color {
    switch tone {
    case .success: return .green
    case .warning: return .orange
    case .danger: return .red
    case .primary: return .accentColor
    case .info: return .blue
    case .muted: return .secondary
    }
  }
}

private enum TileSymbol {
  static func name(for kind: String) -> String {
    switch kind {
    case "lock": return "lock.fill"
    case "light": return "lightbulb.fill"
    case "switch": return "powerplug.fill"
    case "fan": return "fan.fill"
    case "heater", "climate": return "thermometer.medium"
    case "siren": return "bell.fill"
    case "alarm": return "shield.fill"
    case "cover": return "arrow.up.and.down"
    case "valve": return "drop.fill"
    case "action": return "play.fill"
    case "camera": return "video.fill"
    default: return "circle.fill"
    }
  }
}
