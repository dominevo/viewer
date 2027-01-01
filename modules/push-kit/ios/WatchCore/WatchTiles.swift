import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The pure half of the long look's linked-device rows (planning#1282, watch phase N3): the tile the hub's
/// `deviceTiles.getCameraTiles` answers, the requests the watch sends with its own Bearer credential, what a `run`
/// answer means, and the state machine of one row. No network, no UI, no clock.
///
/// Every decoder is tolerant: a field or a value this build does not know is ignored, and a tile it cannot read is
/// dropped, never a crash and never a half-drawn row.

// MARK: Tile

/// How a tile reads, the hub's `HeroTone`; an unknown tone follows the tile's `lit` (`GlyphTone.decode`). Defined in `Core`
/// beside the glyph rule both the watch and the phone's notification extension draw from.
public typealias WatchTileTone = GlyphTone

/// The hub's `TileAnimation`: what a tile's glyph does while the device runs. An unknown value is none.
public typealias WatchTileAnimation = GlyphAnimation

/// What the hub's tile says an action asks before it runs (`TileConfirm`: unlock | disarm | garage-open | garage-close | siren). A kind this
/// build does not know still asks, and reads with the generic consequence.
public enum WatchTileConfirm: String, Equatable, CaseIterable {
  case unlock, disarm, garageOpen = "garage-open", garageClose = "garage-close", siren
  /// A word this build does not know: it still asks.
  case other = ""

  /// The word the hub names this confirmation by (`TileVocabulary.confirms`); nil for `other`, which has none.
  public var word: String? { self == .other ? nil : rawValue }

  static func decode(_ raw: Any?) -> WatchTileConfirm? {
    guard let raw = raw as? String else { return nil }
    return WatchTileConfirm(rawValue: raw) ?? .other
  }
}

/// A tile's button. The watch draws and runs only the primary action.
public struct WatchTileAction: Equatable {
  public let id: String
  public let label: String
  /// The tile's model asks before running it (unlock, disarm, garage open).
  public let confirm: WatchTileConfirm?
  /// The device wants a code the watch cannot carry: the iPhone opens instead of running it.
  public let needsInput: Bool
  /// Runs on the client (a snapshot), never through `run`.
  public let local: Bool

  public var needsConfirm: Bool { confirm != nil }

  public init(id: String, label: String, confirm: WatchTileConfirm?, needsInput: Bool, local: Bool) {
    self.id = id
    self.label = label
    self.confirm = confirm
    self.needsInput = needsInput
    self.local = local
  }
}

/// One option of a `modes` control.
public struct WatchTileModeOption: Equatable {
  public let value: String
  public let label: String

  public init(value: String, label: String) {
    self.value = value
    self.label = label
  }
}

/// A tile's second control, the hub's `TileSecondary` (planning#1342). A `type` this build does not know is skipped on
/// decode. Only `modes` and a stoppable `position` offer a button on a row; the sliders belong to a detail page.
public enum WatchTileSecondary: Equatable {
  case level(value: Double?, step: Int)
  case speed(value: Double?, steps: Int?)
  case position(value: Double?, canStop: Bool)
  case setpoint(value: Double?, unit: String, min: Double, max: Double, step: Double)
  case modes(current: String?, options: [WatchTileModeOption])
}

/// A continuous secondary, by what it drives. `controlRole` is the last segment of the hub's detail control id
/// (`climate.target`, `brightness.level`, `fan.speed`, `cover.position`): the detail page finds the control of the
/// same kind by it.
public enum WatchSecondaryKind: String, Hashable {
  case setpoint, level, speed, position

  public var controlRole: String {
    switch self {
    case .setpoint: return "target"
    case .level: return "level"
    case .speed: return "speed"
    case .position: return "position"
    }
  }

  /// The native-strings key of the swipe button's label.
  public var labelKey: String {
    switch self {
    case .setpoint: return "watch.tiles.secondarySetpoint"
    case .level: return "watch.tiles.secondaryLevel"
    case .speed: return "watch.tiles.secondarySpeed"
    case .position: return "watch.tiles.secondaryPosition"
    }
  }
}

/// An additional action of a row: the hub's `run` takes `action` and, for a value action, `value`.
public struct WatchTileExtra: Equatable, Identifiable {
  /// The action of an extra that is not run on the hub: it opens the device's detail page on a continuous control.
  public static let openDetailAction = "openDetail"

  public let action: String
  public let value: String?
  public let label: String
  /// For an `openDetail` extra: the kind of the continuous secondary. The detail page focuses the control of that kind.
  public let focus: WatchSecondaryKind?

  public var id: String { value.map { "\(action):\($0)" } ?? action }

  /// A button that navigates instead of running: never sent to the hub, never confirmed.
  public var opensDetail: Bool { action == Self.openDetailAction }

  public init(action: String, value: String?, label: String, focus: WatchSecondaryKind? = nil) {
    self.action = action
    self.value = value
    self.label = label
    self.focus = focus
  }
}

/// One linked device or action of the camera, as a row draws it.
public struct WatchTile: Equatable, Identifiable {
  public enum Ref: Equatable {
    case device(Int)
    case action(String)
  }

