import Foundation

// The app shortcut widget (planning#1824): one app of a server on the Home Screen, opened through the shell's landing
// link. Everything the widget draws is in the app group already: the app writes each server's app list there
// (`AppShortcutCatalog`), so the widget asks the hub nothing, neither to draw nor on a tap.

/// The widget kinds that draw the list: reloaded when it changes.
public enum AppShortcutKinds {
  public static let single = "DominevoAppShortcut"
  public static let several = "DominevoAppShortcuts"
  public static let all = [single, several]
}

/// One app a person may open on a server, as the shell listed it (`apps.listApps`, already filtered to the person).
public struct AppShortcutApp: Equatable, Sendable {
  /// The id the landing link takes.
  public let id: String
  public let label: String
  /// A key of the icon catalog (`CatalogIcons`); nil for an app whose icon is an image, or a key this build has not.
  public let icon: String?
  /// The tone of its tile, one of the palette's filled roles; nil draws the neutral tile.
  public let tone: AppShortcutTone?

  public init(id: String, label: String, icon: String?, tone: AppShortcutTone? = nil) {
    self.id = id
    self.label = label
    self.icon = icon
    self.tone = tone
  }
}

/// The tone of an app's tile. An app declares no colour: the app side gives each one a key of this closed list
/// (`src/apps/app-shortcut-tones.ts`), and every key is a role the generated palette already has a fill pair for.
public enum AppShortcutTone: String, CaseIterable, Equatable, Sendable {
  case primary, success, warning, danger, info, heat

  public var role: PaletteRole {
    switch self {
    case .primary: return .primary
    case .success: return .success
    case .warning: return .warning
    case .danger: return .danger
    case .info: return .info
    case .heat: return .heat
    }
  }
}

/// The pictures of the apps whose icon is an image their addon ships, drawn by the app: one bounded PNG per app, in the app group next to
/// the list and per slot like it. The app writes (atomically), the widget only reads; an app without a file draws the
/// neutral glyph. A file name is an app id, which is a landing segment: letters, digits, `-`, `_` and `.`, never a path.
public struct AppShortcutPictures {
  /// The side a picture is stored at, in pixels: three times the largest tile.
  public static let side = 156
  public static let maxBytes = 512 * 1024
  /// A picture older than this is drawn again: an addon that changes its icon keeps the address.
  public static let freshFor: TimeInterval = 24 * 3600

  private let directory: URL

  public init(directory: URL) { self.directory = directory }

  public init?(config: PushKitConfig) {
    guard let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: config.appGroup) else { return nil }
    self.init(directory: container.appendingPathComponent("app-shortcut-pictures", isDirectory: true))
  }

  private func folder(_ slot: PushSlot) -> URL { directory.appendingPathComponent(slot.id, isDirectory: true) }

  private func file(_ slot: PushSlot, _ appId: String) -> URL? {
    guard WidgetDeepLink.url(forLanding: appId, scheme: "") != nil, !appId.contains("/") else { return nil }
    return folder(slot).appendingPathComponent("\(appId).png", isDirectory: false)
  }

  /// PNG or JPEG bytes within the bound are kept; anything else is refused and the file the app had stays.
  @discardableResult public func write(slot: PushSlot, appId: String, data: Data) -> Bool {
    guard let url = file(slot, appId), !data.isEmpty, data.count <= Self.maxBytes, BucketImageStore.isImage(data) else { return false }
    do {
      try FileManager.default.createDirectory(at: folder(slot), withIntermediateDirectories: true)
      try data.write(to: url, options: .atomic)
      return true
    } catch { return false }
  }

  public func data(slot: PushSlot, appId: String) -> Data? {
    guard let url = file(slot, appId) else { return nil }
    return try? Data(contentsOf: url)
  }

  /// Is the picture there and recent enough not to be drawn again.
  public func isFresh(slot: PushSlot, appId: String, now: Date = Date()) -> Bool {
    guard let url = file(slot, appId), let written = (try? url.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate else { return false }
    return now.timeIntervalSince(written) < Self.freshFor
  }

  /// The pictures of apps the list no longer has, or whose icon is no longer an image, go.
  public func keep(slot: PushSlot, only appIds: Set<String>) {
    let names = (try? FileManager.default.contentsOfDirectory(atPath: folder(slot).path)) ?? []
    for name in names where !appIds.contains(String(name.dropLast(".png".count))) {
      try? FileManager.default.removeItem(at: folder(slot).appendingPathComponent(name))
    }
  }

  public func clear(slot: PushSlot) { try? FileManager.default.removeItem(at: folder(slot)) }

  public func clearAll() { try? FileManager.default.removeItem(at: directory) }
}

/// The apps of each server, kept in the app group per slot like the other widget data: one server's list is replaced
/// whole when the hub answers, and goes with its registration (sign-out, server removed).
public struct AppShortcutCatalog {
  /// The most apps one server's list keeps: what a picker can show.
  public static let maxApps = 64
  public static let maxLabel = 64

