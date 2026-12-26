import SwiftUI
import WatchKit
import os

/// What one notification has on screen: its text and media, the mute durations and the alarm's buttons, never of two.
@MainActor
struct LongLookSet {
  let model = LongLookModel()
  let actions = NotificationActionsModel()
  let alarm = WatchAlarm(prove: WatchLock.prove, announce: WatchAlarmSend.announce)
}

@MainActor
final class LongLookStage: ObservableObject {
  @Published private(set) var shown = LongLookSet()

  /// The system gave the same controller another notification. An alarm button already sent for the one before still arrives.
  func startOver() {
    shown.model.sceneEnded()
    shown.actions.sceneEnded()
    shown = LongLookSet()
  }
}

struct LongLookHost: View {
  @ObservedObject var stage: LongLookStage
  let onDone: () -> Void

  var body: some View {
    LongLookView(model: stage.shown.model, actions: stage.shown.actions, alarm: stage.shown.alarm, onDone: onDone)
      // Nothing opened for one notification stays open for the next.
      .id(ObjectIdentifier(stage.shown.model))
  }
}

/// The long look: the notification's body, the two open buttons, then the linked-device rows.
struct LongLookView: View {
  @ObservedObject var model: LongLookModel
  /// The mute durations, when the long look sends them itself; empty otherwise.
  @ObservedObject var actions: NotificationActionsModel
  @ObservedObject var alarm: WatchAlarm
  /// A mute was accepted and nothing holds the long look open.
  let onDone: () -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      NotificationBody(model: model, alarm: alarm)
      NotificationOpenButtons(model: model, offersNotification: true)
      // Below the media, reached with the Crown; nothing is drawn until the tiles query answered.
      if let rows = model.rows, model.scene != .noLongerAvailable { LongLookRows(model: rows) }
      // Last, right over the system's own buttons.
      if !actions.buttons.isEmpty { NotificationActionRows(model: actions).padding(.top, 2) }
    }
    .onChange(of: actions.closes(liveUp: model.liveUp || alarm.isBusy)) { _, closes in if closes { onDone() } }
    .onAppear { model.sceneActive() }
    .onDisappear { model.sceneEnded() }
  }
}

/// The full-width buttons under the media: "Open device" (only when the notification names a device), "Review" (only when
/// the push carries a review) and, in the long look, "Open notification". They only ask the host to open the app; nothing
/// runs.
struct NotificationOpenButtons: View {
  @ObservedObject var model: LongLookModel
  let offersNotification: Bool

  var body: some View {
    VStack(spacing: 6) {
      if WatchNotificationOpen.offersDevice(deviceId: model.deviceId) {
        button(WatchText.text(.openDevice), glyph: "external-link", fill: WatchPalette.primaryFill, ink: WatchPalette.primaryOn) {
          model.requestOpen(.device)
        }
      }
      if model.offersReview {
        button(ReviewText.text(.title), glyph: "scan-search", fill: WatchPalette.neutralFill, ink: WatchPalette.neutralOn) {
          model.requestOpen(.review)
        }
      }
      if offersNotification {
        button(WatchText.text(.openNotification), glyph: "bell", fill: WatchPalette.neutralFill, ink: WatchPalette.neutralOn) {
          model.requestOpen(.page)
        }
      }
    }
    .padding(.top, 2)
  }

  private func button(_ title: String, glyph: String, fill: Color, ink: Color, action: @escaping () -> Void) -> some View {
    Button(action: action) {
      HStack(spacing: 6) {
        CatalogGlyph(key: glyph, side: 16)
        Text(title).font(.footnote.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.7)
      }
      .foregroundStyle(ink)
      .frame(maxWidth: .infinity, minHeight: 40)
      .background(fill, in: Capsule())
      .contentShape(Capsule())
    }
    .buttonStyle(.plain)
  }
}

/// Header, text, the alarm's buttons, the pane (the selected tile), the strip and the area the app describes: what the long look and the notification's page share. The
/// strip and a swipe on the pane select the tile; the Digital Crown stays the system's and only scrolls.
struct NotificationBody: View {
  @ObservedObject private var model: LongLookModel
  @ObservedObject private var content: WatchContentLoader
  private let alarm: WatchAlarm
  /// The page shows the notification's text beside its media; the long look only when it has none.
  private let showsFullText: Bool
  @State private var textOpened = false