  public let ref: Ref
  /// The device `run` is called with: the camera for a linked action, else the tile's own device.
  public let authority: Int
  public let kind: String
  /// The hub's role of the kind (`garage`, `door`, `blind`... for a cover). Empty from a body that names none.
  public let role: String
  /// The hub's icon-catalog key for this device (`DeviceTile.icon`, the operator's override already applied), always one
  /// this build can draw: a key it cannot is the neutral circle (`ControlIcon.neutralKey`).
  public let icon: String
  public let name: String
  public let stateText: String
  public let value: String?
  public let tone: WatchTileTone
  /// A lock, gate, garage door or alarm: the watch asks before it runs, whatever the model says.
  public let guarded: Bool
  public let primary: WatchTileAction?
  /// The primary exists but the model gates it: the row is read-only, not broken.
  public let primaryGated: Bool
  /// The tile's other controls, as the hub sent them.
  public let secondary: [WatchTileSecondary]
  /// The device can be talked to (an intercom binding): a surface draws a mic only when true. Absent is false.
  public let talk: Bool
  /// The device has a remote the app opens (`remote.open` on its hero, planning#1416): a surface draws a Remote button only
  /// when true. Absent is false.
  public let remote: Bool
  /// The running-appliance block (planning#1369); nil when the hub sent none.
  public let activity: WatchTileActivity?
  /// The hub's state of the tile (`on`, `off`, `unknown`, `offline`, `moving`...; `TILE_ROLE_STATES`). Empty from a hub
  /// that did not send it (planning#1382): the glyph then reads the tone alone.
  public let state: String
  /// What the device is doing right now (`TileAnimation`): a moving cover or a running appliance. Absent is none.
  public let animation: WatchTileAnimation
  /// The container this tile stands in for (planning#1420): the hub names it so the stored choice of the main value and
  /// controls applies to the detail and the run as it did to the tile. Handed back UNCHANGED as `choiceFrom` on `getDetail`,
  /// `run` and `runControl`; nil (absent) for a tile that stands in for nothing.
  public let choiceFrom: Int?
  /// A fan's oscillation state (planning#1407); nil for a tile that carries none.
  public let oscillation: WatchTileOscillation?
  /// The hub's `lit` (planning#1422): the tile is drawn with a solid icon tile and a solid primary button in `tone`. nil from
  /// a hub that does not say: a surface then keeps the tone as an ink and fills nothing.
  public let lit: Bool?
  /// Both directions of a device whose state is not known (planning#1465): `primary` is nil meanwhile, and a surface draws the
  /// two with neither selected. Empty from a hub that does not say, and for every known state.
  public let pair: [WatchTileAction]
  /// What the hub calls the two buttons of each stepper in the tile's row (`rowActions`), which a surface draws as icons alone.
  public let rowLabels: [WatchTileRowLabel]
  /// The hub sent the tile's temperatures (`thermal`): a thermostat or a water heater that has answered, and no other device.
  public let isThermal: Bool

  /// The hub's words for the `part` button of the stepper that runs `action` (a tile action word); nil when the hub named none.
  public func rowLabel(_ action: String?, _ part: WatchTileRowLabel.Part) -> String? {
    rowLabels.first { $0.action == action && $0.part == part }?.label
  }

  /// The additional actions the row offers, read only from `secondary`: one per mode other than the current one, and a
  /// Stop for a position that can stop, and one opener per continuous secondary when `canOpenDetail` (the surface has a
  /// detail page to open: the detail page's own hero and the long look do not). An absolute level, speed or setpoint
  /// needs no current value, so its opener stays when none was reported (the editor then starts with no value chosen).
  /// A gated tile and a camera offer none.
  public func extras(
    canOpenDetail: Bool = true, preferredLanguages: [String] = Locale.preferredLanguages
  ) -> [WatchTileExtra] {
    guard extrasRunnable else { return [] }
    func opener(_ kind: WatchSecondaryKind) -> [WatchTileExtra] {
      guard canOpenDetail else { return [] }
      let label = NativeText.text(kind.labelKey, [:], preferredLanguages: preferredLanguages)
      return [WatchTileExtra(action: WatchTileExtra.openDetailAction, value: kind.rawValue, label: label, focus: kind)]
    }
    return secondary.flatMap { control -> [WatchTileExtra] in
      switch control {
      case .modes(let current, let options):
        return options.filter { $0.value != current }.map { WatchTileExtra(action: "setMode", value: $0.value, label: $0.label) }
      case .position(_, let canStop):
        let open = opener(.position)
        guard canStop else { return open }
        let label = NativeText.text("watch.tiles.stop", [:], preferredLanguages: preferredLanguages)
        return open + [WatchTileExtra(action: "stop", value: nil, label: label)]
      case .level: return opener(.level)
      case .speed: return opener(.speed)
      case .setpoint: return opener(.setpoint)
      }
    }
  }

  /// An additional action is sent from the wrist: the model does not gate the tile, and it is not a camera.
  public var extrasRunnable: Bool { !primaryGated && !isCamera }

  private static let primaryPairs: [String: String] = [
    "turnOn": "turnOff", "turnOff": "turnOn", "lock": "unlock", "unlock": "lock", "open": "close", "close": "open",
  ]

  /// The tile's primary action, or its opposite for the three pairs the hub accepts as a tile action (the opposite of a
  /// device already in that state is answered ok and runs nothing).
  public func isPrimaryPair(_ action: String) -> Bool {
    guard let primary = primary?.id else { return false }
    return action == primary || Self.primaryPairs[primary] == action
  }

  public var id: String {
    switch ref {
    case .device(let id): return "device:\(id)"
    case .action(let id): return "action:\(id)"
    }
  }

  /// A camera's tile: a tap opens its live view, whatever the tile offers.
  public var isCamera: Bool { kind == "camera" }

  /// A tap runs it on the wrist: a primary the watch can send.
  public var runnable: Bool {
    guard let primary else { return false }
    return !primary.needsInput && !primary.local && !primaryGated
  }

  /// A tap hands the action to the iPhone: it needs input, or runs on the client.
  public var opensPhone: Bool {
    guard let primary else { return false }
    return primary.needsInput || primary.local
  }

  /// A guarded device, or an action whose model asks, goes through the confirm sheet before anything is sent.
  public var needsConfirm: Bool { guarded || (primary?.needsConfirm ?? false) }

  public init(
    ref: Ref, authority: Int, kind: String, name: String, stateText: String, value: String?, tone: WatchTileTone,
    guarded: Bool, primary: WatchTileAction?, primaryGated: Bool, secondary: [WatchTileSecondary] = [], talk: Bool = false, remote: Bool = false,
    icon: String? = nil, activity: WatchTileActivity? = nil, state: String = "", animation: WatchTileAnimation = .none,
    choiceFrom: Int? = nil, oscillation: WatchTileOscillation? = nil, lit: Bool? = nil,
    pair: [WatchTileAction] = [], rowLabels: [WatchTileRowLabel] = [], isThermal: Bool = false, role: String = ""
  ) {
    self.role = role
    self.isThermal = isThermal
    self.lit = lit
    // Fewer than two directions is no pair (the hub's own rule).
    self.pair = pair.count >= 2 ? pair : []
    self.rowLabels = rowLabels
    self.oscillation = oscillation
    self.choiceFrom = choiceFrom
    self.activity = activity
    self.state = state
    self.animation = animation
    self.icon = WatchTileIcon.key(icon)
    self.secondary = secondary
    self.talk = talk
    self.remote = remote
    self.ref = ref
    self.authority = authority
    self.kind = kind
    self.name = name
    self.stateText = stateText
    self.value = value
    self.tone = tone
    self.guarded = guarded
    self.primary = primary
    self.primaryGated = primaryGated
  }
}

