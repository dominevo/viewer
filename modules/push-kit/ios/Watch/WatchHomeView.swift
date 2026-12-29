import SwiftUI

/// The watch's home (planning#1342): a NavigationStack whose root is a 2-column grid of section blocks (favourites,
/// cameras, rooms, devices) and a full-width settings block. Each section is a pushed page with the standard back;
/// a section's own settings sit in its top-right corner (the devices filter), the app's settings in the Settings
/// section. Every list is lazy. A page draws only what the hub answered; not-yet-known is a spinner.
struct WatchHomeView: View {
  /// The hub this home is drawn for, also its identity (`DominevoWatchApp`).
  let hub: WatchShownHub
  @StateObject private var model = WatchHomeModel()
  @ObservedObject private var favourites = WatchFavouritesModel.shared
  @ObservedObject private var pairing = WatchPairingStatus.shared
  @Environment(\.scenePhase) private var scenePhase
  @State private var liveSession: WatchFullScreenLive?
  /// The widget's link this home is opening, and the page the last one opened.
  @State private var links = WatchLinkFlow()
  /// Every pushed page, one path: Back pops exactly one entry.
  @State private var path: [WatchRoute] = []
  @ObservedObject private var inbox = WatchNotificationInbox.shared
  /// The notification whose device kind is being asked of the hub.
  @State private var lookingUp: String?
  /// The lookup in flight, cancelled when the hub is about to change.
  @State private var lookup: Task<Void, Never>?

  /// The pairing changed and this home is being replaced: the one that replaces it takes what waits.
  private var isShown: Bool { pairing.shown == hub }

  /// Opens what a widget's tap asked for: the device's own page, or a container's page. Until the hub listed its devices
  /// the link waits on a page of its own, which says why when it cannot go on; the device's page takes its place when the
  /// list arrives. Nothing runs.
  private func resolveLink() {
    guard isShown, let step = links.resolve(containers: model.sections?.containers, load: model.load, path: path) else { return }
    if step.endsLive { endLive() }
    if step.path != path { path = step.path }
    if let opened = step.opened { inbox.settle(opened) }
  }

  private func pathChanged() {
    guard isShown, let left = links.pathChanged(path) else { return }
    inbox.settle(left)
  }

  /// Ends the live view that is up, and forgets it: the sheet's content ends the session it was drawn for when it
  /// disappears, so the sheet itself never ends "whatever is current".
  private func endLive() {
    liveSession?.end()
    liveSession = nil
  }

  /// A notification's opening, planned apart from the views (`WatchNotificationOpen.plan`): the live view that is up ends
  /// first, then the path is set from the home, so Back returns there. Nothing runs. A camera opens its live view on the
  /// notification's own hub, any other device its page; an unknown kind is asked of that hub first, and the link stays in
  /// the inbox until it is claimed, so a home rebuilt meanwhile asks again instead of losing it.
  private func open(_ opening: WatchNotificationOpen.Opening, link: WatchNotificationLink) {
    if case .lookup(let device, let hub, _) = opening {
      guard lookingUp != link.notificationId else { return }
      lookingUp = link.notificationId
      lookup = Task {
        let kind = await WatchDeviceKindLookup.kind(of: device, hub: hub)
        // Cancelled by a hub switch: this home is going away, the one that replaces it reads the link and asks again.
        guard !Task.isCancelled else { return }
        if lookingUp == link.notificationId { lookingUp = nil }
        land(WatchNotificationOpen.afterLookup(link, kind: kind), link: link)
      }
      return
    }
    land(opening, link: link)
  }

  private func land(_ opening: WatchNotificationOpen.Opening, link: WatchNotificationLink) {
    // Claimed once: a lookup that finishes after a newer notification replaced this link, or after another home claimed it,
    // lands nothing.
    guard inbox.claim(link) else { return }
    let plan = WatchNotificationOpen.plan(opening, liveUp: liveSession != nil)
    if plan.endsLive { endLive() }
    if let path = plan.path { self.path = path }
    if let live = plan.live { liveSession = WatchFullScreenLive(deviceId: live.device, tileTalk: nil, hub: live.hub) }
  }

  private func takeOpening() {
    guard isShown else { return }
    switch inbox.current(on: hub) {
    case .notification(let link):
      links.giveUp()
      open(WatchNotificationOpen.opening(link), link: link)
    case .link(let link):
      links.take(link)
      resolveLink()
    case nil: return
    }
  }