  init(model: LongLookModel, alarm: WatchAlarm, showsFullText: Bool = false) {
    self.model = model
    self.alarm = alarm
    content = model.content
    self.showsFullText = showsFullText
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(model.title).font(.headline).lineLimit(2)
      if !model.detail.isEmpty {
        Text(model.detail).font(.caption2).foregroundStyle(model.missed ? WatchPalette.warning : WatchPalette.muted).lineLimit(1)
      }
      let text = WatchContent.text(
        whole: model.fullText, asBefore: showsFullText ? model.fullText : model.bodyText, phase: content.phase,
        offersRest: showsFullText, opened: textOpened,
        repeats: model.bodyRepeats)
      WatchBodyText(text: text, muted: WatchPalette.muted) { textOpened = true }
      WatchAlarmSection(alarm: alarm)
      sceneBanner
      if !model.tiles.tiles.isEmpty, model.scene != .noLongerAvailable {
        pane
        if model.tiles.showsStrip { LongLookStrip(model: model) }
      }
      if let draw = content.draw {
        WatchContentView(draw: draw, pages: content.pages, repeats: model.bodyRepeats).padding(.top, 4)
      }
    }
  }

  @ViewBuilder private var sceneBanner: some View {
    switch model.scene {
    case .normal: EmptyView()
    case .notPaired: banner(WatchText.text(.pairWatch))
    case .homeUnreachable: banner(WatchText.text(.homeUnreachable))
    case .noLongerAvailable: banner(MediaText.text(.gone))
    }
  }

  private func banner(_ text: String) -> some View {
    Text(text).font(.footnote).foregroundStyle(WatchPalette.warning)
  }

  /// The pane draws ONLY the selected tile (the first when nothing is selected) in a fixed, clipped box, so no layout
  /// can be taller than the box and push the picture down. The strip taps and a horizontal swipe on the pane both
  /// move `model.selected`; the side effects of a selection change run once, from the `onChange` below.
  @ViewBuilder private var pane: some View {
    let tiles = model.tiles.tiles
    if let tile = tiles.first(where: { $0.id == model.selected }) ?? tiles.first {
      LongLookPane(model: model, tile: tile)
        .id(tile.id)
        .frame(maxWidth: .infinity)
        .frame(height: Self.paneHeight)
        .clipped()
        .modifier(PaneSizeLog())
        // The live pane pans a zoomed picture with its own drag, so there the strip alone changes the tile.
        .simultaneousGesture(swipe(over: tiles), including: tile.kind == .live ? .subviews : .all)
        .onChange(of: model.selected) { _, id in
          WKInterfaceDevice.current().play(.click)
          model.selectionChanged(to: id)
          if let id { model.upgradePane(id) }
        }
    }
  }

  private static let paneHeight: CGFloat = 104
  private static let swipeThreshold: CGFloat = 30

  /// A horizontal swipe selects the next (left) or previous (right) tile, clamped at the ends. Mostly vertical drags
  /// are left to the scroll view.
  private func swipe(over tiles: [MediaTile]) -> some Gesture {
    DragGesture(minimumDistance: Self.swipeThreshold)
      .onEnded { value in
        let dx = value.translation.width
        guard abs(dx) > Self.swipeThreshold, abs(dx) > abs(value.translation.height) else { return }
        let current = tiles.firstIndex { $0.id == model.selected } ?? 0
        let target = min(max(current + (dx < 0 ? 1 : -1), 0), tiles.count - 1)
        if target != current { model.selected = tiles[target].id }
      }
  }
}

/// Logs the pane's size the first time it is laid out, so a device run can confirm it is the full 104 pt box.
private struct PaneSizeLog: ViewModifier {
  private static let log = Logger(subsystem: "watch", category: "longlook")
  @State private var logged = false

  func body(content: Content) -> some View {
    content.background(
      GeometryReader { proxy in
        Color.clear.onAppear {
          guard !logged else { return }
          logged = true
          Self.log.notice(
            "pane first size \(Int(proxy.size.width), privacy: .public)x\(Int(proxy.size.height), privacy: .public)")
        }
      })
  }
}

private struct LongLookPane: View {
  @ObservedObject var model: LongLookModel
  let tile: MediaTile

  var body: some View {
    // An explicit box, so the pane never takes the size of its first (still empty) content.
    paneContent.frame(maxWidth: .infinity, maxHeight: .infinity)
  }

