import Foundation

/// The walkie's words, from the app's locale files through `NativeText` (`native.walkie.*`).
public enum WalkieText {
  /// The one PushToTalk channel of the app; the product name reads the same in every language.
  public static let channelName = "Dominevo"

  public static func title(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("walkie.title", preferredLanguages: preferredLanguages)
  }

  public static func hold(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("walkie.hold", preferredLanguages: preferredLanguages)
  }

  public static func reply(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("walkie.reply", preferredLanguages: preferredLanguages)
  }

  /// The speaker as the call screen and the page name them; a push without a name is "Someone".
  public static func speaker(_ name: String?, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    name ?? NativeText.text("walkie.someone", preferredLanguages: preferredLanguages)
  }

  /// The system call's caller line: "Interfono · <speaker>".
  public static func callTitle(speaker name: String?, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text(
      "walkie.call", ["speaker": speaker(name, preferredLanguages: preferredLanguages)],
      preferredLanguages: preferredLanguages)
  }

  public static func receiving(speaker name: String?, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text(
      "walkie.receiving", ["speaker": speaker(name, preferredLanguages: preferredLanguages)],
      preferredLanguages: preferredLanguages)
  }

  /// The notice under the button once a talk ended; nil for an end that needs none (the speaker let go).
  public static func notice(for end: WalkieEnd, preferredLanguages: [String] = Locale.preferredLanguages) -> String? {
    let key: String
    switch end {
    case .refused(.busy): key = "walkie.busy"
    case .refused(.unavailable): key = "walkie.unavailable"
    case .refused(.noTarget): key = "walkie.noTarget"
    case .refused(.noTransport): key = "walkie.noTransport"
    case .refused(.other), .failed: key = "walkie.failed"
    case .sendFailed, .listenFailed: key = "walkie.audioLost"
    case .remoteEnded, .revoked: return nil
    }
    return NativeText.text(key, preferredLanguages: preferredLanguages)
  }

  public static func micDenied(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("walkie.micDenied", preferredLanguages: preferredLanguages)
  }

  public static func empty(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("walkie.empty", preferredLanguages: preferredLanguages)
  }

  public static func loadFailed(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("walkie.loadFailed", preferredLanguages: preferredLanguages)
  }
}
