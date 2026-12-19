import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The pure half of the walkie complication (planning#1305): one complication names one target (a device or a group)
/// and a tap opens the watch app on that target's talk page. The widget cannot ask the hub who can be reached (the
/// call needs the app's installation id), so the app writes the target list into the shared snapshot and the
/// configuration sheet offers it. A tap NEVER opens the microphone: the page it lands on is a hold-to-talk button.

// MARK: Key

/// The string an App Intent entity carries for a target: `d:<deviceId>` or `g:<groupId>`.
public enum WatchTalkKey {
  public static func encode(_ target: WalkieTarget) -> String {
    switch target {
    case .device(let id): return "d:\(id)"
    case .group(let id): return "g:\(id)"
    }
  }

  /// nil for a key that names nothing: a malformed id, a device id that is not positive, an empty group id.
  public static func decode(_ key: String) -> WalkieTarget? {
    guard key.count > 2 else { return nil }
    let rest = String(key.dropFirst(2))
    switch key.prefix(2) {
    case "d:":
      guard let id = Int(rest), id > 0, String(id) == rest else { return nil }
      return .device(id)
    case "g:": return .group(rest)
    default: return nil
    }
  }
}

/// One target as the app last read it from the hub, as the configuration sheet lists it.
public struct WatchTalkTarget: Codable, Equatable, Identifiable {
  public let key: String
  public let name: String
  public var id: String { key }

  public init(target: WalkieTarget, name: String) {
    key = WatchTalkKey.encode(target)
    self.name = name
  }

  public var target: WalkieTarget? { WatchTalkKey.decode(key) }
}

// MARK: Look and link

public enum WatchTalkLook {
  /// What the complication draws for a configured key: the target's name (the snapshot's, or the generic one when the
  /// snapshot no longer holds it) and "hold to talk"; an unconfigured one asks to choose.
  public static func make(
    key: String?, snapshot: WatchComplicationSnapshot, preferredLanguages: [String] = Locale.preferredLanguages
  ) -> WatchComplicationLook {
    guard let key, let target = WatchTalkKey.decode(key) else {
      return WatchComplicationLook(
        symbol: "gearshape", title: WatchComplicationText.text(.talkName, preferredLanguages: preferredLanguages),
        stateLine: WatchComplicationText.text(.chooseTarget, preferredLanguages: preferredLanguages), tone: .muted,
        unknown: false)
    }
    let name = snapshot.talkTarget(key)?.name ?? WatchComplicationText.text(.talkFallbackName, preferredLanguages: preferredLanguages)
    let symbol: String
    switch target {
    case .device: symbol = "mic.fill"
    case .group: symbol = "person.2.fill"
    }
    return WatchComplicationLook(
      symbol: symbol, title: name, stateLine: WalkieText.hold(preferredLanguages: preferredLanguages), tone: .primary,
      unknown: false)
  }

  /// The link a tap carries: the target's talk page, or the home for a complication nobody configured.
  public static func url(key: String?) -> URL {
    guard let key, let target = WatchTalkKey.decode(key) else { return WatchDeepLink.url(for: .home) }
    return WatchDeepLink.url(for: .talk(target))
  }
}
