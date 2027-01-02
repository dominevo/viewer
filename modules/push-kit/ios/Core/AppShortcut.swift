import Foundation

// The app shortcut widget (planning#1824): one app of a server on the Home Screen, opened through the shell's landing
// link. Everything the widget draws is in the app group already: the app writes each server's app list there
// (`AppShortcutCatalog`), so the widget asks the hub nothing, neither to draw nor on a tap.

/// One app a person may open on a server, as the shell listed it (`apps.listApps`, already filtered to the person).
public struct AppShortcutApp: Equatable, Sendable {
  /// The id the landing link takes.
  public let id: String
  public let label: String
  /// A key of the icon catalog (`CatalogIcons`); nil for an app whose icon is an image, or a key this build has not.
  public let icon: String?

  public init(id: String, label: String, icon: String?) {
    self.id = id
    self.label = label
    self.icon = icon
  }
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
      return AppShortcutApp(id: id, label: label, icon: entry["icon"])
    }
  }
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