  var body: some View {
    NavigationStack(path: $path) {
      HomeGrid()
        .navigationDestination(for: WatchRoute.self) { route in
          switch route {
          case .section(let section):
            switch section {
            case .favourites: FavouritesPage(model: model, favourites: favourites)
            case .cameras: CamerasPage(model: model, favourites: favourites)
            case .rooms: RoomsPage(model: model, favourites: favourites)
            case .devices: DevicesPage(model: model, favourites: favourites)
            case .settings: SettingsPage()
            }
          case .room(let id): RoomDetail(model: model, favourites: favourites, roomId: id)
          case .container(let id): ContainerPage(model: model, favourites: favourites, containerId: id)
          // Keyed by the route: a link that replaces the page on screen never shows the first device's content.
          case .device(let id): WatchDeviceDetailView(deviceId: id, poolTile: model.pool.tile(id)).id(route)
          case .deviceFocused(let id, let focus):
            WatchDeviceDetailView(deviceId: id, poolTile: model.pool.tile(id), focus: focus).id(route)
          case .deviceChosen(let id, let from, let focus):
            WatchDeviceDetailView(deviceId: id, poolTile: model.pool.tile(from), choiceFrom: from, focus: focus).id(route)
          case .linkWait(let id): LinkWaitPage(model: model, deviceId: id)
          case .diagnostics: DiagnosticsView()
          case .walkie: WalkiePage()
          case .talk(let target): WalkieTargetPage(target: target)
          // Keyed by the notification: a second one never shows the first's content.
          case .notification(let id): NotificationPage(id: id, path: $path).id(id)
          case .notificationReview(let id): ReviewPage(id: id, path: $path).id(id)
          case .notifiedDevice(let id, let hub): WatchDeviceDetailView(deviceId: id, poolTile: nil, hub: hub)
          }
        }
    }
    .tileConfirmSheet(model.controller)
    .sheet(item: $liveSession) { session in
      LiveFullScreenView(live: session.live, talk: session.talk, listen: session.listen, tileTalk: session.tileTalk)
        .onAppear { session.live.tap() }
        .onDisappear { session.end() }
    }
    .onAppear {
      model.controller.onOpenLive = { tile in
        guard case .device(let id) = tile.ref else { return }
        liveSession = WatchFullScreenLive(deviceId: id, tileTalk: tile.talk)
      }
      model.controller.onOpenDetail = { tile, focus in
        guard case .device(let id) = tile.ref else { return }
        path.append(WatchRoute.opening(id, containers: model.sections?.containers ?? [], focus: focus, choiceFrom: tile.choiceFrom))
      }
      model.refresh()
      takeOpening()
    }
    .onChange(of: inbox.pending) { takeOpening() }
    .onDisappear { model.sceneEnded() }
    // The hub is about to change: a live view or a walkie on the old hub ends before the models are rebuilt.
    .onReceive(NotificationCenter.default.publisher(for: .watchHubWillSwitch)) { _ in
      endLive()
      lookup?.cancel()
      lookingUp = nil
      model.sceneEnded()
      Task { @MainActor in WalkieWatch.shared.release() }
    }
    // The phone pairs the watch while the home is open: the pairing flag, not only appearing, starts the refresh.
    .onChange(of: pairing.paired) {
      if WatchHomeRefresh.shouldRefresh(on: .pairingChanged, load: model.load) { model.refresh() }
    }
    .onChange(of: scenePhase) { _, phase in
      guard phase == .active, WatchHomeRefresh.shouldRefresh(on: .sceneActive, load: model.load) else { return }
      model.refresh()
    }
    .onChange(of: model.sections) { resolveLink() }
    .onChange(of: model.load) { resolveLink() }
    .onChange(of: path) { pathChanged() }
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
  /// A key of the generated icon catalog.
  let icon: String
  let title: String
  /// The section's colour (planning#1350); nil is the neutral block (settings).
  let role: PaletteRole?

  init(catalogKey: String, title: String, role: PaletteRole?) {
    icon = catalogKey
    self.title = title
    self.role = role
  }

  private var tint: Color { role.map { WatchPalette.role($0) } ?? WatchPalette.primary }

  var body: some View {
    VStack(spacing: 4) {
      CatalogGlyph(key: icon).foregroundStyle(tint)
      Text(title).font(.footnote.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.7)
    }
    .frame(maxWidth: .infinity, minHeight: 64)
    .background(
      role.map { WatchPalette.role($0, opacity: 0.22) } ?? WatchPalette.surface,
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
          NavigationLink(value: WatchRoute.section(section)) {
            SectionBlock(catalogKey: section.icon, title: sectionTitle(section), role: section.role)
          }
            .buttonStyle(.plain)
        }
      }
      // The household walkie (planning#1305): a full-width block like settings, outside `gridSections`.
      NavigationLink(value: WatchRoute.walkie) {
        SectionBlock(catalogKey: "mic", title: WalkieText.title(), role: nil)
      }
      .buttonStyle(.plain)
      .padding(.top, 6)
      NavigationLink(value: WatchRoute.section(.settings)) {
        SectionBlock(catalogKey: WatchHomeSection.settings.icon, title: sectionTitle(.settings), role: nil)
      }
      .buttonStyle(.plain)
      .padding(.top, 6)
    }
    .padding(.horizontal, 4)
    // The app's name beside the clock; the product name is the same in every language.
    .navigationTitle(WatchHomeText.appName)
  }
}

