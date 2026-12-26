import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The pure half of the watch complications (planning#1242 S3a): the snapshot the watch app and the widget share, the
/// staleness rule, what a complication draws for a device, the deep link a tap carries and the order of the device
/// picker. No network, no UI, no clock (the caller passes `now`).
///
/// The tile wire carries the hub's own words (`stateText`, `value`) and a tone, and no machine-readable state. So the
/// complication draws the hub's words and never infers "locked" or "open" from a colour: a glyph that claims more than
/// the hub said would be a wrong confident one.

// MARK: Names

public enum WatchComplicationKind {
  /// The widget kinds the watch widget bundle declares; the app reloads the device one when a read changed a state.
  public static let device = "DominevoWatchDevice"
  /// The walkie complication: one device or group to talk to.
  public static let talk = "DominevoWatchTalk"
  /// The running-appliance complication: one device whose tile carries an `activity`.
  public static let running = "DominevoWatchRunning"
}

/// Where the watch app keeps its credential. The widget extension carries the same keychain access group, so it reads
/// the same item (read only: the app is the one writer).
public enum WatchKeychainNames {
  public static let service = "dominevo.watch"
  /// The keychain item of the paired hubs: every record and the active hub (`WatchPairingBook`).
  public static let pairingsAccount = "pairings"
  /// The item of the version that held one record. Read once by `WatchPairingKeeper.load`, then deleted.
  public static let legacyPairingAccount = "pairing"
}

// MARK: Tap and deep link

/// What a tap on a device complication does.
public enum WatchComplicationTap: String, Codable, Equatable, CaseIterable {
  case openDevice
  case openApp
}

/// The URL a complication opens the watch app with: the home, or one device's page. Opening a page runs nothing.
public enum WatchDeepLink {
  public static let scheme = "dominevo-watch"

  public enum Target: Equatable {
    case home
    case device(Int)
    /// A walkie target's talk page (planning#1305). Opening it never starts a talk.
    case talk(WalkieTarget)
    /// A notification's long look asked the app to open it (planning#1467). Never comes from a URL.
    case notification(WatchNotificationLink)
  }

  /// A group id travels as one path segment: everything but the unreserved characters is percent-encoded.
  private static let segment = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~")

  public static func url(for target: Target) -> URL {
    switch target {
    case .home: return URL(string: "\(scheme)://home")!
    case .device(let id): return URL(string: "\(scheme)://device/\(max(id, 0))")!
    case .notification: return URL(string: "\(scheme)://home")!
    case .talk(.device(let id)): return URL(string: "\(scheme)://talk/device/\(max(id, 0))")!
    case .talk(.group(let id)):
      let encoded = id.addingPercentEncoding(withAllowedCharacters: segment) ?? ""
      return URL(string: "\(scheme)://talk/group/\(encoded)") ?? url(for: .home)
    }
  }

  /// The URL a complication carries for its configured tap.
  public static func url(tap: WatchComplicationTap, deviceId: Int?) -> URL {
    guard tap == .openDevice, let deviceId, deviceId > 0 else { return url(for: .home) }
    return url(for: .device(deviceId))
  }

  /// nil for a URL that is not this app's; a malformed device id reads as the home.
  public static func parse(_ url: URL) -> Target? {
    guard url.scheme?.lowercased() == scheme else { return nil }
    let parts = url.pathComponents.filter { $0 != "/" }
    switch url.host?.lowercased() {
    case "device":
      guard parts.count == 1, let id = Int(parts[0]), id > 0 else { return .home }
      return .device(id)
    case "talk":
      guard parts.count == 2, let target = WatchTalkKey.decode((parts[0] == "device" ? "d:" : "g:") + parts[1]),
        parts[0] == "device" || parts[0] == "group"
      else { return .home }
      return .talk(target)
    default: return .home
    }
  }

  /// What the app does with a target given what it has read so far (planning#1654). Nothing is ever run, and a device
  /// that cannot be shown is never the bare home: some page says why.
  public enum Resolution: Equatable {
    /// Not answerable yet, or not at all: the waiting page of this device spins or says why (`WatchLinkPath.waitState`).
    case wait(Int)
    case open(WatchRoute)
    case talk(WalkieTarget)
    case notification(WatchNotificationOpen.Opening)
    case home
  }

  /// `containers` is what the hub listed, nil until it did. A listed container opens its own page, any other id the
  /// device's page, which reads the device itself: a device that is gone, or that this watch may not see, is said there.
  public static func resolve(_ target: Target, containers: [WatchContainer]?, load: WatchHomeLoad) -> Resolution {
    switch target {
    case .home: return .home
    // A notification names its own hub and device: nothing of the home is needed.
    case .notification(let link): return .notification(WatchNotificationOpen.opening(link))
    // The talk page reads the target list itself.
    case .talk(let talk): return .talk(talk)
    case .device(let id):
      switch load {
      case .unauthorized, .notPaired: return .wait(id)
      case .loading, .unreachable:
        // Whether the id is a container is only known from the hub's list.
        guard let containers else { return .wait(id) }
        return .open(WatchRoute.opening(id, containers: containers))
      case .loaded: return .open(WatchRoute.opening(id, containers: containers ?? []))
      }
    }
  }
}

/// The navigation path a resolved link leaves (planning#1654), apart from the views.
public enum WatchLinkPath {
  /// `linked` is the page the last link opened, so a link to the home closes that page and never one the person opened.
  /// A device's page is put straight on the home: Back returns there, wherever the person was before the tap.
  public static func landing(_ resolution: WatchDeepLink.Resolution, path: [WatchRoute], linked: WatchRoute? = nil) -> [WatchRoute] {
    switch resolution {
    case .wait(let id): return [.linkWait(id)]
    case .open(let route): return [route]
    case .talk(let target): return path.last == .talk(target) ? path : path + [.talk(target)]
    case .home: return linked != nil && path.last == linked ? Array(path.dropLast()) : path
    // Planned by `WatchNotificationOpen.plan`.
    case .notification: return path
    }
  }

  /// The waiting page is still up. A person who went back does not want the device any more.
  public static func waits(for deviceId: Int, path: [WatchRoute]) -> Bool { path.last == .linkWait(deviceId) }

  /// What the waiting page draws: the home's own reason, or a spinner. It has no rows and is never empty.
  public static func waitState(load: WatchHomeLoad) -> WatchPageState {
    WatchHomePage.state(load: load, answered: false, rowCount: 0)
  }
}

// MARK: Snapshot

/// One device as the last successful read left it.
public struct WatchDeviceSnapshot: Codable, Equatable {
  public let deviceId: Int
  public let kind: String
  public let name: String
  public let stateText: String
  public let value: String?
  /// The tone as it was READ: a word the hub sent and this build does not know was already settled by the tile's `lit`, so
  /// this is a word of `WatchTileTone`, except in a file a newer build wrote (`drawnTone`).
  public let tone: WatchTileTone.RawValue
  /// The tile's catalog icon key. A snapshot written before the key existed has none and draws the neutral circle.
  public let icon: String?
  /// The tile's running-appliance block; nil when the hub sent none (an older snapshot has none either).
  public let activity: WatchTileActivity?
  /// Seconds since 1970 of the last SUCCESSFUL read that confirmed this state.
  public let readAt: Double

  public init(
    deviceId: Int, kind: String, name: String, stateText: String, value: String?, tone: String, icon: String? = nil,
    activity: WatchTileActivity? = nil, readAt: Double
  ) {
    self.icon = icon
    self.activity = activity
    self.deviceId = deviceId
    self.kind = kind
    self.name = name
    self.stateText = stateText
    self.value = value
    self.tone = tone
    self.readAt = readAt
  }

  /// nil for a tile that is not a device (a linked action).
  public init?(tile: WatchTile, readAt: Double) {
    guard case .device(let id) = tile.ref else { return nil }
    self.init(
      deviceId: id, kind: tile.kind, name: tile.name, stateText: tile.stateText, value: tile.value,
      tone: tile.tone.rawValue, icon: tile.icon, activity: tile.activity, readAt: readAt)
  }

  /// The stored tone as a colour. The file says nothing of `lit`, so a word this build does not know claims nothing: muted.
  var drawnTone: WatchTileTone { WatchTileTone.decode(tone, lit: nil) }

  /// The same facts, ignoring when they were read: what decides whether a complication has to redraw.
  func sameState(as other: WatchDeviceSnapshot) -> Bool {
    kind == other.kind && name == other.name && stateText == other.stateText && value == other.value && tone == other.tone
      && icon == other.icon && activity == other.activity
  }

  func read(at: Double) -> WatchDeviceSnapshot {
    WatchDeviceSnapshot(
      deviceId: deviceId, kind: kind, name: name, stateText: stateText, value: value, tone: tone, icon: icon,
      activity: activity, readAt: at)
  }
}

/// What the watch app and the widget share through the App Group: the devices read last, and the favourites (the
/// widget cannot reach the app's defaults). The listing order of the other devices is kept for the picker.
public struct WatchComplicationSnapshot: Codable, Equatable {
  public static let version = 1
  /// A snapshot holds at most this many devices; the least recently read leave first.
  public static let maxDevices = 256

  public private(set) var v: Int
  public private(set) var devices: [WatchDeviceSnapshot]
  public private(set) var favourites: [Int]
  /// The ids of the sections the hub listed, in its order (cameras, then devices).
  public private(set) var listed: [Int]
  /// The walkie targets the app last read (groups first), for the walkie complication's configuration sheet.
  public private(set) var talkTargets: [WatchTalkTarget]

  public init(
    devices: [WatchDeviceSnapshot] = [], favourites: [Int] = [], listed: [Int] = [], talkTargets: [WatchTalkTarget] = []
  ) {
    v = Self.version
    self.devices = devices
    self.favourites = favourites
    self.listed = listed
    self.talkTargets = talkTargets
  }

  /// A file written before the walkie complication has no `talkTargets`: it reads as none, not as a broken file.
  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    v = try c.decode(Int.self, forKey: .v)
    devices = try c.decode([WatchDeviceSnapshot].self, forKey: .devices)
    favourites = try c.decode([Int].self, forKey: .favourites)
    listed = try c.decode([Int].self, forKey: .listed)
    talkTargets = try c.decodeIfPresent([WatchTalkTarget].self, forKey: .talkTargets) ?? []
  }

  private enum CodingKeys: String, CodingKey { case v, devices, favourites, listed, talkTargets }

  public func talkTarget(_ key: String) -> WatchTalkTarget? { talkTargets.first { $0.key == key } }

  /// True when the list changed, so the caller reloads the walkie complications only then.
  @discardableResult
  public mutating func setTalkTargets(_ targets: [WatchTalkTarget]) -> Bool {
    guard targets != talkTargets else { return false }
    talkTargets = targets
    return true
  }

  public func device(_ id: Int) -> WatchDeviceSnapshot? { devices.first { $0.deviceId == id } }

  /// Folds one read in: a tile replaces its device's entry (stamped `now`), a `nil` tile (the hub does not show the
  /// device) removes it. True when something a complication draws changed, so the caller reloads only then.
  @discardableResult
  public mutating func apply(ids: [Int], tiles: [WatchTile?], now: Double) -> Bool {
    guard ids.count == tiles.count else { return false }
    var changed = false
    for (id, tile) in zip(ids, tiles) {
      let index = devices.firstIndex { $0.deviceId == id }
      guard let tile, let next = WatchDeviceSnapshot(tile: tile, readAt: now) else {
        if let index { devices.remove(at: index); changed = true }
        continue
      }
      if let index {
        if !devices[index].sameState(as: next) { changed = true }
        devices[index] = next
      } else {
        devices.append(next)
        changed = true
      }
    }
    trim()
    return changed
  }

  /// The hub said nothing changed since the last answer: the held states are confirmed, so their read time moves.
  public mutating func touch(ids: [Int], now: Double) {
    let wanted = Set(ids)
    devices = devices.map { wanted.contains($0.deviceId) ? $0.read(at: now) : $0 }
  }

  /// True when the list changed.
  @discardableResult
  public mutating func setFavourites(_ ids: [Int]) -> Bool {
    guard ids != favourites else { return false }
    favourites = ids
    return true
  }

  public mutating func setListed(_ ids: [Int]) { listed = ids }

  private mutating func trim() {
    guard devices.count > Self.maxDevices else { return }
    devices = Array(devices.sorted { $0.readAt > $1.readAt }.prefix(Self.maxDevices))
  }

  public static func decode(_ data: Data) -> WatchComplicationSnapshot? {
    guard let snapshot = try? JSONDecoder().decode(WatchComplicationSnapshot.self, from: data), snapshot.v == version
    else { return nil }
    return snapshot
  }

  public func encode() -> Data? { try? JSONEncoder().encode(self) }
}

