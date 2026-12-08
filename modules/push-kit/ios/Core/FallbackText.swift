import Foundation

/// What a notification says when it could not be opened (no key, a failed
/// decryption). Two languages are enough here; the extension has no catalog.
public enum FallbackText {
  public struct Text: Equatable {
    public let title: String
    public let body: String
  }

  public static func make(preferredLanguages: [String] = Locale.preferredLanguages) -> Text {
    let italian = preferredLanguages.first.map { $0.lowercased().hasPrefix("it") } ?? false
    return italian
      ? Text(title: "Nuova notifica", body: "Apri l'app per leggerla.")
      : Text(title: "New notification", body: "Open the app to read it.")
  }
}