/// The hub's words for one button of a stepper in a tile's row: the tile action the stepper runs, and which of its two it is.
public struct WatchTileRowLabel: Equatable {
  public enum Part: Equatable { case minus, plus }
  public let action: String
  public let part: Part
  public let label: String

  public init(action: String, part: Part, label: String) {
    self.action = action
    self.part = part
    self.label = label
  }
}

/// The value of a `run` that carries one, as the hub types it: `set*` actions take a number, a mode a string.
public enum WatchRunValue: Equatable {
  case number(Double)
  case text(String)

  var json: Any {
    switch self {
    case .number(let value): return value
    case .text(let value): return value
    }
  }
}

// MARK: Answers

/// Why a `run` did not run the action: the hub's `TileRunRefusal`. An unknown reason reads as `unavailable`.
public enum WatchRunRefusal: String, Equatable {
  case notLinked = "not-linked"
  case noAccess = "no-access"
  case phoneLocked = "phone-locked"
  case stale
  case invalidValue = "invalid-value"
  /// An arm that armed nothing (planning#1622): its mode is outside its schedule, somebody changed the alarm meanwhile,
  /// or a device is open. An older hub says `unavailable` for all three.
  case outsideSchedule = "outside-schedule"
  case changedMeanwhile = "changed-meanwhile"
  case openDevices = "open-devices"
  case unavailable
}

/// What the tiles query came back with.
public enum WatchTilesAnswer: Equatable {
  case tiles([WatchTile], revision: String?)
  /// The hub says nothing changed since the revision the call carried.
  case unchanged
  /// The credential may not read tiles (403) or the hub has no such capability (404): "Controls · Open on iPhone".
  case unauthorized
  /// A failure to serve, never a verdict on the camera: nothing is drawn and the next open asks again.
  case unavailable
  /// The hub refused the credential itself: the watch is no longer paired.
  case unpaired
}

/// The icon a room draws: the hub's icon-catalog key (`TileLocation.icon`), drawn from the same generated catalog paths
/// the notification controls use. A key this build does not have, or none, is the map pin the hub itself falls back to.
public enum WatchRoomIcon {
  public static let fallbackKey = "map-pin"

  public static func key(_ raw: String?) -> String {
    guard let raw, CatalogIcons.contains(raw) else { return fallbackKey }
    return raw
  }
}

/// The icon a device row draws: the hub's catalog key on the tile, or the neutral circle when it is missing or this build
/// does not have it. The watch carries no kind-to-icon table of its own: the hub already resolved type, role and the
/// operator's override into `DeviceTile.icon`.
public enum WatchTileIcon {
  public static func key(_ raw: String?) -> String {
    switch ControlIcon.resolve(local: nil, hub: raw, exists: CatalogIcons.contains) {
    case .icon(let key): return key
    case .neutral: return ControlIcon.neutralKey
    }
  }
}

/// A room: its devices, as ids.
public struct WatchRoom: Equatable, Identifiable {
  public let id: String
  public let name: String
  public let deviceIds: [Int]
  /// A catalog key the build can draw (`WatchRoomIcon.key`).
  public let icon: String

  public init(id: String, name: String, deviceIds: [Int], icon: String? = nil) {
    self.id = id
    self.name = name
    self.deviceIds = deviceIds
    self.icon = WatchRoomIcon.key(icon)
  }
}

/// An add-on that brings devices, by its display name: the listed devices, the containers and their children it owns.
public struct WatchDeviceSource: Equatable, Identifiable {
  public let id: String
  public let name: String
  public let deviceIds: [Int]

  public init(id: String, name: String, deviceIds: [Int]) {
    self.id = id
    self.name = name
    self.deviceIds = deviceIds
  }
}

/// What the watch lists: the hub's `TileSections`.
public struct WatchSections: Equatable {
  public let cameras: [Int]
  public let devices: [Int]
  public let rooms: [WatchRoom]
  /// The devices that group other devices; absent from an older hub, so empty.
  public let containers: [WatchContainer]
  /// Which add-on each device comes from; nil when the hub did not say (an older one), which is not "none".
  public let sources: [WatchDeviceSource]?
  /// The own rooms of the containers' children, which `rooms` never lists; nil when the hub did not say (an older one).
  public let childRooms: [WatchRoom]?
  private let roomNames: [Int: String]
  private let childRoomNames: [Int: String]
  private let sourceNames: [Int: String]

  /// The room of a device that is a row of its own.
  public func roomName(of deviceId: Int) -> String? { roomNames[deviceId] }
  /// The own room of a container's child.
  public func childRoomName(of deviceId: Int) -> String? { childRoomNames[deviceId] }
  public func sourceName(of deviceId: Int) -> String? { sourceNames[deviceId] }

  private static func names(_ groups: [(name: String, deviceIds: [Int])]) -> [Int: String] {
    Dictionary(groups.flatMap { group in group.deviceIds.map { ($0, group.name) } }, uniquingKeysWith: { first, _ in first })
  }

  /// A child of a listed container never stays in the devices or a room's list: its container is the row.
  public init(
    cameras: [Int], devices: [Int], rooms: [WatchRoom], containers: [WatchContainer] = [], sources: [WatchDeviceSource]? = nil,
    childRooms: [WatchRoom]? = nil
  ) {
    self.sources = sources
    self.childRooms = childRooms
    childRoomNames = Self.names((childRooms ?? []).map { ($0.name, $0.deviceIds) })
    roomNames = Self.names(rooms.map { ($0.name, $0.deviceIds) })
    sourceNames = Self.names((sources ?? []).map { ($0.name, $0.deviceIds) })
    self.cameras = cameras
    self.containers = containers
    self.devices = WatchContainers.withoutChildren(devices, containers: containers)
    self.rooms = containers.isEmpty
      ? rooms
      : rooms.map {
        WatchRoom(
          id: $0.id, name: $0.name, deviceIds: WatchContainers.withoutChildren($0.deviceIds, containers: containers),
          icon: $0.icon)
      }
  }
}