/// The snapshot file in a directory (the App Group container, or a temporary one in tests). A missing or unreadable
/// file is an empty snapshot; a write is atomic so the widget never reads half a file.
public struct WatchComplicationStore {
  public static let fileName = "watch-complications.json"
  /// Names the hub whose snapshot the widget reads: the app writes it, the widget only reads it. Never a credential.
  static let activeHubMarker = "watch-active-hub.txt"
  private let url: URL

  public init(directory: URL) { url = directory.appendingPathComponent(Self.fileName) }

  /// One snapshot per hub: a device id of one hub never reads another hub's state. No hub (unpaired) has its own file.
  public init(directory: URL, hubId: String?) {
    let name = hubId.map(WatchThumbnailPolicy.directoryName(hubId:)) ?? "none"
    url = directory.appendingPathComponent("watch-complications-\(name).json")
  }

  /// The hub the snapshots follow; nil when unpaired.
  public static func activeHub(in directory: URL) -> String? {
    (try? String(contentsOf: directory.appendingPathComponent(activeHubMarker), encoding: .utf8)).flatMap { $0.isEmpty ? nil : $0 }
  }

  /// Written by the app when the active hub changes, before it asks the complications to redraw.
  public static func setActiveHub(_ hubId: String?, in directory: URL) {
    let marker = directory.appendingPathComponent(activeHubMarker)
    if let hubId, !hubId.isEmpty {
      try? Data(hubId.utf8).write(to: marker, options: .atomic)
    } else {
      try? FileManager.default.removeItem(at: marker)
    }
  }

