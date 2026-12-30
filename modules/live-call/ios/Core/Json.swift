import Foundation

/// JSON as it came. A whole message is judged field by field, so one odd field never hides the others.
enum JsonValue: Decodable {
  case object([String: JsonValue])
  case array([JsonValue])
  case text(String)
  case number(Double)
  case bool(Bool)
  case null

  init(from decoder: Decoder) throws {
    let value = try decoder.singleValueContainer()
    if value.decodeNil() {
      self = .null
    } else if let bool = try? value.decode(Bool.self) {
      self = .bool(bool)
    } else if let number = try? value.decode(Double.self) {
      self = .number(number)
    } else if let text = try? value.decode(String.self) {
      self = .text(text)
    } else if let array = try? value.decode([JsonValue].self) {
      self = .array(array)
    } else {
      self = .object(try value.decode([String: JsonValue].self))
    }
  }
}

/// The fields of a message, each read by the rule of the protocol. `nil`: not there, or not what it must be.
struct JsonFields {
  private let fields: [String: JsonValue]

  init(_ fields: [String: JsonValue]) { self.fields = fields }

  private static let counterMax = 0xffff_ffff
  private static let wordMaxChars = 64
  private static let wordsMax = 32

  var stream: Int? { whole("stream", from: 1).flatMap { $0 <= 0xffff ? $0 : nil } }

  func object(_ name: String) -> JsonFields? {
    guard case .object(let inner)? = fields[name] else { return nil }
    return JsonFields(inner)
  }

  func whole(_ name: String, from least: Int) -> Int? {
    guard case .number(let number)? = fields[name], let whole = Int(exactly: number), whole >= least else { return nil }
    return whole
  }

  func counter(_ name: String) -> Int? { whole(name, from: 0).flatMap { $0 <= Self.counterMax ? $0 : nil } }

  func flag(_ name: String) -> Bool? {
    guard case .bool(let flag)? = fields[name] else { return nil }
    return flag
  }

  func text(_ name: String, max: Int) -> String? {
    guard case .text(let text)? = fields[name], !text.isEmpty, text.utf16.count <= max else { return nil }
    return text
  }

  /// One of `known`, or `other`.
  func word(_ name: String, of known: Set<String>) -> String? {
    text(name, max: Self.wordMaxChars).map { known.contains($0) ? $0 : "other" }
  }

  func isNull(_ name: String) -> Bool {
    guard case .null? = fields[name] else { return false }
    return true
  }

  func words(_ name: String) -> [String]? {
    guard case .array(let list)? = fields[name], list.count <= Self.wordsMax else { return nil }
    let words = list.compactMap { item -> String? in
      guard case .text(let word) = item, !word.isEmpty, word.utf16.count <= Self.wordMaxChars else { return nil }
      return word
    }
    return words.count == list.count ? words : nil
  }
}
