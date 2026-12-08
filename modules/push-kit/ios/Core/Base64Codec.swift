import Foundation

enum Base64Codec {
  /// Decodes standard or URL-safe base64, padded or not. Anything else is nil
  /// (no whitespace skipping: a payload is machine produced).
  static func decode(_ string: String) -> Data? {
    guard !string.isEmpty else { return nil }
    var normalized = string
      .replacingOccurrences(of: "-", with: "+")
      .replacingOccurrences(of: "_", with: "/")
    let remainder = normalized.count % 4
    if remainder != 0 { normalized += String(repeating: "=", count: 4 - remainder) }
    return Data(base64Encoded: normalized)
  }
}