/// The app's own settings section: the diagnostics and the installed version.
private struct SettingsPage: View {
  @ObservedObject private var pairing = WatchPairingStatus.shared

  var body: some View {
    List {
      // Only with two or more hubs: one hub has nothing to pick. Tapping a row makes that hub the one the app shows.
      if pairing.hubs.count >= 2 {
        Section(WatchHomeText.text(.hubs)) {
          ForEach(pairing.hubs) { hub in
            Button {
              Task { await WatchHub.shared.select(hubId: hub.hubId) }
            } label: {
              HStack {
                CatalogLabel(hub.title, key: "server")
                if hub.isActive {
                  Spacer()
                  CatalogGlyph(key: "check", side: 14)
                }
              }
            }
            .accessibilityAddTraits(hub.isActive ? .isSelected : [])
          }
        }
      }
      NavigationLink(value: WatchRoute.diagnostics) {
        CatalogLabel(WatchHomeText.text(.diagnostics), key: "stethoscope")
      }
      LabeledContent(WatchHomeText.text(.version), value: WatchAppVersion.display(info: Bundle.main.infoDictionary))
    }
    .navigationTitle(WatchHomeText.text(.settings))
  }
}

/// Where a widget's tap waits for the hub's list of devices: a spinner, or why there is none (no access, not paired, the
/// hub not reachable, with Retry). The device's page replaces it as soon as the list arrives.
private struct LinkWaitPage: View {
  @ObservedObject var model: WatchHomeModel
  let deviceId: Int

  var body: some View {
    PageFrame(
      model: model, title: model.pool.tile(deviceId)?.name ?? "", emptyText: "", state: WatchLinkPath.waitState(load: model.load)
    ) { EmptyView() }
  }
}

/// The models of one full-screen live view, made when a camera row is tapped (the explicit Live tap).
final class WatchFullScreenLive: Identifiable {
  let id = UUID()
  let live: WatchLiveModel
  let talk: WatchTalkModel
  let listen: WatchListenModel
  let tileTalk: Bool?

  /// `tileTalk` is the tile's flag; nil (opened from a notification) leaves the session's own flag to decide.
  @MainActor init(deviceId: Int, tileTalk: Bool?, hub: WatchHubTarget = .active) {
    self.tileTalk = tileTalk
    live = WatchLiveModel(deviceId: deviceId, asleep: nil, hub: hub)
    talk = WatchTalkModel(deviceId: deviceId, hub: hub)
    listen = WatchListenModel(deviceId: deviceId, hub: hub)
  }

  @MainActor func end() {
    live.stop()
    talk.sceneEnded()
    listen.sceneEnded()
  }
}

// MARK: Pages

/// The refresh of every page that reads from the hub (the lists, the detail, the page a widget's tap waits on, the walkie targets), one
/// placement: the bottom bar, so it never competes with the back button (leading) or the devices filter (trailing). A
/// page with nothing to read (the home, which only navigates, settings, diagnostics, the live view) has none. The bar
/// floats over the content, so the modifier reserves `reservedHeight` at the end of the page's content (a bottom safe
/// area inset, which List and ScrollView both honour): the last row is never covered. A spinner replaces the glyph
/// while the read is going and the button is disabled.
struct RefreshButton: ViewModifier {
  let refreshing: Bool
  let action: () -> Void

  /// The floating button's height with its margin.
  static let reservedHeight: CGFloat = 44

  func body(content: Content) -> some View {
    content
      .safeAreaInset(edge: .bottom, spacing: 0) { Color.clear.frame(height: Self.reservedHeight) }
      .toolbar {
        ToolbarItem(placement: .bottomBar) {
          Button(action: action) {
            if refreshing { ProgressView() } else { CatalogGlyph(key: "refresh-cw", side: 18) }
          }
          .disabled(!WatchHomeRefresh.manualRefreshAllowed(inFlight: refreshing))
          .accessibilityLabel(WatchHomeText.text(.refresh))
        }
      }
  }
}

