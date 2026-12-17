import SwiftUI
import WatchKit

/// The long look: header, the pane (a pager over the tiles), the strip. Both select the same tile; the Digital Crown
/// stays the system's and only scrolls.
struct LongLookView: View {
  @ObservedObject var model: LongLookModel

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(model.title).font(.headline).lineLimit(2)
      if !model.detail.isEmpty {
        Text(model.detail).font(.caption2).foregroundStyle(model.missed ? Color.orange : Color.secondary).lineLimit(1)
      }
      if !model.bodyText.isEmpty { Text(model.bodyText).font(.footnote) }
      sceneBanner
      if !model.tiles.tiles.isEmpty, model.scene != .noLongerAvailable {
        pane
        if model.tiles.showsStrip { LongLookStrip(model: model) }
      }
      // Below the media, reached with the Crown; nothing is drawn until the tiles query answered.
      if let rows = model.rows, model.scene != .noLongerAvailable { LongLookRows(model: rows) }
    }
    .onDisappear { model.sceneEnded() }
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
    Text(text).font(.footnote).foregroundStyle(Color.orange)
  }

  private var pane: some View {
    TabView(selection: $model.selected) {
      ForEach(model.tiles.tiles, id: \.id) { tile in
        LongLookPane(model: model, tile: tile).tag(Optional(tile.id))
      }
    }
    .tabViewStyle(.page(indexDisplayMode: .never))
    .frame(height: 104)
    .onChange(of: model.selected) { _, id in
      WKInterfaceDevice.current().play(.click)
      model.selectionChanged(to: id)
      if let id { model.upgradePane(id) }
    }
  }
}

private struct LongLookPane: View {
  @ObservedObject var model: LongLookModel
  let tile: MediaTile

  var body: some View {
    if tile.kind == .live, let live = model.live, let talk = model.talk, let listen = model.listen {
      LivePaneView(live: live, talk: talk, listen: listen, poster: model.picture(of: tile))
    } else {
      stillPane
    }
  }

  private var stillPane: some View {
    let state = model.state(of: tile.id)
    return ZStack {
      Color.black
      if let picture = model.picture(of: tile) {
        Image(decorative: picture, scale: 1).resizable().scaledToFit()
          .opacity(state == .ready ? 1 : 0.35)
      }
      if state == .loading { ProgressView() }
      if let notice = WatchText.paneNotice(for: state) {
        Text(notice).font(.caption2).multilineTextAlignment(.center).padding(4)
          .background(.black.opacity(0.6), in: RoundedRectangle(cornerRadius: 6))
      }
    }
    .clipShape(RoundedRectangle(cornerRadius: 8))
    .contentShape(Rectangle())
    .onTapGesture { model.retry(tile.id) }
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
      Color.gray.opacity(0.3)
      if let image = model.thumbnail(of: tile) {
        Image(decorative: image, scale: 1).resizable().scaledToFill()
      }
      if state == .loading { ProgressView().scaleEffect(0.5) }
      if let mark = mark(for: state) { Image(systemName: mark).font(.system(size: 10)).foregroundStyle(Color.white) }
      if let badge = WatchTilePolicy.badge(for: tile.kind) {
        Text(MediaText.text(badge)).font(.system(size: 8, weight: .bold)).padding(.horizontal, 2)
          .background(.black.opacity(0.7), in: Capsule()).padding(1)
      }
    }
    .frame(width: 39, height: 27)
    .clipShape(RoundedRectangle(cornerRadius: 5))
    .opacity(state == .disabled ? 0.45 : 1)
    .overlay(RoundedRectangle(cornerRadius: 5).stroke(isSelected ? Color.accentColor : Color.clear, lineWidth: 2))
  }

  private func mark(for state: WatchTileState) -> String? {
    switch state {
    case .failed, .unreachable: return "exclamationmark.triangle.fill"
    case .gone: return "xmark.circle.fill"
    case .notPaired: return "iphone"
    case .disabled: return "iphone"
    case .idle, .loading, .ready: return nil
    }
  }
}