public enum WatchSectionsAnswer: Equatable {
  case sections(WatchSections)
  case unauthorized
  case unavailable
}

/// What a `getTiles` batch came back with.
public enum WatchBatchAnswer: Equatable {
  case tiles([WatchTile?], revision: String?)
  case unchanged
  case unauthorized
  case unavailable
}

/// What a `run` came back with.
public enum WatchRunOutcome: Equatable {
  /// The action ran. `tile` is the tile after it settled (nil when the hub could not read it again); `pending` says a
  /// lock or cover is still moving, so the tile is read again shortly.
  case done(tile: WatchTile?, pending: Bool)
  case refused(WatchRunRefusal)
  case unavailable
  case unpaired
}

// MARK: Wire

public enum WatchTilesWire {
  /// The tRPC router of the `device-tiles` capability.
  public static let procedurePrefix = "/trpc/deviceTiles."

  /// The language the hub renders the tile's words in: the first preferred one it ships, English otherwise.
  public static func locale(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    guard let first = preferredLanguages.first?.lowercased() else { return "en" }
    let code = first.split(whereSeparator: { $0 == "-" || $0 == "_" }).first.map(String.init) ?? first
    return code == "it" ? "it" : "en"
  }

  /// Everything but the unreserved set is percent-encoded: a JSON input carries `&`, `+`, `=` and `#`.
  private static let queryAllowed = CharacterSet(
    charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.~")

  static func envelope(_ input: [String: Any]) -> Data? {
    try? JSONSerialization.data(withJSONObject: ["json": input], options: [.sortedKeys])
  }

  /// A tRPC query: `GET /trpc/deviceTiles.<procedure>?input={"json":{…}}`, the credential in the header only.
  static func query(
    hub: URL, token: String, procedure: String, input: [String: Any], timeout: TimeInterval
  ) -> URLRequest? {
    guard let data = envelope(input),
      let encoded = String(data: data, encoding: .utf8)?.addingPercentEncoding(withAllowedCharacters: queryAllowed),
      var request = WatchHubWire.json(
        WatchHubWire.request(hub, path: procedurePrefix + procedure, method: "GET"), body: nil, bearer: token),
      let url = request.url, var parts = URLComponents(url: url, resolvingAgainstBaseURL: false)
    else { return nil }
    parts.percentEncodedQuery = "input=" + encoded
    guard let withInput = parts.url else { return nil }
    request.url = withInput
    request.timeoutInterval = timeout
    return request
  }

  public static func tilesRequest(hub: URL, token: String, cameraId: Int, locale: String, timeout: TimeInterval = 10)
    -> URLRequest?
  {
    guard cameraId > 0 else { return nil }
    return query(hub: hub, token: token, procedure: "getCameraTiles", input: ["deviceId": cameraId, "locale": locale], timeout: timeout)
  }

  /// `listSections`: the cameras, the other devices and the rooms the credential may see, as ids.
  public static func sectionsRequest(hub: URL, token: String, timeout: TimeInterval = 10) -> URLRequest? {
    query(hub: hub, token: token, procedure: "listSections", input: [:], timeout: timeout)
  }

  /// The hub takes at most this many ids in one `getTiles`.
  public static let batchLimit = 64

  /// `getTiles` for one batch (1 to `batchLimit` ids). `ifChangedSince` is the revision the last answer to the SAME
  /// ids carried.
  public static func batchRequest(
    hub: URL, token: String, deviceIds: [Int], locale: String, ifChangedSince: String?, choices: [Int: String] = [:],
    timeout: TimeInterval = 10
  ) -> URLRequest? {
    guard !deviceIds.isEmpty, deviceIds.count <= batchLimit, deviceIds.allSatisfy({ $0 >= 0 }) else { return nil }
    var input: [String: Any] = ["deviceIds": deviceIds, "locale": locale]
    if let own = ownChoices(choices, among: deviceIds) { input["choices"] = own }
    if let ifChangedSince, !ifChangedSince.isEmpty { input["ifChangedSince"] = ifChangedSince }
    return query(hub: hub, token: token, procedure: "getTiles", input: input, timeout: timeout)
  }

  /// The caller's own value per device, as the hub's `choices` (planning#1543, #1640): one entry per device ASKED, by id order;
  /// nil when none applies, so a read with no choice is the request it always was. The hub takes its own value for a key the
  /// device no longer offers, never an error.
  static func ownChoices(_ choices: [Int: String], among deviceIds: [Int]) -> [[String: Any]]? {
    let entries: [[String: Any]] = choices.filter { deviceIds.contains($0.key) && !$0.value.isEmpty }.sorted { $0.key < $1.key }
      .map { ["deviceId": $0.key, "choice": ownChoice($0.value)] }
    return entries.isEmpty ? nil : entries
  }

  /// One value as the hub's `TileChoice`: only the value the cell leads with is the person's, the controls stay the household's.
  static func ownChoice(_ valueKey: String) -> [String: Any] { ["primaryValue": valueKey] }

  /// The ids as the batches the hub accepts: request order kept, a repeat and a non-device id dropped.
  public static func batches(_ ids: [Int]) -> [[Int]] {
    var seen = Set<Int>()
    let unique = ids.filter { $0 >= 0 && seen.insert($0).inserted }
    return stride(from: 0, to: unique.count, by: batchLimit).map { Array(unique[$0..<min($0 + batchLimit, unique.count)]) }
  }

  /// `POST /trpc/deviceTiles.run` for a tile's primary action. A guarded tile states `unlocked: true`: the watch asks
  /// on its own confirm sheet first, and a worn, unlocked watch is the authentication, so this is only ever sent after
  /// the viewer confirmed. nil for a tile with no action the watch can run.
  ///
  /// With `extra` the request carries that additional action (and its value) instead of the primary, under the same
  /// guarded / unlocked rule.
  public static func runRequest(
    hub: URL, token: String, tile: WatchTile, extra: WatchTileExtra? = nil, locale: String, timeout: TimeInterval = 10
  ) -> URLRequest? {
    let actionId: String
    if let extra {
      guard tile.extrasRunnable, !extra.opensDetail else { return nil }
      actionId = extra.action
    } else {
      guard tile.runnable, let action = tile.primary else { return nil }
      actionId = action.id
    }
    // The watch asked on its own sheet before it got here: a guarded tile is stated unlocked.
    return runRequest(
      hub: hub, token: token, tile: tile, actionId: actionId, value: extra?.value.map(WatchRunValue.text),
      unlocked: tile.guarded, locale: locale, timeout: timeout)
  }

  /// The widget's `run` (planning#1399): any action the tile offers, with a typed value (`set*` take a number), and `unlocked`
  /// stated ONLY as the caller passes it. A widget passes `true` from the authenticated intent alone. nil for a gated tile or
  /// a camera, and for the tile's own primary when the watch could not run it.
  public static func runRequest(
    hub: URL, token: String, tile: WatchTile, action: String, value: WatchRunValue?, unlocked: Bool, locale: String,
    ownValue: String? = nil, timeout: TimeInterval = 10
  ) -> URLRequest? {
    // The primary and its opposite (turnOn/turnOff, lock/unlock, open/close) are TILE actions the hub accepts on a runnable
    // tile; every other action is an extra and needs the extras gate.
    guard tile.isPrimaryPair(action) ? tile.runnable : tile.extrasRunnable else { return nil }
    return runRequest(
      hub: hub, token: token, tile: tile, actionId: action, value: value, unlocked: unlocked, locale: locale, ownValue: ownValue,
      timeout: timeout)
  }

  /// `deviceTiles.runControl` (planning#1417): one control of a level design, by its id, with an optional typed value. The
  /// hub checks the caller and the guard itself; `unlocked` is stated ONLY as the caller passes it, as for `run`.
  public static func runControlRequest(
    hub: URL, token: String, deviceId: Int, controlId: String, value: WatchRunValue?, unlocked: Bool, locale: String,
    choiceFrom: Int? = nil, ownValue: String? = nil, timeout: TimeInterval = 10
  ) -> URLRequest? {
    var input: [String: Any] = ["deviceId": deviceId, "controlId": controlId, "locale": locale]
    if let choiceFrom { input["choiceFrom"] = choiceFrom }
    if let ownValue, !ownValue.isEmpty { input["choice"] = ownChoice(ownValue) }
    if let value { input["value"] = value.json }
    if unlocked { input["unlocked"] = true }
    guard let data = envelope(input),
      var request = WatchHubWire.json(
        WatchHubWire.request(hub, path: procedurePrefix + "runControl", method: "POST"), body: nil, bearer: token)
    else { return nil }
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = data
    request.timeoutInterval = timeout
    return request
  }

  private static func runRequest(
    hub: URL, token: String, tile: WatchTile, actionId: String, value: WatchRunValue?, unlocked: Bool, locale: String,
    ownValue: String? = nil, timeout: TimeInterval
  ) -> URLRequest? {
    let ref: [String: Any]
    switch tile.ref {
    case .device(let id): ref = ["kind": "device", "deviceId": id]
    case .action(let id): ref = ["kind": "action", "actionId": id]
    }
    var input: [String: Any] = ["deviceId": tile.authority, "ref": ref, "action": actionId, "locale": locale]
    if let choiceFrom = tile.choiceFrom { input["choiceFrom"] = choiceFrom }
    if let ownValue, !ownValue.isEmpty { input["choice"] = ownChoice(ownValue) }
    if let value { input["value"] = value.json }
    if unlocked { input["unlocked"] = true }
    guard let data = envelope(input),
      var request = WatchHubWire.json(
        WatchHubWire.request(hub, path: procedurePrefix + "run", method: "POST"), body: nil, bearer: token)
    else { return nil }
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = data
    request.timeoutInterval = timeout
    return request
  }

  // MARK: Decoding

  /// The status the hub meant. A tRPC error carries its own `error.json.data.httpStatus`, and a proxy in front of the
  /// hub may deliver that error with HTTP 200: the envelope's status wins over the transport's.
  public static func effectiveStatus(_ status: Int, data: Data) -> Int {
    guard let root = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
      let error = root["error"] as? [String: Any], let json = error["json"] as? [String: Any],
      let details = json["data"] as? [String: Any], let meant = int(details["httpStatus"]), meant >= 400
    else { return status }
    return meant
  }

  /// The tRPC payload, `result.data.json`; nil for a body of another shape.
  static func payload(_ data: Data) -> [String: Any]? {
    guard let root = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
      let result = root["result"] as? [String: Any], let inner = result["data"] as? [String: Any]
    else { return nil }
    return inner["json"] as? [String: Any]
  }

  static func text(_ value: Any?) -> String? {
    guard let raw = value as? [String: Any], let text = raw["text"] as? String else { return nil }
    return text
  }

  static func int(_ value: Any?) -> Int? { (value as? NSNumber).flatMap { $0 === kCFBooleanTrue || $0 === kCFBooleanFalse ? nil : $0.intValue } }

  private static func action(_ value: Any?) -> WatchTileAction? {
    guard let raw = value as? [String: Any], let id = raw["id"] as? String, !id.isEmpty, let label = text(raw["label"])
    else { return nil }
    return WatchTileAction(
      id: id, label: label, confirm: WatchTileConfirm.decode(raw["confirm"]),
      // A flag the hub forgot is the safe reading: the iPhone opens, nothing runs on the wrist.
      needsInput: raw["needsInput"] as? Bool ?? true, local: raw["local"] as? Bool ?? false)
  }

  static func double(_ value: Any?) -> Double? {
    (value as? NSNumber).flatMap { $0 === kCFBooleanTrue || $0 === kCFBooleanFalse ? nil : $0.doubleValue }
  }

  /// One second control, or nil for a `type` this build does not know or a body missing what the type needs.
  static func decodeSecondary(_ value: Any?) -> WatchTileSecondary? {
    guard let raw = value as? [String: Any], let type = raw["type"] as? String else { return nil }
    switch type {
    case "level":
      guard let step = int(raw["step"]) else { return nil }
      return .level(value: double(raw["value"]), step: step)
    case "speed": return .speed(value: double(raw["value"]), steps: int(raw["steps"]))
    case "position": return .position(value: double(raw["value"]), canStop: raw["canStop"] as? Bool ?? false)
    case "setpoint":
      guard let unit = raw["unit"] as? String, let min = double(raw["min"]), let max = double(raw["max"]),
        let step = double(raw["step"])
      else { return nil }
      return .setpoint(value: double(raw["value"]), unit: unit, min: min, max: max, step: step)
    case "modes":
      let options: [WatchTileModeOption] = (raw["options"] as? [Any] ?? []).compactMap { entry in
        guard let option = entry as? [String: Any], let value = option["value"] as? String, !value.isEmpty,
          let label = text(option["label"])
        else { return nil }
        return WatchTileModeOption(value: value, label: label)
      }
      return options.isEmpty ? nil : .modes(current: raw["current"] as? String, options: options)
    default: return nil
    }
  }

  /// One tile, or nil when it lacks what a row cannot be drawn without (a ref, an authority, a name, a state line).
  static func decodeTile(_ value: Any?) -> WatchTile? {
    guard let raw = value as? [String: Any], let refRaw = raw["ref"] as? [String: Any],
      let authority = int(raw["authority"]), authority > 0, let name = raw["name"] as? String, !name.isEmpty,
      let stateText = text(raw["stateText"])
    else { return nil }
    let ref: WatchTile.Ref
    switch refRaw["kind"] as? String {
    case "device": guard let id = int(refRaw["deviceId"]) else { return nil }; ref = .device(id)
    case "action": guard let id = refRaw["actionId"] as? String, !id.isEmpty else { return nil }; ref = .action(id)
    default: return nil
    }
    return WatchTile(
      ref: ref, authority: authority, kind: raw["kind"] as? String ?? "generic", name: name, stateText: stateText,
      value: text(raw["value"]).flatMap { $0.isEmpty ? nil : $0 }, tone: WatchTileTone.decode(raw["tone"], lit: raw["lit"] as? Bool),
      // A guard the hub forgot is the safe reading.
      guarded: raw["guarded"] as? Bool ?? true, primary: action(raw["primary"]),
      primaryGated: raw["primaryGated"] as? Bool ?? false,
      secondary: (raw["secondary"] as? [Any] ?? []).compactMap(decodeSecondary), talk: raw["talk"] as? Bool ?? false, remote: raw["remote"] as? Bool ?? false,
      icon: raw["icon"] as? String, activity: WatchTileActivity.decode(raw["activity"]), state: raw["state"] as? String ?? "",
      animation: WatchTileAnimation.decode(raw["animation"]), choiceFrom: int(raw["choiceFrom"]).flatMap { $0 >= 0 ? $0 : nil },
      oscillation: WatchTileOscillation.decode(raw["oscillation"]), lit: raw["lit"] as? Bool,
      pair: (raw["pair"] as? [Any] ?? []).compactMap(action), rowLabels: rowLabels(raw["rowActions"]),
      isThermal: raw["thermal"] is [String: Any], role: raw["role"] as? String ?? "")
  }

  /// The words `rowActions` gives the two buttons of each stepper that runs a tile action (`via: run`): a surface draws them as
  /// icons alone, so these are what a screen reader says. Every other part of a row carries its label on the button it draws.
  static func rowLabels(_ value: Any?) -> [WatchTileRowLabel] {
    let parts = (value as? [Any] ?? []).flatMap { ($0 as? [String: Any])?["parts"] as? [Any] ?? [] }
    return parts.flatMap { entry -> [WatchTileRowLabel] in
      guard let part = entry as? [String: Any], part["type"] as? String == "stepper", let command = part["command"] as? [String: Any],
        command["via"] as? String == "run", let action = command["action"] as? String
      else { return [] }
      return [("minus", WatchTileRowLabel.Part.minus), ("plus", .plus)].compactMap { key, which in
        text((part[key] as? [String: Any])?["label"]).map { WatchTileRowLabel(action: action, part: which, label: $0) }
      }
    }
  }

  /// A request that did not reach a verdict on the camera is `unavailable`; a 401 is the credential's.
  public static func decodeTiles(status: Int, data: Data) -> WatchTilesAnswer {
    switch effectiveStatus(status, data: data) {
    case 200..<300:
      guard let json = payload(data) else { return .unavailable }
      if json["unchanged"] as? Bool == true { return .unchanged }
      guard let list = json["tiles"] as? [Any] else { return .unavailable }
      return .tiles(list.compactMap(decodeTile), revision: json["revision"] as? String)
    // A 401 on the controls plane says nothing about the pairing (it states no reason): the watch stays paired and the
    // long look says controls are not available here.
    case 401, 403, 404: return .unauthorized
    default: return .unavailable
    }
  }

  /// `listSections`'s answer. A room or an id this build cannot read is dropped, never a half-drawn page.
  public static func decodeSections(status: Int, data: Data) -> WatchSectionsAnswer {
    switch effectiveStatus(status, data: data) {
    case 200..<300:
      guard let json = payload(data), let cameras = json["cameras"] as? [Any], let devices = json["devices"] as? [Any]
      else { return .unavailable }
      let rooms = decodeRooms(json["locations"]) ?? []
      let containers: [WatchContainer] = (json["containers"] as? [Any] ?? []).compactMap { entry in
        guard let raw = entry as? [String: Any], let id = int(raw["id"]) else { return nil }
        return WatchContainer(
          id: id, primaryChildId: int(raw["primaryChildId"]), childIds: (raw["childIds"] as? [Any] ?? []).compactMap(int))
      }
      let sources: [WatchDeviceSource]? = (json["sources"] as? [Any])?.compactMap { entry in
        guard let raw = entry as? [String: Any], let id = raw["id"] as? String, !id.isEmpty,
          let name = raw["name"] as? String, !name.isEmpty
        else { return nil }
        return WatchDeviceSource(id: id, name: name, deviceIds: (raw["deviceIds"] as? [Any] ?? []).compactMap(int))
      }
      return .sections(
        WatchSections(
          cameras: cameras.compactMap(int), devices: devices.compactMap(int), rooms: rooms, containers: containers,
          sources: sources, childRooms: decodeRooms(json["childLocations"])))
    case 401, 403, 404: return .unauthorized
    default: return .unavailable
    }
  }

  /// A list of rooms without the entries this build cannot read; nil when it is absent or not a list.
  private static func decodeRooms(_ raw: Any?) -> [WatchRoom]? {
    (raw as? [Any])?.compactMap { entry in
      guard let raw = entry as? [String: Any], let id = raw["id"] as? String, !id.isEmpty,
        let name = raw["name"] as? String, !name.isEmpty
      else { return nil }
      return WatchRoom(
        id: id, name: name, deviceIds: (raw["deviceIds"] as? [Any] ?? []).compactMap(int), icon: raw["icon"] as? String)
    }
  }

  /// How many rooms the hub listed, before any this build cannot read is dropped: with the decoded count it tells a hub
  /// that sent none from a parse that lost them (the device check for the rooms page).
  public static func listedRoomCount(data: Data) -> Int { (payload(data)?["locations"] as? [Any])?.count ?? 0 }

  /// `getTiles`'s answer for `expected` ids: one entry per id in request order, `nil` for a device the hub does not
  /// show (or a tile this build cannot draw). An answer of another length cannot be matched to the ids: unavailable.
  public static func decodeBatch(status: Int, data: Data, expected: Int) -> WatchBatchAnswer {
    switch effectiveStatus(status, data: data) {
    case 200..<300:
      guard let json = payload(data) else { return .unavailable }
      if json["unchanged"] as? Bool == true { return .unchanged }
      guard let list = json["tiles"] as? [Any], list.count == expected else { return .unavailable }
      return .tiles(list.map(decodeTile), revision: json["revision"] as? String)
    case 401, 403, 404: return .unauthorized
    default: return .unavailable
    }
  }

  public static func decodeRun(status: Int, data: Data) -> WatchRunOutcome {
    switch effectiveStatus(status, data: data) {
    case 200..<300:
      guard let json = payload(data), let verdict = json["status"] as? String else { return .unavailable }
      switch verdict {
      case "ok": return .done(tile: decodeTile(json["tile"]), pending: json["pending"] as? Bool ?? false)
      case "refused":
        return .refused((json["reason"] as? String).flatMap(WatchRunRefusal.init(rawValue:)) ?? .unavailable)
      default: return .unavailable
      }
    case 403: return .refused(.noAccess)
    default: return .unavailable
    }
  }
}

// MARK: Rows

public enum WatchTileRows {
  /// At most this many rows, then "Open on iPhone".
  public static let maxRows = 3

