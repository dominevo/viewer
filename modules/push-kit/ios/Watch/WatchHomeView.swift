import SwiftUI

/// The watch's home (planning#1242 S2): four vertical pages scrolled with the Digital Crown (favourites, cameras, rooms,
/// devices) and a gear that opens the diagnostics. A page draws only what the hub answered; not-yet-known is a spinner.
struct WatchHomeView: View {
  @StateObject private var model = WatchHomeModel()
  @ObservedObject private var favourites = WatchFavouritesModel.shared
  @ObservedObject private var pairing = WatchPairingStatus.shared
  @Environment(\.scenePhase) private var scenePhase
  @State private var liveSession: WatchFullScreenLive?
  /// A complication's link not yet answered (the first read is still going), and the device row it opened.
  @State private var pendingLink: (target: WatchDeepLink.Target, since: Date)?
  @State private var linkedDevice: Int?

  /// Opens the linked device's row once its tile is there; a device the hub did not answer, or a failed read, lands on
  /// the home. A loaded home whose tile is still on the way waits a bounded while (re-checked when the grace ends).
  /// Nothing runs: the row only opens.
  private func resolveLink() {
    guard let link = pendingLink else { return }
    let waited = Date().timeIntervalSince(link.since)
    switch WatchDeepLink.resolve(link.target, pool: model.pool, load: model.load, waited: waited) {
    case .pending:
      Task {
        try? await Task.sleep(nanoseconds: UInt64((WatchDeepLink.loadedGrace + 0.1) * 1_000_000_000))
        resolveLink()
      }
      return
    case .open(let id): linkedDevice = id
    case .home: linkedDevice = nil
    }
    pendingLink = nil
  }

  var body: some View {
    NavigationStack {
      TabView {
        FavouritesPage(model: model, favourites: favourites)
        CamerasPage(model: model, favourites: favourites)
        RoomsPage(model: model, favourites: favourites)
        DevicesPage(model: model, favourites: favourites)
      }
      .tabViewStyle(.verticalPage)
      .navigationDestination(item: $linkedDevice) { id in
        LinkedDevicePage(model: model, favourites: favourites, deviceId: id)
      }
      .toolbar {
        ToolbarItem(placement: .topBarTrailing) {
          NavigationLink { DiagnosticsView() } label: { Image(systemName: "gearshape") }
            .accessibilityLabel(WatchHomeText.text(.settings))
        }
      }
    }
    .tileConfirmSheet(model.controller)
    .sheet(item: $liveSession, onDismiss: { liveSession?.end() }) { session in
      LiveFullScreenView(live: session.live, talk: session.talk, listen: session.listen)
        .onAppear { session.live.tap() }
        .onDisappear { session.end() }
    }
    .onAppear {
      model.controller.onOpenLive = { tile in
        guard case .device(let id) = tile.ref else { return }
        liveSession = WatchFullScreenLive(deviceId: id)
      }
      model.refresh()
    }
    .onDisappear { model.sceneEnded() }
    // The phone pairs the watch while the home is open: the pairing flag, not only appearing, starts the refresh.
    .onChange(of: pairing.paired) {
      if WatchHomeRefresh.shouldRefresh(on: .pairingChanged, load: model.load) { model.refresh() }
    }
    .onChange(of: scenePhase) { _, phase in
      guard phase == .active, WatchHomeRefresh.shouldRefresh(on: .sceneActive, load: model.load) else { return }
      model.refresh()
    }
    .onOpenURL { url in
      guard let target = WatchDeepLink.parse(url) else { return }
      pendingLink = (target, Date())
      resolveLink()
    }
    .onChange(of: model.pool) { resolveLink() }
    .onChange(of: model.load) { resolveLink() }
  }
}

/// The row of the device a complication opened: the same row as the pages, so its own tap is the only thing that runs.
private struct LinkedDevicePage: View {
  @ObservedObject var model: WatchHomeModel
  @ObservedObject var favourites: WatchFavouritesModel
  let deviceId: Int

  var body: some View {
    ScrollView {
      if let tile = model.pool.tile(deviceId) {
        TileRow(controller: model.controller, tile: tile, favourites: favourites)
          .padding(.horizontal, 4)
      }
    }
  }
}

/// The models of one full-screen live view, made when a camera row is tapped (the explicit Live tap).
final class WatchFullScreenLive: Identifiable {
  let id = UUID()
  let live: WatchLiveModel
  let talk: WatchTalkModel
  let listen: WatchListenModel

  @MainActor init(deviceId: Int) {
    live = WatchLiveModel(deviceId: deviceId, asleep: nil)
    talk = WatchTalkModel(deviceId: deviceId)
    listen = WatchListenModel(deviceId: deviceId)
  }

  @MainActor func end() {
    live.stop()
    talk.sceneEnded()
    listen.sceneEnded()
  }
}

// MARK: Pages

