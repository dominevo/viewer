import Foundation

/// The widget push token (planning#1443): WidgetKit hands it to the widget extension, which stores it in the App Group; the
/// app reads it at its next foreground and gives it to the relay (the extension has no App Attest session to do so).
public enum WidgetPushToken {
  /// The relay takes the token as lowercase hex.
  public static func hex(_ token: Data) -> String { token.map { String(format: "%02x", $0) }.joined() }

  /// What the app must hold after WidgetKit reported `token` for `widgetCount` push-enabled widgets: nothing when no widget is left.
  public static func held(token: Data, widgetCount: Int) -> String? {
    widgetCount > 0 && !token.isEmpty ? hex(token) : nil
  }
}

/// One file in the App Group container: the extension writes, the app reads. Same placement as `WidgetDesignStore`.
public struct WidgetPushTokenStore {
  public static let fileName = "widget-push-token.txt"
  private let url: URL

  public init(directory: URL) { url = directory.appendingPathComponent(Self.fileName) }

  public static func appGroup(bundle: Bundle = .main) -> WidgetPushTokenStore? {
    guard let group = bundle.object(forInfoDictionaryKey: PushKitConfig.Key.appGroup) as? String, !group.isEmpty,
      let directory = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
    else { return nil }
    return WidgetPushTokenStore(directory: directory)
  }

  /// Only a file that does not exist is `absent` (nothing was handed over, or it was withdrawn). A file that exists and cannot be
  /// read, or does not hold a hex token, is `unreadable`: the app must not take that for a withdrawal.
  public func read() -> WidgetPushTokenRead {
    guard FileManager.default.fileExists(atPath: url.path) else { return .absent }
    guard let data = try? Data(contentsOf: url), let text = String(data: data, encoding: .utf8) else { return .unreadable }
    let token = text.trimmingCharacters(in: .whitespacesAndNewlines)
    return !token.isEmpty && token.allSatisfy(\.isHexDigit) ? .token(token) : .unreadable
  }

  /// `nil` withdraws the token. True when the file is as asked afterwards. The file is written with the protection class
  /// `completeUntilFirstUserAuthentication`: the extension can receive a new token while the phone is locked, after the
  /// first unlock since boot, and a stricter class would make that write fail.
  @discardableResult
  public func save(_ token: String?) -> Bool {
    guard let token else {
      try? FileManager.default.removeItem(at: url)
      return !FileManager.default.fileExists(atPath: url.path)
    }
    #if os(iOS)
      let options: Data.WritingOptions = [.atomic, .completeFileProtectionUntilFirstUserAuthentication]
    #else
      let options: Data.WritingOptions = [.atomic]
    #endif
    return (try? Data(token.utf8).write(to: url, options: options)) != nil
  }
}

/// What the App Group holds: a token, nothing (none handed over, or withdrawn), or something that cannot be told.
public enum WidgetPushTokenRead: Equatable {
  case token(String)
  case absent
  case unreadable
}
