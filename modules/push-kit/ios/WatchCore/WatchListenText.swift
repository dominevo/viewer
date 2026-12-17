import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The listen button's words, from the app's locale files through `NativeText`.
public enum WatchListenText {
  public enum Label: Equatable { case listen, stop, unavailable, noRoute }

  public static func text(_ label: Label, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    let key: String
    switch label {
    case .listen: key = "watch.listen.listen"
    case .stop: key = "watch.listen.stop"
    case .unavailable: key = "watch.listen.unavailable"
    case .noRoute: key = "watch.listen.noRoute"
    }
    return NativeText.text(key, [:], preferredLanguages: preferredLanguages)
  }
}