  public struct Listing: Equatable {
    public let shown: [WatchTile]
    /// More tiles than the long look draws: an "Open on iPhone" row follows.
    public let overflow: Bool
  }

  public static func listing(_ tiles: [WatchTile]) -> Listing {
    Listing(shown: Array(tiles.prefix(maxRows)), overflow: tiles.count > maxRows)
  }

  public enum Presentation: Equatable {
    /// Not asked yet, still asking, nothing linked or a failure to serve: not-yet-known is never drawn as absent, and
    /// an empty answer draws nothing.
    case hidden
    case rows(Listing)
    /// One "Controls · Open on iPhone" row.
    case controlsUnavailable
  }

  /// What the long look draws for the query's answer; `nil` is "no answer yet".
  public static func presentation(for answer: WatchTilesAnswer?) -> Presentation {
    switch answer {
    case .tiles(let tiles, _)?:
      return tiles.isEmpty ? .hidden : .rows(listing(tiles))
    case .unauthorized?: return .controlsUnavailable
    case .unchanged?, .unavailable?, .unpaired?, nil: return .hidden
    }
  }

  /// A row's trailing swipe shows at most `maxSwipeButtons` buttons; past that, the first two and a "More" button that
  /// opens every action.
  public static let maxSwipeButtons = 3

