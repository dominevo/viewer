import Foundation

/// Which catalog icon a control cell draws (planning#1297). The icon is the hub's: every device entry carries `ik`, an
/// icon-catalog key, resolved from the device's own choice, its role and its type. The phone's own picks (the app writes
/// them into the app group) win, exactly as in the app's linked-devices panel. There is no family table here: a key
/// nobody can draw gets ONE neutral catalog icon, and the miss is logged by the caller.
public enum ControlIcon {
  /// An action has no device and so no `ik`.
  public static let actionKey = "play"
  /// What the "Open in app" cell draws.
  public static let openAppKey = "external-link"
  /// The icon for a key that is missing or not in the catalog.
  public static let neutralKey = "circle"

  public enum Resolution: Equatable {
    case icon(String)
    /// `missing`: the first key that was asked for and could not be drawn; nil when no key was given at all.
    case neutral(missing: String?)
  }

  /// The first candidate the catalog has (the phone's pick, then the hub's `ik`); otherwise the neutral icon.
  public static func resolve(local: String?, hub: String?, exists: (String) -> Bool) -> Resolution {
    let asked = [local, hub].compactMap { key -> String? in
      guard let key, !key.isEmpty else { return nil }
      return key
    }
    if let found = asked.first(where: exists) { return .icon(found) }
    return .neutral(missing: asked.first)
  }
}

/// The phone's own icon picks, camera -> device -> icon key, in the app group. The app writes it from its camera
/// preferences (`writeControlIcons`) and the content extension reads it: a snapshot, replaced whole.
public struct ControlIconPicks {
  private let defaults: UserDefaults
  private let key: String

  public init(defaults: UserDefaults, servicePrefix: String) {
    self.defaults = defaults
    self.key = "\(servicePrefix).controlIconPicks"
  }

  public init?(config: PushKitConfig) {
    guard let defaults = UserDefaults(suiteName: config.appGroup) else { return nil }
    self.init(defaults: defaults, servicePrefix: config.servicePrefix)
  }

  /// `picks[camera][device] = key`. Entries with an empty key are dropped.
  public func replace(with picks: [String: [String: String]]) {
    var stored: [String: [String: String]] = [:]
    for (camera, devices) in picks {
      let kept = devices.filter { !$0.value.isEmpty }
      if !kept.isEmpty { stored[camera] = kept }
    }
    defaults.set(stored, forKey: key)
  }

  public func pick(camera: Int, device: Int) -> String? {
    let all = defaults.dictionary(forKey: key) as? [String: [String: String]]
    return all?[String(camera)]?[String(device)]
  }
}