  private let defaults: UserDefaults
  private let key: String

  public init(defaults: UserDefaults, servicePrefix: String) {
    self.defaults = defaults
    self.key = "\(servicePrefix).appShortcutCatalog"
  }

  public init?(config: PushKitConfig) {
    guard let defaults = UserDefaults(suiteName: config.appGroup) else { return nil }
    self.init(defaults: defaults, servicePrefix: config.servicePrefix)
  }

  private typealias Snapshot = [String: [[String: String]]]

  private var snapshot: Snapshot { defaults.dictionary(forKey: key) as? Snapshot ?? [:] }

  /// Replaces ONE server's list with the hub's answer, in its order. An app whose id is not a landing segment could not be
  /// opened and is left out; a repeated id keeps its first entry. An EMPTY answer is kept as such: the hub said this
  /// person may open nothing, which is not the same as a server that never answered.
  public func replace(slot: PushSlot, with apps: [AppShortcutApp]) {
    var seen = Set<String>()
    let stored: [[String: String]] = apps.compactMap { app in
      let label = app.label.trimmingCharacters(in: .whitespacesAndNewlines)
      guard WidgetDeepLink.url(forLanding: app.id, scheme: "") != nil, !label.isEmpty, seen.insert(app.id).inserted else { return nil }
      var entry = ["id": app.id, "label": String(label.prefix(Self.maxLabel))]
      if let icon = app.icon, CatalogIcons.paths[icon] != nil { entry["icon"] = icon }
      if let tone = app.tone { entry["tone"] = tone.rawValue }
      return entry
    }
    var all = snapshot
    all[slot.id] = Array(stored.prefix(Self.maxApps))
    defaults.set(all, forKey: key)
  }

  /// One server's list goes with its registration (sign-out, server removal).
  public func clear(slot: PushSlot) {
    var all = snapshot
    all.removeValue(forKey: slot.id)
    defaults.set(all, forKey: key)
  }

  /// Every server's list: the device signed out.
  public func clearAll() { defaults.removeObject(forKey: key) }

  /// The apps of a server; nil while the app never wrote that server's list (unknown, not empty).
  public func apps(slot: PushSlot) -> [AppShortcutApp]? {
    snapshot[slot.id]?.compactMap { entry in
      guard let id = entry["id"], let label = entry["label"] else { return nil }
      return AppShortcutApp(id: id, label: label, icon: entry["icon"], tone: entry["tone"].flatMap(AppShortcutTone.init(rawValue:)))
    }
  }
}

/// What a placed widget stores of the app picked on it: its id and, for the day it is gone, the name it had. Both travel
/// in the one identifier the system keeps for a picked entity; an app id is a landing segment, so it never holds the bar.
public struct AppShortcutPick: Equatable, Sendable {
  public let id: String
  public let label: String

  public init(id: String, label: String) {
    self.id = id
    self.label = label
  }

  public init?(stored: String) {
    let parts = stored.split(separator: "|", maxSplits: 1, omittingEmptySubsequences: false)
    guard let id = parts.first, !id.isEmpty else { return nil }
    self.init(id: String(id), label: parts.count > 1 ? String(parts[1]) : String(id))
  }

  public var stored: String { "\(id)|\(label)" }
}

/// What one place of the widget shows.
public enum AppShortcutFace: Equatable, Sendable {
  /// No app was picked yet: the widget was just added.
  case choose
  /// The picked app, with where a tap lands.
  case app(AppShortcutApp)
  /// The picked app is no longer on its server's list: withdrawn, or no longer granted to this person.
  case gone(label: String)

  /// The glyph drawn when an app has none this build can draw: an icon never hides an app.
  public static let fallbackIcon = "layers"

  /// `picked` is what the widget stored when the app was chosen (its id, and its name for the day it is gone); `apps` is
  /// the server's list, nil while unknown. An app is gone only from a list that ANSWERED without it: with no list the
  /// stored pick is drawn, and its tap still works, because a landing link needs nothing but the id.
  public static func face(picked: (id: String, label: String)?, apps: [AppShortcutApp]?) -> AppShortcutFace {
    guard let picked, !picked.id.isEmpty else { return .choose }
    guard let apps else { return .app(AppShortcutApp(id: picked.id, label: picked.label, icon: nil)) }
    if let listed = apps.first(where: { $0.id == picked.id }) { return .app(listed) }
    return .gone(label: picked.label)
  }

  /// Where a tap lands: the app through the shell's landing link, else the app itself, which is where another one is
  /// chosen. Never nil for a drawn face, so no tap opens an empty page.
  public func url(scheme: String) -> URL? {
    if case .app(let app) = self, let landing = WidgetDeepLink.url(forLanding: app.id, scheme: scheme) { return landing }
    return WidgetDeepLink.home(scheme: scheme)
  }

  /// The key of the glyph to draw; nil for the two faces that draw their own mark.
  public var icon: String? {
    guard case .app(let app) = self else { return nil }
    return app.icon ?? Self.fallbackIcon
  }
}