  /// Run once, by the app, when the old single record was folded into the book: points the complications at that hub and
  /// moves the old snapshot to that hub's file (or drops it when that hub already has one).
  public static func finishMigration(of book: WatchPairingBook, in directory: URL) {
    let old = directory.appendingPathComponent(fileName)
    // The file moves BEFORE the marker names the hub, so a widget never reads the hub's file while it is still empty. A
    // death in between is repaired by `finishMigrationIfPending`, which also repairs a marker that names another hub.
    if FileManager.default.fileExists(atPath: old.path) {
      let target = WatchComplicationStore(directory: directory, hubId: book.activeHubId).url
      if !FileManager.default.fileExists(atPath: target.path) { try? FileManager.default.moveItem(at: old, to: target) }
      try? FileManager.default.removeItem(at: old)
    }
    setActiveHub(book.activeHubId, in: directory)
  }

  /// Run on every load of the book: the migration above is lost when the app dies between storing the book and running
  /// it, so whenever the old snapshot file still exists next to a book, it runs again (it is idempotent).
  public static func finishMigrationIfPending(of book: WatchPairingBook, in directory: URL) {
    guard !book.isEmpty else { return }
    let pending = FileManager.default.fileExists(atPath: directory.appendingPathComponent(fileName).path)
    guard pending || activeHub(in: directory) != book.activeHubId else { return }
    finishMigration(of: book, in: directory)
  }