  public struct SwipeButtons: Equatable {
    public let inline: [WatchTileExtra]
    /// A "More" button follows `inline` and opens the full list.
    public let more: Bool
  }

  public static func swipeButtons(_ extras: [WatchTileExtra]) -> SwipeButtons {
    extras.count > maxSwipeButtons
      ? SwipeButtons(inline: Array(extras.prefix(maxSwipeButtons - 1)), more: true)
      : SwipeButtons(inline: extras, more: false)
  }

  /// The list with the tile a `run` handed back in the place of the one it replaced.
  public static func replacing(_ tiles: [WatchTile], with tile: WatchTile?) -> [WatchTile] {
    guard let tile else { return tiles }
    return tiles.map { $0.id == tile.id ? tile : $0 }
  }
}

// MARK: Row state machine

public enum WatchRowFailure: Equatable {
  case refused(WatchRunRefusal)
  case unavailable
}

public enum WatchRowPhase: Equatable {
  case idle
  /// The confirm sheet is up; nothing has been sent.
  case confirming
  case running
  case done
  case failed(WatchRowFailure)
}

/// What a tap asks the view model to do.
public enum WatchRowEffect: Equatable {
  case none
  case run
  /// Show the confirm sheet; send nothing.
  case confirm
  /// Hand the action to the iPhone.
  case openPhone
  /// A camera: its live view.
  case openLive
  /// A continuous secondary's swipe button: the device's detail page, focused on that control.
  case openDetail(focus: WatchSecondaryKind?)
}

/// The phases of every row and each transition between them, so the view model only performs effects:
/// idle -> running -> done | failed (a tap again retries), and for a guarded tile idle -> confirming -> running | idle.
public struct WatchRowBoard: Equatable {
  public private(set) var phases: [String: WatchRowPhase] = [:]

