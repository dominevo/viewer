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
  /// The additional action the sheet is up for; nil when it asks about the primary.
  @Published private(set) var confirmingExtra: WatchTileExtra?
  /// A row whose action needs the iPhone, to say so under it.
  @Published private(set) var phoneHint: String?
  /// Called once a run settled, after the board and the haptic.
  var onSettled: ((WatchTile, WatchRunOutcome) -> Void)?
  /// A tap on a camera row; unset where a camera has no live view to open (the long look).
  var onOpenLive: ((WatchTile) -> Void)?
  /// A tap on the body of a device row (not its pill) opens that device's detail page; unset where there is none (the
  /// long look, the detail page's own hero).
  /// `focus`: the continuous control a swipe button asked for (nil for a tap on the row's body).
  var onOpenDetail: ((WatchTile, WatchSecondaryKind?) -> Void)?
  /// Runs in flight, by tile id; each removes itself when it ends.
  private var runTasks: [String: Task<Void, Never>] = [:]
  /// Rows whose run the hub answered "still moving": their glyph keeps its spinner until the owner of the list has read
  /// the tile change (planning#1382). The owner ends it with `endAwaiting`.
  @Published private(set) var awaiting: Set<String> = []

  func phase(of tile: WatchTile) -> WatchRowPhase { board.phase(of: tile.id) }

  func endAwaiting(_ id: String) { awaiting.remove(id) }

  func clearAwaiting() { if !awaiting.isEmpty { awaiting = [] } }

  /// `extra`: one of the row's additional actions (a mode, a stop) instead of its primary.
  func tap(_ tile: WatchTile, extra: WatchTileExtra? = nil) {
    phoneHint = nil
    switch board.tap(tile, extra: extra, opensLive: onOpenLive != nil) {
    case .none: break
    case .run: send(tile, extra)
    case .confirm:
      confirming = tile
      confirmingExtra = extra
    case .openPhone: phoneHint = tile.id
    case .openLive: onOpenLive?(tile)
    case .openDetail(let focus): onOpenDetail?(tile, focus)
    }
  }

  /// Unlock / the action's own label on the sheet.
  func confirm() {
    guard let tile = confirming else { return }
    let extra = confirmingExtra
    confirming = nil
    confirmingExtra = nil
    if board.confirm(tile.id) == .run { send(tile, extra) }
  }

  /// Cancel, double tap and the back gesture all end here; sending nothing.
  func cancel() {
    guard let tile = confirming else { return }
    confirming = nil
    confirmingExtra = nil
    board.cancel(tile.id)
  }

  func sceneEnded() {
    runTasks.values.forEach { $0.cancel() }
    runTasks = [:]
    awaiting = []
  }

  private func send(_ tile: WatchTile, _ extra: WatchTileExtra?) {
    let locale = WatchTilesWire.locale()
    let id = tile.id
    runTasks[id] = Task { [weak self] in
      let result = await WatchHub.shared.authorized(maxBody: 64 * 1024, plane: .controls) { base, token in
        WatchTilesWire.runRequest(hub: base, token: token, tile: tile, extra: extra, locale: locale)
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
    if case .done(_, true) = outcome { awaiting.insert(tile.id) }
    switch outcome {
    case .done: WKInterfaceDevice.current().play(.success)
    case .refused, .unavailable, .unpaired: WKInterfaceDevice.current().play(.failure)
    }
    onSettled?(tile, outcome)
  }
}

// MARK: Views

/// One row (planning#1342). A home row (`favourites` given, inside a `List`) is tall and shows the full name over two
/// lines and the state line under it. A device row's glyph is the hub's primary action (through `controller.tap`, so
/// confirm / needs-input / local / gated behave as before); the leading swipe (finger to the right) offers the
/// additional actions the tile's `secondary` lists (a mode, a stop), folded behind "More" past three; the trailing swipe
/// (finger to the left) toggles the favourite; the long press offers all of it. A favourite has an accent outline. A
/// camera's row has no pill and opens its live view. Without `favourites` (the long look's stack) a camera keeps its pill.
struct TileRow: View {
  @ObservedObject var controller: WatchRowController
  @ObservedObject private var store = WatchFavouritesModel.shared
  let tile: WatchTile
  var favourites: WatchFavouritesModel?
  /// The page's refresh epoch: given, a camera row draws the hub's held frame; nil (the long look) keeps the symbol.
  var thumbnailEpoch: Int?
  @State private var showingMore = false
  /// The extra picked in the More sheet, run when that sheet has dismissed.
  @State private var pickedExtra: WatchTileExtra?

  var body: some View {
    // Openers only where a detail page exists to open: not the detail page's own hero, not the long look.
    let extras = tile.extras(canOpenDetail: controller.onOpenDetail != nil)
    let look = WatchRowText.look(of: tile, phase: controller.phase(of: tile))
    let deviceId: Int? = { if case .device(let id) = tile.ref { return id } else { return nil } }()
    let isFavourite = deviceId.map { favourites?.isFavourite($0) ?? false } ?? false
    let row = VStack(alignment: .leading, spacing: 2) {
      if tile.isCamera {
        HStack(spacing: 6) {
          if controller.onOpenLive != nil {
            Button { controller.tap(tile) } label: { info(look) }.buttonStyle(.plain)
          } else {
            info(look)
          }
          Spacer(minLength: 2)
          if favourites == nil { pill(look.pill) } else if look.pill == .spinner { ProgressView() }
        }
      } else {
        deviceLines(look)
      }
      if controller.phoneHint == tile.id {
        Text(WatchRowText.text(.openOnPhone)).font(.caption2).foregroundStyle(WatchPalette.muted)
      }
    }
    if let favourites, let deviceId {
      row
        .padding(.vertical, 6)
        .listRowBackground(RowBackground(favourite: isFavourite))
        // The finger moves LEFT (the trailing edge) for the favourite, RIGHT (the leading edge) for the extras
        // (planning#1382).
        .swipeActions(edge: .trailing, allowsFullSwipe: true) {
          Button { favourites.toggle(deviceId) } label: {
            CatalogGlyph(key: isFavourite ? "star-off" : "star", side: 20)
          }
          .tint(WatchPalette.role(.favourite))
          .accessibilityLabel(WatchHomeText.text(isFavourite ? .unfavourite : .favourite))
        }
        .swipeActions(edge: .leading, allowsFullSwipe: false) {
          if tile.isCamera {
            if let label = actionLabel(look.pill) {
              Button { controller.tap(tile) } label: { Text(label) }.tint(WatchPalette.primary)
            }
          } else {
            let swipe = WatchTileRows.swipeButtons(extras)
            ForEach(swipe.inline) { extra in
              Button { controller.tap(tile, extra: extra) } label: { Text(extra.label) }.tint(WatchPalette.primary)
            }
            if swipe.more {
              Button { showingMore = true } label: { Text(WatchRowText.text(.more)) }.tint(WatchPalette.muted)
            }
          }
        }
        .contextMenu {
          Button { favourites.toggle(deviceId) } label: {
            CatalogLabel(WatchHomeText.text(isFavourite ? .unfavourite : .favourite), key: isFavourite ? "star-off" : "star")
          }
          if let label = actionLabel(look.pill) { Button(label) { controller.tap(tile) } }
          ForEach(extras) { extra in Button(extra.label) { controller.tap(tile, extra: extra) } }
        }
        .sheet(isPresented: $showingMore, onDismiss: {
          // Run only once this sheet is gone: a guarded extra raises the confirm sheet next.
          guard let extra = pickedExtra else { return }
          pickedExtra = nil
          controller.tap(tile, extra: extra)
        }) {
          List(extras) { extra in
            Button(extra.label) {
              pickedExtra = extra
              showingMore = false
            }
          }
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

  /// A camera's leading thumbnail and its name over the state line.
  private func info(_ look: WatchRowLook) -> some View {
    HStack(spacing: 6) {
      if let thumbnailEpoch, case .device(let id) = tile.ref {
        CameraThumbnail(
          deviceId: id, epoch: thumbnailEpoch, icon: tile.icon, tint: WatchPalette.tone(tile.tone))
      } else {
        RowThumbnail(icon: tile.icon, tint: WatchPalette.tone(tile.tone), image: nil)
      }
      VStack(alignment: .leading, spacing: 1) {
        Text(store.displayName(tile)).font(.footnote.weight(.semibold)).lineLimit(2)
          .fixedSize(horizontal: false, vertical: true)
        Text(look.line).font(.caption2).foregroundStyle(WatchPalette.tone(look.tone)).lineLimit(1)
      }
    }
  }

  /// The generic device row (planning#1382): the two-state glyph on the left IS the primary action (a tap is
  /// `controller.tap`, so confirm / needs-input / gated behave as before); beside it the whole name, which takes the
  /// full width left over, wraps and is never cut, and the state under it. A tap on the name or the state opens the
  /// device's page. There is no text pill: the glyph is the button.
  @ViewBuilder private func deviceLines(_ look: WatchRowLook) -> some View {
    HStack(alignment: .center, spacing: 8) {
      TileGlyphButton(controller: controller, tile: tile)
      openingDetail(
        VStack(alignment: .leading, spacing: 2) {
          Text(store.displayName(tile)).font(.footnote.weight(.semibold)).fixedSize(horizontal: false, vertical: true)
          Text(look.line).font(.caption2).foregroundStyle(WatchPalette.tone(look.tone)).lineLimit(2)
            .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading))
    }
  }

  /// `content` as a tap that opens the device's page, when the row has one.
  @ViewBuilder private func openingDetail<Content: View>(_ content: Content) -> some View {
    if case .device = tile.ref, let open = controller.onOpenDetail {
      Button { open(tile, nil) } label: { content }.buttonStyle(.plain)
    } else {
      content
    }
  }

  /// The camera row's trailing pill (a device row has none: its glyph is the action).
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
      .buttonStyle(.bordered).controlSize(.mini).tint(WatchPalette.primary)
  }
}

/// The device's glyph as its primary-action button (planning#1382): a tap is `controller.tap`, so confirm, needs-input
/// and gated tiles keep their flow; a glyph with no action (unknown, offline, a sensor, a run in flight) is not a button.
struct TileGlyphButton: View {
  @ObservedObject var controller: WatchRowController
  let tile: WatchTile
  var side: CGFloat = 36

  var body: some View {
    let paint = WatchGlyph.paint(
      of: tile, phase: controller.phase(of: tile), awaiting: controller.awaiting.contains(tile.id))
    let glyph = WatchGlyphView(paint: paint, side: side).contentShape(Circle())
    if paint.tappable {
      Button { controller.tap(tile) } label: { glyph }.buttonStyle(.plain)
        .accessibilityLabel(tile.primary?.label ?? tile.name)
    } else {
      glyph.accessibilityHidden(true)
    }
  }
}

/// The detail page's top (planning#1382): the big glyph (a tap is the primary action), the whole name, the state, and
/// the phone hint when the action needs the iPhone. The page's own controls come under it.
struct TileHero: View {
  @ObservedObject var controller: WatchRowController
  @ObservedObject private var store = WatchFavouritesModel.shared
  let tile: WatchTile
  static let side: CGFloat = 64

  var body: some View {
    let look = WatchRowText.look(of: tile, phase: controller.phase(of: tile))
    VStack(spacing: 4) {
      TileGlyphButton(controller: controller, tile: tile, side: Self.side)
      Text(store.displayName(tile)).font(.footnote.weight(.semibold)).multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
      Text(look.line).font(.caption2).foregroundStyle(WatchPalette.tone(look.tone)).multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
      if controller.phoneHint == tile.id {
        Text(WatchRowText.text(.openOnPhone)).font(.caption2).foregroundStyle(WatchPalette.muted)
      }
    }
    .frame(maxWidth: .infinity)
    .padding(.vertical, 4)
  }
}

/// A home row's card: a favourite is outlined with the accent colour.
private struct RowBackground: View {
  let favourite: Bool

  var body: some View {
    RoundedRectangle(cornerRadius: 12, style: .continuous).fill(WatchPalette.color(WatchPalette.palette.foreground, opacity: 0.12))
      .overlay {
        if favourite { RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(WatchPalette.primary, lineWidth: 2) }
      }
  }
}

/// The fixed leading slot of a camera row: the kind symbol now; a hub snapshot drops into `image` later without moving
/// anything.
struct RowThumbnail: View {
  static let size: CGFloat = 40
  let icon: String
  let tint: Color
  let image: CGImage?

  var body: some View {
    ZStack {
      RoundedRectangle(cornerRadius: 6, style: .continuous).fill(WatchPalette.color(WatchPalette.palette.background, opacity: 0.4))
      if let image {
        Image(decorative: image, scale: 1).resizable().scaledToFill()
      } else {
        CatalogGlyph(key: icon, side: 18).foregroundStyle(tint)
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
    let extra = controller.confirmingExtra
    let action = extra?.label ?? tile.primary?.label ?? ""
    ScrollView {
      VStack(spacing: 6) {
        Text(WatchRowText.text(.confirmQuestion(action: action, device: WatchFavouritesModel.shared.displayName(tile)))).font(.headline)
          .multilineTextAlignment(.center)
        Text(extra == nil ? WatchRowText.consequence(of: tile) : WatchRowText.text(.consequence(confirm: nil))).font(.footnote).foregroundStyle(WatchPalette.muted)
          .multilineTextAlignment(.center)
        Button(action: controller.confirm) { Text(action).frame(maxWidth: .infinity) }.tint(WatchPalette.danger)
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
  @ViewBuilder func cancelOnDoubleTap() -> some View {
    if #available(watchOS 11.0, *) { handGestureShortcut(.primaryAction) } else { self }
  }
}