  /// What every load of the book settles in the shared directory: a migration the app died before finishing, and the old
  /// snapshot of a watch the keychain ANSWERED is unpaired (`none`; an unreadable keychain is not that).
  public static func settle(book: WatchPairingBook, none: Bool, in directory: URL) {
    finishMigrationIfPending(of: book, in: directory)
    if none { dropOrphanedSnapshot(in: directory) }
  }

  /// The old single snapshot of a watch that turned out unpaired: no hub owns it, and a hub paired later must not
  /// inherit it.
  public static func dropOrphanedSnapshot(in directory: URL) {
    try? FileManager.default.removeItem(at: directory.appendingPathComponent(fileName))
  }

  public static func appGroupDirectory(bundle: Bundle = .main) -> URL? {
    guard let group = bundle.object(forInfoDictionaryKey: PushKitConfig.Key.appGroup) as? String, !group.isEmpty else { return nil }
    return FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
  }

  /// The store in the App Group container the Info.plist names, nil when the bundle has none.
  public static func appGroup(bundle: Bundle = .main) -> WatchComplicationStore? {
    guard let directory = appGroupDirectory(bundle: bundle) else { return nil }
    // A watch updated but not opened yet: no marker, the old file is still the snapshot of its one hub.
    if activeHub(in: directory) == nil,
      FileManager.default.fileExists(atPath: directory.appendingPathComponent(fileName).path)
    {
      return WatchComplicationStore(directory: directory)
    }
    return WatchComplicationStore(directory: directory, hubId: activeHub(in: directory))
  }

  public func load() -> WatchComplicationSnapshot {
    (try? Data(contentsOf: url)).flatMap(WatchComplicationSnapshot.decode) ?? WatchComplicationSnapshot()
  }