  public init() {}

  public func phase(of id: String) -> WatchRowPhase { phases[id] ?? .idle }

  /// `opensLive`: the surface can open a camera's live view (the home can, the long look cannot); where it cannot, a
  /// camera tile does nothing.
  ///
  /// `extra`: an additional action of the row (a mode, a stop) is judged on the tile alone: it never opens the phone or a
  /// live view, and a guarded tile asks first, as it does for its primary.
  public mutating func tap(_ tile: WatchTile, extra: WatchTileExtra? = nil, opensLive: Bool = false) -> WatchRowEffect {
    switch phase(of: tile.id) {
    case .running, .confirming: return .none
    case .idle, .done, .failed: break
    }
    // A camera has no sensible action (planning#1382): a tap opens its live view, and where there is none it does nothing.
    if tile.isCamera { return opensLive && extra == nil ? .openLive : .none }
    if extra == nil {
      if tile.opensPhone { return .openPhone }
    }
    guard extra == nil ? tile.runnable : tile.extrasRunnable else { return .none }
    if let extra, extra.opensDetail { return .openDetail(focus: extra.focus) }
    if extra == nil ? tile.needsConfirm : tile.guarded {
      // One sheet at a time.
      for (id, phase) in phases where phase == .confirming { phases[id] = .idle }
      phases[tile.id] = .confirming
      return .confirm
    }
    phases[tile.id] = .running
    return .run
  }

