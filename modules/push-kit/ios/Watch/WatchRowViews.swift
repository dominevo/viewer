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

/// One row (planning#1342). A home row (`favourites` given, inside a `List`) is tall, shows the full name over two lines
/// and the state line under it, and carries no buttons: the leading swipe toggles the favourite, the trailing swipe runs
/// the tile's primary action (through the same `controller.tap`, so confirm / needs-input / local / gated behave as the
/// pill did), the long press offers both. A favourite has an accent outline. Without `favourites` (the long look's
/// stack) the row keeps its pill. A camera's row opens its live view.
struct TileRow: View {
  @ObservedObject var controller: WatchRowController
  @ObservedObject private var store = WatchFavouritesModel.shared
  let tile: WatchTile
  var favourites: WatchFavouritesModel?

  var body: some View {
    let look = WatchRowText.look(of: tile, phase: controller.phase(of: tile))
    let deviceId: Int? = { if case .device(let id) = tile.ref { return id } else { return nil } }()
    let isFavourite = deviceId.map { favourites?.isFavourite($0) ?? false } ?? false
    let row = VStack(alignment: .leading, spacing: 2) {
      HStack(spacing: 6) {
        if tile.isCamera && controller.onOpenLive != nil {
          Button { controller.tap(tile) } label: { info(look) }.buttonStyle(.plain)
        } else {
          info(look)
        }
        Spacer(minLength: 2)
        if favourites == nil { pill(look.pill) } else if look.pill == .spinner { ProgressView() }
      }
      if controller.phoneHint == tile.id {
        Text(WatchRowText.text(.openOnPhone)).font(.caption2).foregroundStyle(Color.secondary)
      }
    }
    if let favourites, let deviceId {
      row
        .padding(.vertical, 6)
        .listRowBackground(RowBackground(favourite: isFavourite))
        .swipeActions(edge: .leading, allowsFullSwipe: true) {
          Button { favourites.toggle(deviceId) } label: {
            Image(systemName: isFavourite ? "star.slash.fill" : "star.fill")
          }
          .tint(Color.yellow)
          .accessibilityLabel(WatchHomeText.text(isFavourite ? .unfavourite : .favourite))
        }
        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
          if let label = actionLabel(look.pill) {
            Button { controller.tap(tile) } label: { Text(label) }.tint(Color.accentColor)
          }
        }
        .contextMenu {
          Button { favourites.toggle(deviceId) } label: {
            Label(WatchHomeText.text(isFavourite ? .unfavourite : .favourite), systemImage: isFavourite ? "star.slash" : "star")
          }
          if let label = actionLabel(look.pill) { Button(label) { controller.tap(tile) } }
        }
    } else {
      row
    }
  }

  private func actionLabel(_ pill: WatchRowLook.Pill) -> String? {
    switch pill {
    case .action(let label): return label
    case .retry: return WatchRowText.text(.retry)
    case .none, .spinner: return nil
    }
  }

  private func info(_ look: WatchRowLook) -> some View {
    HStack(spacing: 6) {
      if tile.isCamera {
        RowThumbnail(symbol: TileSymbol.name(for: tile.kind), tint: TileTone.color(tile.tone), image: nil)
      } else {
        Image(systemName: TileSymbol.name(for: tile.kind)).font(.footnote)
          .foregroundStyle(TileTone.color(tile.tone)).frame(width: 18)
      }
      VStack(alignment: .leading, spacing: 1) {
        Text(store.displayName(tile)).font(.footnote.weight(.semibold)).lineLimit(2)
          .fixedSize(horizontal: false, vertical: true)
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
}

/// A home row's card: a favourite is outlined with the accent colour.
private struct RowBackground: View {
  let favourite: Bool

  var body: some View {
    RoundedRectangle(cornerRadius: 12, style: .continuous).fill(Color.white.opacity(0.12))
      .overlay {
        if favourite { RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(Color.accentColor, lineWidth: 2) }
      }
  }
}

/// The fixed leading slot of a camera row: the kind symbol now; a hub snapshot drops into `image` later without moving
/// anything.
struct RowThumbnail: View {
  static let size: CGFloat = 40
  let symbol: String
  let tint: Color
  let image: CGImage?

  var body: some View {
    ZStack {
      RoundedRectangle(cornerRadius: 6, style: .continuous).fill(Color.black.opacity(0.4))
      if let image {
        Image(decorative: image, scale: 1).resizable().scaledToFill()
      } else {
        Image(systemName: symbol).font(.footnote).foregroundStyle(tint)
      }
    }
    .frame(width: Self.size, height: Self.size)
    .clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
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
        Text(WatchRowText.text(.confirmQuestion(action: action, device: WatchFavouritesModel.shared.displayName(tile)))).font(.headline)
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