  @discardableResult
  public func save(_ snapshot: WatchComplicationSnapshot) -> Bool {
    guard let data = snapshot.encode() else { return false }
    return (try? data.write(to: url, options: .atomic)) != nil
  }

  /// Reads the latest, lets `change` edit it and writes it back, so a writer never lays an older copy over a newer one.
  @discardableResult
  public func update(_ change: (inout WatchComplicationSnapshot) -> Void) -> WatchComplicationSnapshot {
    var snapshot = load()
    change(&snapshot)
    save(snapshot)
    return snapshot
  }
}

// MARK: Staleness

public enum WatchComplicationFreshness {
  /// A state read longer ago than this is not drawn as a fact.
  public static let maxAge: Double = 30 * 60
  /// The last attempt to read it failed: the held state is trusted for a short while only.
  public static let maxAgeAfterFailure: Double = 5 * 60
  /// How soon the widget asks for a new timeline.
  public static let refreshInterval: Double = 15 * 60

  public static func isStale(readAt: Double, now: Double, lastReadFailed: Bool) -> Bool {
    now - readAt > (lastReadFailed ? maxAgeAfterFailure : maxAge)
  }

  /// The moment a state read at `readAt` stops being trustworthy, so the timeline carries an "unknown" entry from
  /// then on even when no refresh happens.
  public static func staleAt(readAt: Double) -> Double { readAt + maxAge }
}

// MARK: Look

/// What a complication draws, whatever the family: the device's catalog icon, its name, one state line and a tone.
public struct WatchComplicationLook: Equatable {
  /// A key of the generated icon catalog (`CatalogIcons`), always one this build can draw.
  public let icon: String
  public let title: String
  public let stateLine: String
  public let tone: WatchTileTone
  /// The state is not known (never read, read too long ago, the last read failed, or the hub no longer shows the
  /// device): drawn neutral, never in the tone of a state it cannot vouch for.
  public let unknown: Bool

  /// The catalog icon of the "choose a device" prompt.
  public static let promptIcon = "settings"

  /// A device with no state to claim: a camera is its name and icon only, and is never "unknown".
  static func carriesState(_ kind: String) -> Bool { kind != "camera" }

  /// The state line of a state-carrying kind: a measurement draws its value, everything else the hub's words.
  static func line(of entry: WatchDeviceSnapshot) -> String {
    switch entry.kind {
    case "sensor-measurement", "climate":
      return entry.value ?? entry.stateText
    default:
      return [entry.stateText, entry.value].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ")
    }
  }

  /// `entry` is the device's last good read (nil when there is none); `name` is what to call a device with no entry.
  public static func make(
    entry: WatchDeviceSnapshot?, now: Double, lastReadFailed: Bool, preferredLanguages: [String] = Locale.preferredLanguages
  ) -> WatchComplicationLook {
    guard let entry else { return unknownLook(title: nil, icon: nil, preferredLanguages: preferredLanguages) }
    guard carriesState(entry.kind) else {
      return WatchComplicationLook(icon: WatchTileIcon.key(entry.icon), title: entry.name, stateLine: "", tone: .muted, unknown: false)
    }
    if WatchComplicationFreshness.isStale(readAt: entry.readAt, now: now, lastReadFailed: lastReadFailed) {
      return unknownLook(title: entry.name, icon: entry.icon, preferredLanguages: preferredLanguages)
    }
    return WatchComplicationLook(
      icon: WatchTileIcon.key(entry.icon), title: entry.name, stateLine: line(of: entry),
      tone: entry.drawnTone, unknown: false)
  }

  private static func unknownLook(title: String?, icon: String?, preferredLanguages: [String]) -> WatchComplicationLook {
    WatchComplicationLook(
      icon: WatchTileIcon.key(icon),
      title: title ?? WatchComplicationText.text(.deviceFallbackName, preferredLanguages: preferredLanguages),
      stateLine: WatchComplicationText.text(.unknown, preferredLanguages: preferredLanguages), tone: .muted, unknown: true)
  }

  /// A device complication nobody configured yet.
  public static func prompt(preferredLanguages: [String] = Locale.preferredLanguages) -> WatchComplicationLook {
    WatchComplicationLook(
      icon: promptIcon, title: WatchComplicationText.text(.appName, preferredLanguages: preferredLanguages),
      stateLine: WatchComplicationText.text(.chooseDevice, preferredLanguages: preferredLanguages), tone: .muted,
      unknown: false)
  }
}