  /// Unlock on the sheet: the only way a guarded tile reaches `running`.
  public mutating func confirm(_ id: String) -> WatchRowEffect {
    guard phase(of: id) == .confirming else { return .none }
    phases[id] = .running
    return .run
  }

  /// Cancel, double tap or the back gesture on the sheet.
  public mutating func cancel(_ id: String) {
    if phase(of: id) == .confirming { phases[id] = .idle }
  }

  /// The answer of a run. An answer for a row that is not running (the scene moved on) changes nothing.
  public mutating func finish(_ id: String, _ outcome: WatchRunOutcome) {
    guard phase(of: id) == .running else { return }
    switch outcome {
    case .done: phases[id] = .done
    case .refused(let reason): phases[id] = .failed(.refused(reason))
    case .unavailable, .unpaired: phases[id] = .failed(.unavailable)
    }
  }
}

// MARK: Row text

/// What one row draws: the state line, its tone, and the pill at its end.
public struct WatchRowLook: Equatable {
  public enum Pill: Equatable {
    case none
    case action(String)
    case retry
    case spinner
  }

  public let line: String
  /// `danger` after a failure, else the tile's own tone.
  public let tone: WatchTileTone
  public let pill: Pill
}

public enum WatchRowText {
  public enum Label: Equatable {
    case working, didNotRespond, retry, controlsUnavailable, openOnPhone, cancel, more
    case refusal(WatchRunRefusal)
    case confirmQuestion(action: String, device: String)
    /// What the confirm sheet says will happen, from the hub's `confirm` kind; nil (a guarded tile whose model names no
    /// kind) and a kind this build does not know read the generic line.
    case consequence(confirm: WatchTileConfirm?)
  }

  public static func text(_ label: Label, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    func t(_ key: String, _ values: [String: String] = [:]) -> String {
      NativeText.text(key, values, preferredLanguages: preferredLanguages)
    }
    switch label {
    case .working: return t("watch.tiles.working")
    case .didNotRespond: return t("watch.tiles.didNotRespond")
    case .retry: return t("watch.tiles.retry")
    case .controlsUnavailable: return t("watch.tiles.controlsUnavailable")
    case .openOnPhone: return t("watch.tiles.openOnPhone")
    case .cancel: return t("watch.tiles.cancel")
    case .more: return t("watch.tiles.more")
    case .refusal(let reason):
      switch reason {
      case .noAccess: return t("watch.tiles.noAccess")
      case .notLinked: return t("watch.tiles.notLinked")
      case .stale: return t("watch.tiles.stale")
      case .invalidValue: return t("watch.tiles.invalidValue")
      case .phoneLocked: return t("watch.tiles.phoneLocked")
      case .outsideSchedule: return t("watch.tiles.outsideSchedule")
      case .changedMeanwhile: return t("watch.tiles.changedMeanwhile")
      case .openDevices: return t("watch.tiles.openDevices")
      case .unavailable: return t("watch.tiles.didNotRespond")
      }
    case .confirmQuestion(let action, let device): return t("watch.tiles.confirmQuestion", ["action": action, "device": device])
    case .consequence(let kind):
      switch kind {
      case .unlock?: return t("watch.tiles.consequenceUnlock")
      case .disarm?: return t("watch.tiles.consequenceDisarm")
      case .garageOpen?: return t("watch.tiles.consequenceGarageOpen")
      case .garageClose?, .siren?, .other?, nil: return t("watch.tiles.consequenceGeneric")
      }
    }
  }

  /// The consequence line of a tile's confirm sheet.
  public static func consequence(of tile: WatchTile, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    text(.consequence(confirm: tile.primary?.confirm), preferredLanguages: preferredLanguages)
  }

  /// The row as it reads in a phase.
  public static func look(
    of tile: WatchTile, phase: WatchRowPhase, preferredLanguages: [String] = Locale.preferredLanguages
  ) -> WatchRowLook {
    let rest = [tile.stateText, tile.value].compactMap { $0 }.joined(separator: " · ")
    let pill: WatchRowLook.Pill = tile.runnable ? .action(tile.primary?.label ?? "") : (tile.opensPhone ? .action(tile.primary?.label ?? "") : .none)
    switch phase {
    case .idle, .done, .confirming:
      return WatchRowLook(line: rest, tone: tile.tone, pill: pill)
    case .running:
      return WatchRowLook(line: text(.working, preferredLanguages: preferredLanguages), tone: tile.tone, pill: .spinner)
    case .failed(let failure):
      let line: String
      switch failure {
      case .refused(let reason): line = text(.refusal(reason), preferredLanguages: preferredLanguages)
      case .unavailable: line = text(.didNotRespond, preferredLanguages: preferredLanguages)
      }
      return WatchRowLook(line: line, tone: .danger, pill: .retry)
    }
  }
}
