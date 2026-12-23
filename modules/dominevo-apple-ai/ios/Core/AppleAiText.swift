import Foundation

public enum AppleAiText {
  /// Cuts to at most `maxUnits` UTF-16 code units, the unit JavaScript measures a string in, and never inside a
  /// character: a flag, an accented letter or an emoji is kept whole or left out.
  public static func cut(_ text: String, maxUnits: Int) -> (text: String, truncated: Bool) {
    guard maxUnits >= 0 else { return ("", !text.isEmpty) }
    if text.utf16.count <= maxUnits { return (text, false) }
    var units = 0
    var end = text.startIndex
    for index in text.indices {
      let next = text.index(after: index)
      let width = text[index..<next].utf16.count
      if units + width > maxUnits { break }
      units += width
      end = next
    }
    return (String(text[..<end]), true)
  }

  public static func isBlank(_ text: String) -> Bool {
    text.allSatisfy { $0.isWhitespace || $0.isNewline }
  }
}
