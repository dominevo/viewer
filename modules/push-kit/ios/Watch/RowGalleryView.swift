#if DEBUG
  import SwiftUI

  /// Diagnostic only (planning#1382): the real device row, the detail hero and the container page drawn from fixture tiles,
  /// so every glyph state can be looked at in the simulator without a hub or a pairing. A tap on a glyph still goes
  /// through the real controller, which finds no hub and answers "did not respond"; the favourites are an in-memory list.
  struct RowGalleryView: View {
    private enum Page: Hashable {
      case detail(Int)
      case container(Int)
    }

    @StateObject private var controller = WatchRowController()
    @StateObject private var favourites = WatchFavouritesModel(preview: [RowFixtures.favouriteId])
    @State private var page: Page?

    var body: some View {
      List {
        Section("Refresh placement") {
          ForEach(RefreshProbePage.Shape.allCases) { shape in
            NavigationLink(shape.rawValue) { RefreshProbePage(shape: shape) }
          }
        }
        ForEach(RowFixtures.rows) { tile in
          TileRow(controller: controller, tile: tile, favourites: favourites)
        }
      }
      .navigationTitle("Row gallery")
      .navigationDestination(item: $page) { page in
        switch page {
        case .detail(let id): GalleryDetail(controller: controller, favourites: favourites, tile: RowFixtures.tile(id))
        case .container(let id): GalleryContainer(controller: controller, favourites: favourites, containerId: id)
        }
      }
      .tileConfirmSheet(controller)
      .onAppear {
        controller.onOpenDetail = { tile, _ in
          guard case .device(let id) = tile.ref else { return }
          page = RowFixtures.containers.contains { $0.id == id } ? .container(id) : .detail(id)
        }
      }
    }
  }

  /// The detail page's top, as `WatchDeviceDetailView` draws it, over the fixture (no detail read).
  private struct GalleryDetail: View {
    @ObservedObject var controller: WatchRowController
    let favourites: WatchFavouritesModel
    let tile: WatchTile

    var body: some View {
      List {
        TileRow(controller: controller, tile: tile, hero: true).listRowBackground(Color.clear)
        if case .device(let id) = tile.ref { FavouriteToggle(deviceId: id, favourites: favourites) }
      }
      .navigationTitle(tile.name)
    }
  }

  /// A container page: the primary child as the hero, then the others as rows and the star, over the fixture (no detail read).
  private struct GalleryContainer: View {
    @ObservedObject var controller: WatchRowController
    let favourites: WatchFavouritesModel
    let containerId: Int

    var body: some View {
      let page = RowFixtures.containers.first { $0.id == containerId }.map {
        WatchContainers.page($0, pool: RowFixtures.pool)
      }
      List {
        if let primary = page?.primary {
          TileRow(controller: controller, tile: primary, favourites: favourites, hero: true)
        }
        if let others = page?.others, !others.isEmpty {
          Section(WatchHomeText.text(.containerChildren)) {
            ForEach(others) { TileRow(controller: controller, tile: $0, favourites: favourites) }
          }
        }
        if case .device(let id) = page?.primary?.ref { FavouriteToggle(deviceId: id, favourites: favourites) }
      }
      .navigationTitle(RowFixtures.tile(containerId).name)
    }
  }

  /// The refresh button's placement over every page shape (a List, a ScrollView, a List with a trailing filter), with the
  /// real `refreshButton` modifier and no hub.
  private struct RefreshProbePage: View {
    enum Shape: String, CaseIterable, Identifiable {
      case list = "Refresh: list"
      case scroll = "Refresh: scroll"
      case filtered = "Refresh: list + filter"
      var id: String { rawValue }
    }

    let shape: Shape

    var body: some View {
      ScrollViewReader { proxy in
        Group {
          switch shape {
          case .scroll:
            ScrollView {
              VStack(spacing: 6) {
                ForEach(1...14, id: \.self) { Text("Row \($0)").frame(maxWidth: .infinity, minHeight: 44).background(.gray.opacity(0.3)).id($0) }
              }
              .padding(.horizontal, 4)
            }
          default: List { ForEach(1...14, id: \.self) { Text("Row \($0)").id($0) } }
          }
        }
        // The end of the content: the last row must sit fully above the button.
        .onAppear { proxy.scrollTo(14, anchor: .bottom) }
      }
      .navigationTitle(shape.rawValue)
      .refreshButton(refreshing: false) {}
      .toolbar {
        if shape == .filtered {
          ToolbarItem(placement: .topBarTrailing) { CatalogGlyph(key: "list-filter", side: 20) }
        }
      }
    }
  }

  /// The fixture tiles: one per glyph state the design lists. Icons are catalog keys; tones and states are the hub's.
  private enum RowFixtures {
    static let favouriteId = 103
    static let containers = [WatchContainer(id: 120, primaryChildId: 121, childIds: [121, 122, 123])]

    static let rows: [WatchTile] = [
      tile(101), tile(102), tile(103), tile(104), tile(105), tile(106), tile(107), tile(108), tile(109), tile(110), tile(120),
    ]

    static var pool: WatchTilePool {
      var pool = WatchTilePool()
      let ids = containers.flatMap(\.childIds)
      pool.apply(ids: ids, answer: .tiles(ids.map { tile($0) }, revision: "gallery"))
      return pool
    }

    private static func action(_ id: String, _ label: String, confirm: WatchTileConfirm? = nil) -> WatchTileAction {
      WatchTileAction(id: id, label: label, confirm: confirm, needsInput: false, local: false)
    }

    private static func make(
      _ id: Int, kind: String, name: String, text: String, state: String, tone: WatchTileTone, icon: String,
      primary: WatchTileAction?, guarded: Bool = false, animation: WatchTileAnimation = .none,
      value: String? = nil, secondary: [WatchTileSecondary] = []
    ) -> WatchTile {
      WatchTile(
        ref: .device(id), authority: id, kind: kind, name: name, stateText: text, value: value, tone: tone, guarded: guarded,
        primary: primary, primaryGated: false, secondary: secondary, icon: icon, state: state, animation: animation)
    }

    static func tile(_ id: Int) -> WatchTile {
      switch id {
      case 101: return make(101, kind: "light", name: "Living room ceiling light", text: "On", state: "on", tone: .warning, icon: "lightbulb", primary: action("turnOff", "Turn off"))
      case 102: return make(102, kind: "light", name: "Kitchen light", text: "Off", state: "off", tone: .muted, icon: "lightbulb", primary: action("turnOn", "Turn on"))
      case 103: return make(103, kind: "light", name: "Favourite hallway light with a rather long name", text: "On", state: "on", tone: .warning, icon: "lightbulb", primary: action("turnOff", "Turn off"))
      case 104: return make(104, kind: "switch", name: "Coffee machine plug", text: "On", state: "on", tone: .success, icon: "plug", primary: action("turnOff", "Turn off"))
      case 105: return make(105, kind: "lock", name: "Front door", text: "Locked", state: "locked", tone: .success, icon: "lock", primary: action("unlock", "Unlock", confirm: .unlock), guarded: true)
      case 106: return make(106, kind: "cover", name: "Bedroom shutter", text: "Opening", state: "moving", tone: .info, icon: "blinds", primary: action("stop", "Stop"), animation: .spin, value: nil, secondary: [.position(value: 40, canStop: true)])
      case 107:
        return make(
          107, kind: "climate", name: "Hallway thermostat", text: "Heating", state: "heat", tone: .heat, icon: "thermometer",
          primary: action("turnOff", "Turn off"), value: "21°",
          secondary: [
            .modes(current: "heat", options: [WatchTileModeOption(value: "heat", label: "Heat"), WatchTileModeOption(value: "cool", label: "Cool")]),
            .setpoint(value: 21, unit: "°C", min: 16, max: 30, step: 0.5),
          ])
      case 108: return make(108, kind: "sensor-measurement", name: "Garage temperature", text: "Normal", state: "normal", tone: .success, icon: "thermometer", primary: nil, value: "18°")
      case 109: return make(109, kind: "light", name: "Hallway light", text: "Unknown", state: "unknown", tone: .muted, icon: "lightbulb", primary: nil)
      case 110: return make(110, kind: "light", name: "Garden light", text: "Offline", state: "offline", tone: .muted, icon: "lightbulb", primary: nil)
      case 120: return make(120, kind: "climate", name: "Air conditioner container", text: "Cooling", state: "cool", tone: .info, icon: "thermometer", primary: action("turnOff", "Turn off"), value: "24°")
      case 121: return make(121, kind: "climate", name: "Air conditioner", text: "Cooling", state: "cool", tone: .info, icon: "thermometer", primary: action("turnOff", "Turn off"), value: "24°")
      case 122: return make(122, kind: "switch", name: "Air conditioner power", text: "On", state: "on", tone: .success, icon: "plug", primary: action("turnOff", "Turn off"))
      default: return make(123, kind: "light", name: "Air conditioner display", text: "Off", state: "off", tone: .muted, icon: "lightbulb", primary: action("turnOn", "Turn on"))
      }
    }
  }
#endif
