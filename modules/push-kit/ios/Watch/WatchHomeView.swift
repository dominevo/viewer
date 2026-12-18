import SwiftUI

/// The watch's home (planning#1342): a NavigationStack whose root is a 2-column grid of section blocks (favourites,
/// cameras, rooms, devices) and a full-width settings block. Each section is a pushed page with the standard back;
/// a section's own settings sit in its top-right corner (the devices filter), the app's settings in the Settings
/// section. Every list is lazy. A page draws only what the hub answered; not-yet-known is a spinner.
struct WatchHomeView: View {
  @StateObject private var model = WatchHomeModel()
  @ObservedObject private var favourites = WatchFavouritesModel.shared
  @ObservedObject private var pairing = WatchPairingStatus.shared
  @Environment(\.scenePhase) private var scenePhase
  @State private var liveSession: WatchFullScreenLive?
  /// A complication's link not yet answered (the first read is still going), and the device row it opened.
  @State private var pendingLink: (target: WatchDeepLink.Target, since: Date)?
  @State private var linkedDevice: Int?
  /// The device whose detail page a tap on a row's body opened.
  @State private var detailDevice: Int?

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
      HomeGrid()
        .navigationDestination(for: WatchHomeSection.self) { section in
          switch section {
          case .favourites: FavouritesPage(model: model, favourites: favourites)
          case .cameras: CamerasPage(model: model, favourites: favourites)
          case .rooms: RoomsPage(model: model, favourites: favourites)
          case .devices: DevicesPage(model: model, favourites: favourites)
          case .settings: SettingsPage()
          }
        }
        .navigationDestination(item: $linkedDevice) { id in
          LinkedDevicePage(model: model, favourites: favourites, deviceId: id)
        }
        .navigationDestination(item: $detailDevice) { id in
          WatchDeviceDetailView(deviceId: id, poolTile: model.pool.tile(id))
        }
    }
    .tileConfirmSheet(model.controller)
    .sheet(item: $liveSession, onDismiss: { liveSession?.end() }) { session in
      LiveFullScreenView(live: session.live, talk: session.talk, listen: session.listen, tileTalk: session.tileTalk)
        .onAppear { session.live.tap() }
        .onDisappear { session.end() }
    }
    .onAppear {
      model.controller.onOpenLive = { tile in
        guard case .device(let id) = tile.ref else { return }
        liveSession = WatchFullScreenLive(deviceId: id, tileTalk: tile.talk)
      }
      model.controller.onOpenDetail = { tile in
        guard case .device(let id) = tile.ref else { return }
        detailDevice = id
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

// MARK: Grid

private func sectionTitle(_ section: WatchHomeSection) -> String {
  switch section {
  case .favourites: return WatchHomeText.text(.favourites)
  case .cameras: return WatchHomeText.text(.cameras)
  case .rooms: return WatchHomeText.text(.rooms)
  case .devices: return WatchHomeText.text(.devices)
  case .settings: return WatchHomeText.text(.settings)
  }
}

/// A block of the grid: the section's symbol over its name.
private struct SectionBlock: View {
  /// An SF Symbol, or (a room) the hub's catalog icon key.
  enum Icon {
    case symbol(String)
    case catalog(String)
  }

  let icon: Icon
  let title: String
  /// The section's colour (planning#1350); nil is the neutral block (settings).
  let role: PaletteRole?

  init(symbol: String, title: String, role: PaletteRole?) {
    icon = .symbol(symbol)
    self.title = title
    self.role = role
  }

  init(catalogKey: String, title: String, role: PaletteRole?) {
    icon = .catalog(catalogKey)
    self.title = title
    self.role = role
  }

  private var tint: Color { role.map { WatchPalette.role($0) } ?? Color.accentColor }

  var body: some View {
    VStack(spacing: 4) {
      switch icon {
      case .symbol(let name): Image(systemName: name).font(.title3).foregroundStyle(tint)
      case .catalog(let key): CatalogGlyph(key: key).foregroundStyle(tint)
      }
      Text(title).font(.footnote.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.7)
    }
    .frame(maxWidth: .infinity, minHeight: 64)
    .background(
      role.map { WatchPalette.role($0, opacity: 0.22) } ?? Color.white.opacity(0.12),
      in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    .contentShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
  }
}

private struct HomeGrid: View {
  private let columns = [GridItem(.flexible(), spacing: 6), GridItem(.flexible(), spacing: 6)]

  var body: some View {
    ScrollView {
      LazyVGrid(columns: columns, spacing: 6) {
        ForEach(WatchHomeSection.gridSections) { section in
          NavigationLink(value: section) {
            SectionBlock(symbol: section.symbol, title: sectionTitle(section), role: section.role)
          }
            .buttonStyle(.plain)
        }
      }
      NavigationLink(value: WatchHomeSection.settings) {
        SectionBlock(symbol: WatchHomeSection.settings.symbol, title: sectionTitle(.settings), role: nil)
      }
      .buttonStyle(.plain)
      .padding(.top, 6)
    }
    .padding(.horizontal, 4)
    // The app's name beside the clock; the product name is the same in every language.
    .navigationTitle(WatchHomeText.appName)
  }
}

/// The app's own settings section: the diagnostics for now.
private struct SettingsPage: View {
  var body: some View {
    List {
      NavigationLink { DiagnosticsView() } label: {
        Label(WatchHomeText.text(.diagnostics), systemImage: "stethoscope")
      }
    }
    .navigationTitle(WatchHomeText.text(.settings))
  }
}

/// The row of the device a complication opened: the same row as the pages, so its own swipes are the only thing that
/// runs.
private struct LinkedDevicePage: View {
  @ObservedObject var model: WatchHomeModel
  @ObservedObject var favourites: WatchFavouritesModel
  let deviceId: Int

  var body: some View {
    List {
      if let tile = model.pool.tile(deviceId) {
        TileRow(controller: model.controller, tile: tile, favourites: favourites, thumbnailEpoch: model.thumbnailEpoch)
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
  let tileTalk: Bool

  @MainActor init(deviceId: Int, tileTalk: Bool) {
    self.tileTalk = tileTalk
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

/// The refresh of every list page, one placement: the bottom bar, so it never competes with the back button (leading)
/// or the devices filter (trailing). A spinner replaces the glyph while the read is going and the button is disabled.
struct RefreshButton: ViewModifier {
  let refreshing: Bool
  let action: () -> Void

  func body(content: Content) -> some View {
    content.toolbar {
      ToolbarItem(placement: .bottomBar) {
        Button(action: action) {
          if refreshing { ProgressView() } else { Image(systemName: "arrow.clockwise") }
        }
        .disabled(!WatchHomeRefresh.manualRefreshAllowed(inFlight: refreshing))
        .accessibilityLabel(WatchHomeText.text(.refresh))
      }
    }
  }
}

extension View {
  /// The refresh button of a page that reads on its own (the device detail).
  func refreshButton(refreshing: Bool, action: @escaping () -> Void) -> some View {
    modifier(RefreshButton(refreshing: refreshing, action: action))
  }

  @MainActor func refreshButton(_ model: WatchHomeModel) -> some View {
    refreshButton(refreshing: model.refreshing) { model.manualRefresh() }
  }
}

/// A page's chrome: its title in the navigation bar, then a notice for what is not a list, else the content. The rows
/// live in a `List` (lazy, swipe actions); `grid` draws the content as a lazy two-column grid instead.
private struct PageFrame<Content: View>: View {
  @ObservedObject var model: WatchHomeModel
  let title: String
  let emptyText: String
  let state: WatchPageState
  var grid = false
  @ViewBuilder let content: Content

  var body: some View {
    Group {
      switch state {
      case .rows:
        if grid {
          ScrollView {
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 6), GridItem(.flexible(), spacing: 6)], spacing: 6) {
              content
            }
            .padding(.horizontal, 4)
          }
        } else {
          List { content }
        }
      default:
        ScrollView {
          VStack(alignment: .leading, spacing: 8) { notices }.padding(.horizontal, 4)
        }
      }
    }
    .navigationTitle(title)
    .refreshButton(model)
  }

  @ViewBuilder private var notices: some View {
    switch state {
    case .loading: ProgressView().frame(maxWidth: .infinity)
    case .rows: EmptyView()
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

  private func notice(_ text: String, symbol: String? = nil) -> some View {
    Label { Text(text) } icon: { if let symbol { Image(systemName: symbol) } }
      .font(.footnote).foregroundStyle(Color.secondary)
  }
}

@MainActor private func rows(
  _ tiles: [WatchTile], model: WatchHomeModel, favourites: WatchFavouritesModel
) -> some View {
  ForEach(tiles) { tile in
    TileRow(controller: model.controller, tile: tile, favourites: favourites, thumbnailEpoch: model.thumbnailEpoch)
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
    // The phone's arrangement over the hub's list: one ordering rule, the phone's own.
    let ids = WatchCameraOrder.apply(model.sections?.cameras ?? [], order: favourites.cameraOrder)
    let tiles = WatchHomeRows.tiles(ids: ids, pool: model.pool)
    PageFrame(
      model: model, title: WatchHomeText.text(.cameras), emptyText: WatchHomeText.text(.emptyCameras),
      state: WatchHomePage.state(
        load: model.load, answered: model.sections != nil && WatchHomeRows.answered(ids: ids, pool: model.pool),
        rowCount: tiles.count)
    ) { rows(tiles, model: model, favourites: favourites) }
  }
}

/// The rooms as blocks: a tap opens the room's device list. Each block draws the room's own icon from the hub.
private struct RoomsPage: View {
  @ObservedObject var model: WatchHomeModel
  @ObservedObject var favourites: WatchFavouritesModel

  var body: some View {
    let list = model.sections?.rooms ?? []
    PageFrame(
      model: model, title: WatchHomeText.text(.rooms), emptyText: WatchHomeText.text(.emptyRooms),
      state: WatchHomePage.state(load: model.load, answered: model.sections != nil, rowCount: list.count), grid: true
    ) {
      ForEach(list) { room in
        NavigationLink { RoomDetail(model: model, favourites: favourites, room: room) } label: {
          SectionBlock(catalogKey: room.icon, title: room.name, role: WatchHomeSection.rooms.role)
        }
        .buttonStyle(.plain)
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
  @State private var selected = WatchDeviceSelection.none
  @State private var picking = false

  var body: some View {
    let ids = model.sections?.devices ?? []
    let tiles = WatchHomeRows.tiles(ids: ids, pool: model.pool)
    let present = WatchDeviceKinds.groups(tiles).map(\.kind)
    let rooms = model.sections?.rooms ?? []
    // A type or a room that left the list (the filter outlived its devices) falls back to unconstrained.
    let active = selected.effective(presentKinds: present, rooms: rooms)
    let groups = WatchDeviceKinds.groups(active.apply(tiles, rooms: rooms))
    PageFrame(
      model: model, title: WatchHomeText.text(.devices), emptyText: WatchHomeText.text(.emptyDevices),
      state: WatchHomePage.state(
        load: model.load, answered: model.sections != nil && WatchHomeRows.answered(ids: ids, pool: model.pool),
        rowCount: tiles.count)
    ) {
      ForEach(groups) { group in
        Section(WatchHomeText.text(.kind(group.kind))) { rows(group.tiles, model: model, favourites: favourites) }
      }
    }
    .toolbar {
      if WatchDeviceSelection.offered(presentKinds: present, rooms: rooms) {
        ToolbarItem(placement: .topBarTrailing) {
          Button { picking = true } label: {
            // Filled and in the accent while a filter narrows the list.
            Image(systemName: active.isActive ? "line.3.horizontal.decrease.circle.fill" : "line.3.horizontal.decrease.circle")
              .foregroundStyle(active.isActive ? WatchPalette.primary : Color.primary)
          }
          .accessibilityLabel(WatchHomeText.text(.filters))
        }
      }
    }
    .sheet(isPresented: $picking) {
      DeviceFilterSheet(present: present, rooms: rooms, selected: $selected, dismiss: { picking = false })
    }
  }
}

/// The filters sheet (planning#1350): TYPE and ROOM sections with a checkmark on the chosen row, "Reset filters" at the
/// bottom and "Done" to close. Picking the chosen row again clears it. The page behind it shows no filter text: the
/// toolbar icon is the only sign.
private struct DeviceFilterSheet: View {
  let present: [String]
  let rooms: [WatchRoom]
  @Binding var selected: WatchDeviceSelection
  let dismiss: () -> Void

  var body: some View {
    NavigationStack {
      List {
        if WatchDeviceFilter.offered(present: present) {
          Section(WatchHomeText.text(.kindFilter)) {
            ForEach(present, id: \.self) { kind in
              row(WatchHomeText.text(.kind(kind)), on: selected.kind == kind) { selected = selected.pickingKind(kind) }
            }
          }
        }
        if !rooms.isEmpty {
          Section(WatchHomeText.text(.roomFilter)) {
            ForEach(rooms) { room in
              row(room.name, on: selected.roomID == room.id) { selected = selected.pickingRoom(room.id) }
            }
          }
        }
        Button(role: .destructive) { selected = .none } label: {
          Text(WatchHomeText.text(.resetFilter)).frame(maxWidth: .infinity)
        }
        .disabled(!selected.isActive)
      }
      .navigationTitle(WatchHomeText.text(.filters))
      .toolbar {
        ToolbarItem(placement: .confirmationAction) {
          Button(WatchHomeText.text(.filtersDone), action: dismiss)
        }
      }
    }
  }

  private func row(_ title: String, on: Bool, action: @escaping () -> Void) -> some View {
    Button(action: action) {
      HStack {
        Text(title).fixedSize(horizontal: false, vertical: true)
        Spacer()
        if on { Image(systemName: "checkmark").foregroundStyle(WatchPalette.primary) }
      }
    }
  }
}
