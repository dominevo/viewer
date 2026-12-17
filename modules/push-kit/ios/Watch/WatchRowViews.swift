import Foundation
import SwiftUI
import WatchKit
import os

/// The row machinery the long look and the home pages share (planning#1282 N3, planning#1242 S2): the phases of every
/// row, the confirm sheet, the runs of a primary action. A list that owns tiles (the long look's camera query, the
/// home's pool) gives the controller a callback for each settled run and decides what to refresh. Logs carry a status
/// or a tile kind, never the credential, an address or a name.
@MainActor
final class WatchRowController: ObservableObject {
  private let log = Logger(subsystem: "watchprobe", category: "tiles")
  @Published private(set) var board = WatchRowBoard()
  /// The tile the confirm sheet is up for.
  @Published var confirming: WatchTile?
  /// A row whose action needs the iPhone, to say so under it.
  @Published private(set) var phoneHint: String?
  /// Called once a run settled, after the board and the haptic.
  var onSettled: ((WatchTile, WatchRunOutcome) -> Void)?
  /// A tap on a camera row; unset where a camera has no live view to open (the long look).
  var onOpenLive: ((WatchTile) -> Void)?
  /// Runs in flight, by tile id; each removes itself when it ends.
  private var runTasks: [String: Task<Void, Never>] = [:]

  func phase(of tile: WatchTile) -> WatchRowPhase { board.phase(of: tile.id) }

  func tap(_ tile: WatchTile) {
    phoneHint = nil
    switch board.tap(tile, opensLive: onOpenLive != nil) {
    case .none: break
    case .run: send(tile)
    case .confirm: confirming = tile
    case .openPhone: phoneHint = tile.id
    case .openLive: onOpenLive?(tile)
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
    case .done: WKInterfaceDevice.current().play(.success)
    case .refused, .unavailable, .unpaired: WKInterfaceDevice.current().play(.failure)
    }
    onSettled?(tile, outcome)
  }
}

// MARK: Views

/// One row: the kind's symbol, the name, the state line and the pill. `favourites` adds the star of the home pages; a
/// camera's row opens its live view.
struct TileRow: View {
  @ObservedObject var controller: WatchRowController
  let tile: WatchTile
  var favourites: WatchFavouritesModel?

  var body: some View {
    let look = WatchRowText.look(of: tile, phase: controller.phase(of: tile))
    VStack(alignment: .leading, spacing: 2) {
      HStack(spacing: 6) {
        if tile.isCamera && controller.onOpenLive != nil {
          Button { controller.tap(tile) } label: { info(look) }.buttonStyle(.plain)
        } else {
          info(look)
        }
        Spacer(minLength: 2)
        pill(look.pill)
        if let favourites, case .device(let id) = tile.ref { star(favourites, id: id) }
      }
      if controller.phoneHint == tile.id {
        Text(WatchRowText.text(.openOnPhone)).font(.caption2).foregroundStyle(Color.secondary)
      }
    }
  }

  private func info(_ look: WatchRowLook) -> some View {
    HStack(spacing: 6) {
      Image(systemName: TileSymbol.name(for: tile.kind)).font(.footnote)
        .foregroundStyle(TileTone.color(tile.tone)).frame(width: 18)
      VStack(alignment: .leading, spacing: 0) {
        Text(tile.name).font(.footnote.weight(.semibold)).lineLimit(1)
        Text(look.line).font(.caption2).foregroundStyle(TileTone.color(look.tone)).lineLimit(1)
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
    Button { controller.tap(tile) } label: { Text(label).font(.caption2).lineLimit(1) }
      .buttonStyle(.bordered).controlSize(.mini).tint(Color.accentColor)
  }

  private func star(_ favourites: WatchFavouritesModel, id: Int) -> some View {
    let on = favourites.isFavourite(id)
    return Button { favourites.toggle(id) } label: { Image(systemName: on ? "star.fill" : "star").font(.caption2) }
      .buttonStyle(.plain).foregroundStyle(on ? Color.yellow : Color.secondary)
      .accessibilityLabel(WatchHomeText.text(on ? .unfavourite : .favourite))
  }
}

/// The full-screen question of a guarded action. Cancel is the primary hand gesture (double tap), and the back gesture
/// dismisses the sheet, which cancels too: nothing runs unless the action's own button is tapped.
struct TileConfirmSheet: View {
  @ObservedObject var controller: WatchRowController
  let tile: WatchTile

  var body: some View {
    let action = tile.primary?.label ?? ""
    ScrollView {
      VStack(spacing: 6) {
        Text(WatchRowText.text(.confirmQuestion(action: action, device: tile.name))).font(.headline)
          .multilineTextAlignment(.center)
        Text(WatchRowText.consequence(of: tile)).font(.footnote).foregroundStyle(Color.secondary)
          .multilineTextAlignment(.center)
        Button(action: controller.confirm) { Text(action).frame(maxWidth: .infinity) }.tint(Color.red)
        Button(action: controller.cancel) { Text(WatchRowText.text(.cancel)).frame(maxWidth: .infinity) }
          .cancelOnDoubleTap()
      }
    }
  }
}

extension View {
  /// The confirm sheet of a list of rows.
  func tileConfirmSheet(_ controller: WatchRowController) -> some View {
    sheet(item: Binding(get: { controller.confirming }, set: { controller.confirming = $0 }), onDismiss: { controller.cancel() }) {
      TileConfirmSheet(controller: controller, tile: $0)
    }
  }

  /// watchOS 11's double tap triggers the primary action of the screen; here that is Cancel, never the device action.
  /// Earlier systems have no double tap, and the back gesture cancels everywhere.
  @ViewBuilder fileprivate func cancelOnDoubleTap() -> some View {
    if #available(watchOS 11.0, *) { handGestureShortcut(.primaryAction) } else { self }
  }
}

/// The hub's tone to the colours the watch already uses (the live pill, the notices).
enum TileTone {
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

enum TileSymbol {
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
    case "vacuum", "mower": return "fan.fill"
    case "media": return "play.rectangle.fill"
    case "sensor-binary", "sensor-measurement": return "sensor.fill"
    default: return "circle.fill"
    }
  }
}
