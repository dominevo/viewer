import Foundation

/// Which catalog icon a control cell draws (planning#1297). The icon is the hub's: every device entry carries `ik`, an
/// icon-catalog key, resolved from the device's own choice, its role and its type. The phone's own picks (the app writes
/// them into the app group) win, exactly as in the app's linked-devices panel. There is no family table here: a key
/// nobody can draw gets ONE neutral catalog icon, and the miss is logged by the caller.
public enum ControlIcon {
  /// An action has no device and so no `ik`.
  public static let actionKey = "play"
  /// What the header's open-in-app button draws when the push names no icon, or one the catalog lacks.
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

/// The phone's own icon picks, hub slot -> camera -> device -> icon key, in the app group. The app writes one slice per
/// hub (`writeControlIcons`, keyed like the registration slots) and the content extension reads the slice of the hub
/// that sent the push: camera and device ids are per hub, so two hubs can use the same ids for different things.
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

  private typealias Snapshot = [String: [String: [String: String]]]

  private var snapshot: Snapshot { defaults.dictionary(forKey: key) as? Snapshot ?? [:] }

  /// Replaces ONE hub's slice: `picks[camera][device] = key`. Entries with an empty key are dropped; the other hubs'
  /// slices are untouched.
  public func replace(slot: PushSlot, with picks: [String: [String: String]]) {
    var stored: [String: [String: String]] = [:]
    for (camera, devices) in picks {
      let kept = devices.filter { !$0.value.isEmpty }
      if !kept.isEmpty { stored[camera] = kept }
    }
    var all = snapshot
    if stored.isEmpty { all.removeValue(forKey: slot.id) } else { all[slot.id] = stored }
    defaults.set(all, forKey: key)
  }

  /// One hub's slice goes with its registration (sign-out, hub removal).
  public func clear(slot: PushSlot) { replace(slot: slot, with: [:]) }

  /// Every hub's slice: the device signed out.
  public func clearAll() { defaults.removeObject(forKey: key) }

  public func pick(slot: PushSlot, camera: Int, device: Int) -> String? {
    snapshot[slot.id]?[String(camera)]?[String(device)]
  }
}