extension View {
  /// The refresh button of any page that reads from the hub: `refreshing` drives the spinner and `action` is the read
  /// (the device detail, the walkie pages and the home's `PageFrame`).
  func refreshButton(refreshing: Bool, action: @escaping () -> Void) -> some View {
    modifier(RefreshButton(refreshing: refreshing, action: action))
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
  /// A read of the page's own is going, beside the home's (a container's detail).
  var alsoRefreshing = false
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
    .refreshButton(refreshing: model.refreshing || alsoRefreshing) { model.manualRefresh() }
  }

  @ViewBuilder private var notices: some View {
    switch state {
    case .loading: ProgressView().frame(maxWidth: .infinity)
    case .rows: EmptyView()
    case .empty: notice(emptyText)
    case .unauthorized: notice(WatchHomeText.text(.unauthorized), icon: "smartphone")
    case .notPaired: notice(WatchText.text(.pairWatch), icon: "smartphone")
    case .unreachable(let failure):
      notice(WatchText.text(.homeUnreachable), icon: "wifi-off")
      if let failure {
        Text(WatchNetText.reason(failure.kind, code: failure.code)).font(.caption2).foregroundStyle(WatchPalette.muted)
        if let hint = WatchNetText.hint(failure.kind) {
          Text(hint).font(.caption2).foregroundStyle(WatchPalette.muted)
        }
      }
      Button(WatchRowText.text(.retry)) { model.refresh() }
    }
  }

  private func notice(_ text: String, icon: String? = nil) -> some View {
    Label { Text(text) } icon: { if let icon { CatalogGlyph(key: icon, side: 16) } }
      .font(.footnote).foregroundStyle(WatchPalette.muted)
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
        NavigationLink(value: WatchRoute.room(room.id)) {
          SectionBlock(catalogKey: room.icon, title: room.name, role: WatchHomeSection.rooms.role)
        }
        .buttonStyle(.plain)
      }
    }
  }
}

/// A room's page is the Devices composition over the room's own devices: the same kind sections and rows and the type
/// filter; the room filter is not offered (the page is one room already).
private struct RoomDetail: View {
  @ObservedObject var model: WatchHomeModel
  @ObservedObject var favourites: WatchFavouritesModel
  let roomId: String

  var body: some View {
    let room = model.sections?.rooms.first { $0.id == roomId }
    DeviceListPage(
      model: model, favourites: favourites, title: room?.name ?? "", emptyText: WatchHomeText.text(.emptyRoom),
      ids: room?.deviceIds ?? [], rooms: [], listed: model.sections != nil)
  }
}

private struct DevicesPage: View {
  @ObservedObject var model: WatchHomeModel
  @ObservedObject var favourites: WatchFavouritesModel

  var body: some View {
    DeviceListPage(
      model: model, favourites: favourites, title: WatchHomeText.text(.devices),
      emptyText: WatchHomeText.text(.emptyDevices), ids: model.sections?.devices ?? [],
      rooms: model.sections?.rooms ?? [], listed: model.sections != nil)
  }
}

/// A container is one device (planning#1382, #1735): its page draws the hero (the big glyph is the primary action) and the
/// whole detail of the device on top, the container itself or its primary child, then the other children as rows under a
/// header, then the star.
private struct ContainerPage: View {
  @ObservedObject var model: WatchHomeModel
  @ObservedObject var favourites: WatchFavouritesModel
  let containerId: Int

  var body: some View {
    let container = model.sections.flatMap { WatchContainers.container(containerId, in: $0.containers) }
    let page = container.map { WatchContainers.page($0, pool: model.pool) }
    let count = (page?.others.count ?? 0) + (page?.primary == nil ? 0 : 1)
    let title = model.pool.tile(containerId)?.name ?? ""
    let state = WatchHomePage.state(
      load: model.load, answered: container.map { WatchContainers.answered($0, pool: model.pool) } ?? false, rowCount: count)
    if let primary = page?.primary, let target = WatchContainers.detailTarget(of: primary) {
      // Keyed by the device on top: when the hub names another one, its detail is read afresh.
      ContainerDetailPage(
        model: model, favourites: favourites, title: title, state: state, top: primary, target: target,
        others: page?.others ?? []
      ).id(target)
    } else {
      PageFrame(model: model, title: title, emptyText: WatchHomeText.text(.emptyDevices), state: state) {
        ContainerChildren(model: model, favourites: favourites, others: page?.others ?? [])
      }
    }
  }
}