// MARK: Timeline

public enum WatchComplicationTimeline {
  /// The moments the widget draws an entry for: now, and the moment the state goes stale when that is still ahead.
  public static func entryDates(readAt: Double?, now: Double, lastReadFailed: Bool) -> [Double] {
    guard let readAt else { return [now] }
    let limit = lastReadFailed ? WatchComplicationFreshness.maxAgeAfterFailure : WatchComplicationFreshness.maxAge
    let stale = readAt + limit
    return stale > now ? [now, stale] : [now]
  }
}

// MARK: Picker

public enum WatchComplicationPicker {
  /// The devices the edit sheet offers: the favourites first, in the favourites' order, then the others in the order
  /// the hub listed them, then any other device the snapshot still holds. A device never read has no name and is not
  /// offered; a repeat is offered once.
  public static func order(_ snapshot: WatchComplicationSnapshot) -> [WatchDeviceSnapshot] {
    var seen = Set<Int>()
    let byId = Dictionary(snapshot.devices.map { ($0.deviceId, $0) }, uniquingKeysWith: { first, _ in first })
    let ids = snapshot.favourites + snapshot.listed + snapshot.devices.map(\.deviceId)
    return ids.compactMap { id in seen.insert(id).inserted ? byId[id] : nil }
  }

  /// What the gallery suggests: the first few favourites.
  public static func suggestions(_ snapshot: WatchComplicationSnapshot, limit: Int = 4) -> [WatchDeviceSnapshot] {
    Array(snapshot.favourites.compactMap { snapshot.device($0) }.prefix(limit))
  }
}

// MARK: Text

public enum WatchComplicationText {
  public enum Label: Equatable {
    case appName, unknown, chooseDevice, deviceFallbackName
    case deviceName, deviceDescription
    case tapOpenDevice, tapOpenApp, tapTypeName, deviceTypeName
    case talkName, talkDescription, talkFallbackName, chooseTarget, parameterTarget, talkTargetTypeName
    case runningNotRunning, runningFinished, runningEnds, runningEnergy, runningName, runningDescription
    case calNextName, calNextDescription, calCountdownName, calCountdownDescription
    case calTodayName, calTodayDescription, calFreeName, calFreeDescription
    case designName, designDescription
  }

  public static func text(
    _ label: Label, _ values: [String: String] = [:], preferredLanguages: [String] = Locale.preferredLanguages
  ) -> String {
    func t(_ key: String) -> String { NativeText.text("watch.complication.\(key)", values, preferredLanguages: preferredLanguages) }
    switch label {
    case .runningNotRunning: return t("runningNotRunning")
    case .runningFinished: return t("runningFinished")
    case .runningEnds: return t("runningEnds")
    case .runningEnergy: return t("runningEnergy")
    case .runningName: return t("runningName")
    case .runningDescription: return t("runningDescription")
    case .calNextName: return t("calNextName")
    case .calNextDescription: return t("calNextDescription")
    case .calCountdownName: return t("calCountdownName")
    case .calCountdownDescription: return t("calCountdownDescription")
    case .calTodayName: return t("calTodayName")
    case .calTodayDescription: return t("calTodayDescription")
    case .calFreeName: return t("calFreeName")
    case .calFreeDescription: return t("calFreeDescription")
    case .designName: return t("designName")
    case .designDescription: return t("designDescription")
    case .appName: return t("appName")
    case .unknown: return t("unknown")
    case .chooseDevice: return t("chooseDevice")
    case .deviceFallbackName: return t("deviceFallbackName")
    case .deviceName: return t("deviceName")
    case .deviceDescription: return t("deviceDescription")
    case .tapOpenDevice: return t("tapOpenDevice")
    case .tapOpenApp: return t("tapOpenApp")
    case .tapTypeName: return t("tapTypeName")
    case .deviceTypeName: return t("deviceTypeName")
    case .talkName: return t("talkName")
    case .talkDescription: return t("talkDescription")
    case .talkFallbackName: return t("talkFallbackName")
    case .chooseTarget: return t("chooseTarget")
    case .parameterTarget: return t("parameterTarget")
    case .talkTargetTypeName: return t("talkTargetTypeName")
    }
  }

  public static func text(_ tap: WatchComplicationTap, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    text(tap == .openDevice ? .tapOpenDevice : .tapOpenApp, preferredLanguages: preferredLanguages)
  }
}