/// A page's chrome: its title, then a notice for what is not a list, else the content.
private struct PageFrame<Content: View>: View {
  @ObservedObject var model: WatchHomeModel
  let title: String
  let emptyText: String
  let state: WatchPageState
  @ViewBuilder let content: Content

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 8) {
        Text(title).font(.headline)
        switch state {
        case .loading: ProgressView().frame(maxWidth: .infinity)
        case .rows: content
        case .empty: notice(emptyText)
        case .unauthorized: notice(WatchHomeText.text(.unauthorized), symbol: "iphone")
        case .notPaired: notice(WatchText.text(.pairWatch), symbol: "iphone")
        case .unreachable(let failure):
          notice(WatchText.text(.homeUnreachable), symbol: "wifi.exclamationmark")
          if let failure {
            Text(WatchNetText.reason(failure.kind, code: failure.code)).font(.caption2).foregroundStyle(Color.secondary)
            if let hint = WatchNetText.hint(failure.kind) {
              Text(hint).font(.caption2).foregroundStyle(Color.secondary)
            }
          }
          Button(WatchRowText.text(.retry)) { model.refresh() }
        }
      }
      .padding(.horizontal, 4)
    }
  }

  private func notice(_ text: String, symbol: String? = nil) -> some View {
    Label { Text(text) } icon: { if let symbol { Image(systemName: symbol) } }
      .font(.footnote).foregroundStyle(Color.secondary)
  }
}

private func rows(
  _ tiles: [WatchTile], model: WatchHomeModel, favourites: WatchFavouritesModel
) -> some View {
  ForEach(tiles) { tile in
    TileRow(controller: model.controller, tile: tile, favourites: favourites)
  }
}

private struct FavouritesPage: View {
  @ObservedObject var model: WatchHomeModel
  @ObservedObject var favourites: WatchFavouritesModel

  var body: some View {
    let ids = favourites.ids
    let tiles = WatchHomeRows.favourites(ids: ids, pool: model.pool)
    // Not answered until every favourite's tile came back; a list never received only counts as empty once the hub
    // answered (before that the phone's list may still be on its way).
    let answered =
      WatchHomeRows.answered(ids: ids, pool: model.pool) && (favourites.state.received || model.load == .loaded)
    PageFrame(
      model: model, title: WatchHomeText.text(.favourites), emptyText: WatchHomeText.text(.emptyFavourites),
      state: WatchHomePage.state(load: model.load, answered: answered, rowCount: tiles.count)
    ) { rows(tiles, model: model, favourites: favourites) }
    .onChange(of: ids) { model.topUp(ids) }
  }
}

private struct CamerasPage: View {
  @ObservedObject var model: WatchHomeModel
  @ObservedObject var favourites: WatchFavouritesModel

  var body: some View {
    let ids = model.sections?.cameras ?? []
    let tiles = WatchHomeRows.tiles(ids: ids, pool: model.pool)
    PageFrame(
      model: model, title: WatchHomeText.text(.cameras), emptyText: WatchHomeText.text(.emptyCameras),
      state: WatchHomePage.state(
        load: model.load, answered: model.sections != nil && WatchHomeRows.answered(ids: ids, pool: model.pool),
        rowCount: tiles.count)
    ) { rows(tiles, model: model, favourites: favourites) }
  }
}

private struct RoomsPage: View {
  @ObservedObject var model: WatchHomeModel
  @ObservedObject var favourites: WatchFavouritesModel

  var body: some View {
    let list = model.sections?.rooms ?? []
    PageFrame(
      model: model, title: WatchHomeText.text(.rooms), emptyText: WatchHomeText.text(.emptyRooms),
      state: WatchHomePage.state(load: model.load, answered: model.sections != nil, rowCount: list.count)
    ) {
      ForEach(list) { room in
        NavigationLink { RoomDetail(model: model, favourites: favourites, room: room) } label: {
          Label(room.name, systemImage: "square.split.bottomrightquarter").font(.footnote).lineLimit(1)
        }
      }
    }
  }
}

private struct RoomDetail: View {
  @ObservedObject var model: WatchHomeModel
  @ObservedObject var favourites: WatchFavouritesModel
  let room: WatchRoom

  var body: some View {
    let tiles = WatchHomeRows.tiles(ids: room.deviceIds, pool: model.pool)
    PageFrame(
      model: model, title: room.name, emptyText: WatchHomeText.text(.emptyRoom),
      state: WatchHomePage.state(
        load: model.load, answered: WatchHomeRows.answered(ids: room.deviceIds, pool: model.pool), rowCount: tiles.count)
    ) { rows(tiles, model: model, favourites: favourites) }
  }
}

private struct DevicesPage: View {
  @ObservedObject var model: WatchHomeModel
  @ObservedObject var favourites: WatchFavouritesModel
  @State private var kind: String?

  var body: some View {
    let ids = model.sections?.devices ?? []
    let tiles = WatchHomeRows.tiles(ids: ids, pool: model.pool)
    let present = WatchDeviceKinds.groups(tiles).map(\.kind)
    // A kind that left the list (the filter outlived its devices) falls back to every kind.
    let active = kind.flatMap { present.contains($0) ? $0 : nil }
    let groups = WatchDeviceKinds.filtered(tiles, kind: active)
    PageFrame(
      model: model, title: WatchHomeText.text(.devices), emptyText: WatchHomeText.text(.emptyDevices),
      state: WatchHomePage.state(
        load: model.load, answered: model.sections != nil && WatchHomeRows.answered(ids: ids, pool: model.pool),
        rowCount: tiles.count)
    ) {
      if present.count > 1 {
        Picker(WatchHomeText.text(.kindFilter), selection: $kind) {
          Text(WatchHomeText.text(.allKinds)).tag(String?.none)
          ForEach(present, id: \.self) { Text(WatchHomeText.text(.kind($0))).tag(Optional($0)) }
        }
      }
      ForEach(groups) { group in
        Text(WatchHomeText.text(.kind(group.kind))).font(.caption2.weight(.semibold)).foregroundStyle(Color.secondary)
        rows(group.tiles, model: model, favourites: favourites)
      }
    }
  }
}