/// The page of a container whose top device is known. It owns the read of that device's detail, so the hero and the
/// children stay on screen whatever becomes of it.
private struct ContainerDetailPage: View {
  @ObservedObject var model: WatchHomeModel
  @ObservedObject var favourites: WatchFavouritesModel
  @StateObject private var detail: WatchDetailModel
  let title: String
  let state: WatchPageState
  let top: WatchTile
  let others: [WatchTile]

  init(
    model: WatchHomeModel, favourites: WatchFavouritesModel, title: String, state: WatchPageState, top: WatchTile,
    target: WatchDetailTarget, others: [WatchTile]
  ) {
    self.model = model
    self.favourites = favourites
    self.title = title
    self.state = state
    self.top = top
    self.others = others
    _detail = StateObject(wrappedValue: Self.detail(target, top: top, home: model))
  }

  /// The detail's hero stands in for the home's row: it opens the same live view, a run repaints the home's tile too, and
  /// a swipe button's control is on this very page.
  private static func detail(_ target: WatchDetailTarget, top: WatchTile, home: WatchHomeModel) -> WatchDetailModel {
    let detail = WatchDetailModel(deviceId: target.deviceId, poolTile: top, choiceFrom: target.choiceFrom)
    detail.heroController.onOpenLive = home.controller.onOpenLive
    detail.heroController.onFocusControl = { [weak detail] in detail?.focus = $0 }
    detail.onSettled = { [weak home] tile, outcome in home?.settled(tile, outcome) }
    return detail
  }

  var body: some View {
    ScrollViewReader { proxy in
      PageFrame(
        model: model, title: title, emptyText: WatchHomeText.text(.emptyDevices), state: state,
        alsoRefreshing: detail.refreshing
      ) {
        // The detail's tile once it was read, else the pool's: a hero is always there.
        TileRow(controller: detail.heroController, tile: detail.state.detail?.tile ?? top, favourites: favourites, hero: true)
          .tileConfirmSheet(detail.heroController)
        DetailUnderHero(model: detail, hasMoreBelow: !others.isEmpty)
        ContainerChildren(model: model, favourites: favourites, others: others)
        FavouriteToggle(deviceId: detail.deviceId, favourites: favourites)
      }
      .goingToFocus(detail, proxy)
    }
    .detailPage(detail)
    // The home's read (the refresh button, the wrist raised) covers the whole page: the detail is read with it.
    .onChange(of: model.thumbnailEpoch) { detail.followHome() }
  }
}

/// The other devices of a container, under their header.
private struct ContainerChildren: View {
  @ObservedObject var model: WatchHomeModel
  @ObservedObject var favourites: WatchFavouritesModel
  let others: [WatchTile]

  var body: some View {
    if !others.isEmpty {
      Section(WatchHomeText.text(.containerChildren)) { rows(others, model: model, favourites: favourites) }
    }
  }
}

/// The one list of devices (kind sections, rows, type filter) of the Devices page and of a room. `rooms` is what the
/// room filter offers: empty inside a room.
private struct DeviceListPage: View {
  @ObservedObject var model: WatchHomeModel
  @ObservedObject var favourites: WatchFavouritesModel
  let title: String
  let emptyText: String
  let ids: [Int]
  let rooms: [WatchRoom]
  /// The hub listed the sections the ids come from.
  let listed: Bool
  @State private var selected = WatchDeviceSelection.none
  @State private var picking = false

  var body: some View {
    let tiles = WatchHomeRows.tiles(ids: ids, pool: model.pool)
    let present = WatchDeviceKinds.groups(tiles).map(\.kind)
    // A type or a room that left the list (the filter outlived its devices) falls back to unconstrained.
    let active = selected.effective(presentKinds: present, rooms: rooms)
    let groups = WatchDeviceKinds.groups(active.apply(tiles, rooms: rooms))
    PageFrame(
      model: model, title: title, emptyText: emptyText,
      state: WatchHomePage.state(
        load: model.load, answered: listed && WatchHomeRows.answered(ids: ids, pool: model.pool),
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
            CatalogGlyph(key: "list-filter", side: 20)
              .foregroundStyle(active.isActive ? WatchPalette.primary : WatchPalette.foreground)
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
        if on { CatalogGlyph(key: "check", side: 16).foregroundStyle(WatchPalette.primary) }
      }
    }
  }
}