  @ViewBuilder private var paneContent: some View {
    if tile.kind == .live, let live = model.live, let talk = model.talk, let listen = model.listen {
      LivePaneView(live: live, talk: talk, listen: listen, poster: model.picture(of: tile), fullScreen: $model.liveFullScreen)
    } else {
      stillPane
    }
  }

  private var stillPane: some View {
    let state = model.state(of: tile.id)
    return ZStack {
      WatchPalette.background
      if let frames = model.gifFrames[tile.id], frames.count > 1 {
        GifFramesView(frames: frames)
      } else if let picture = model.picture(of: tile) {
        Image(decorative: picture, scale: 1).resizable().scaledToFit()
          .opacity(state == .ready ? 1 : 0.35)
      }
      if state == .loading { ProgressView() }
      if let notice = WatchText.paneNotice(for: state) {
        Text(notice).font(.caption2).multilineTextAlignment(.center).padding(4)
          .background(WatchPalette.scrim, in: RoundedRectangle(cornerRadius: 6))
      }
    }
    .clipShape(RoundedRectangle(cornerRadius: 8))
    .contentShape(Rectangle())
    .onTapGesture { model.retry(tile.id) }
  }
}

/// The frames of a GIF at 8 fps. The ticking task exists only while the pane shows this tile, and it ends with the
/// view (the scene ending clears the frames, which removes it): nothing runs for an unselected tile.
private struct GifFramesView: View {
  let frames: [CGImage]
  @State private var frame = 0

  var body: some View {
    Image(decorative: frames[frame % frames.count], scale: 1).resizable().scaledToFit()
      .task {
        while !Task.isCancelled {
          try? await Task.sleep(nanoseconds: 125_000_000)
          if Task.isCancelled { break }
          frame += 1
        }
      }
  }
}

private struct LongLookStrip: View {
  @ObservedObject var model: LongLookModel

  var body: some View {
    ScrollViewReader { proxy in
      ScrollView(.horizontal, showsIndicators: false) {
        HStack(spacing: 4) {
          ForEach(model.tiles.tiles, id: \.id) { tile in
            LongLookThumbnail(model: model, tile: tile, isSelected: model.selected == tile.id)
              .id(tile.id)
              .onTapGesture {
                model.selected = tile.id
                // The LIVE thumbnail is an explicit Live tap; any other tile just selects (or retries).
                if tile.kind == .live { model.live?.tap() } else { model.retry(tile.id) }
              }
          }
        }
        .padding(2)
      }
      .frame(height: 32)
      .onChange(of: model.selected) { _, id in
        guard let id else { return }
        withAnimation { proxy.scrollTo(id, anchor: .center) }
      }
    }
  }
}

private struct LongLookThumbnail: View {
  @ObservedObject var model: LongLookModel
  let tile: MediaTile
  let isSelected: Bool

  var body: some View {
    let state = model.state(of: tile.id)
    ZStack(alignment: .bottomTrailing) {
      WatchPalette.color(WatchPalette.palette.foregroundMuted, opacity: 0.3)
      if let image = model.thumbnail(of: tile) {
        Image(decorative: image, scale: 1).resizable().scaledToFill()
      }
      if state == .loading { ProgressView().scaleEffect(0.5) }
      if let mark = mark(for: state) { CatalogGlyph(key: mark, side: 10).foregroundStyle(WatchPalette.onPicture) }
      if let badge = WatchTilePolicy.badge(for: tile.kind) {
        Text(MediaText.text(badge)).font(.system(size: 8, weight: .bold)).padding(.horizontal, 2)
          .background(WatchPalette.color(WatchPalette.palette.background, opacity: 0.7), in: Capsule()).padding(1)
      }
    }
    .frame(width: 39, height: 27)
    .clipShape(RoundedRectangle(cornerRadius: 5))
    .opacity(state == .disabled ? 0.45 : 1)
    .overlay(RoundedRectangle(cornerRadius: 5).stroke(isSelected ? WatchPalette.primary : Color.clear, lineWidth: 2))
  }

  private func mark(for state: WatchTileState) -> String? {
    switch state {
    case .failed, .unreachable: return "triangle-alert"
    case .gone: return "circle-x"
    case .notPaired: return "smartphone"
    case .disabled: return "smartphone"
    case .idle, .loading, .ready: return nil
    }
  }
}
