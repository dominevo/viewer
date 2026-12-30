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

extension JsonValue {
  /// The text as Foundation's reader can take it. `nil`: nested deeper than `LiveProtocol.textMaxDepth`: the reader
  /// goes down one call for each level, and a queue's thread has 512 KB of stack. It also refuses a number that no
  /// double holds, which the hub reads as `Infinity` or 0: such a 0 stays a 0, and such an infinity becomes an empty
  /// object, which no field that wants a number or a word takes. Anything that is not JSON stays as it is.
  static func readable(_ text: String) -> Data? {
    var read: [UInt8] = []
    var run: [UInt8] = []
    var depth = 0
    var isInText = false
    var isEscaped = false
    func endRun() {
      if !run.isEmpty { read += number(run) }
      run = []
    }
    for byte in text.utf8 {
      if isInText {
        read.append(byte)
        if !isEscaped && byte == UInt8(ascii: "\"") { isInText = false }
        isEscaped = !isEscaped && byte == UInt8(ascii: "\\")
        continue
      }
      if numberBytes.contains(byte) {
        run.append(byte)
        continue
      }
      endRun()
      switch byte {
      case UInt8(ascii: "\""): isInText = true
      case UInt8(ascii: "["), UInt8(ascii: "{"):
        depth += 1
        if depth > LiveProtocol.textMaxDepth { return nil }
      case UInt8(ascii: "]"), UInt8(ascii: "}"): depth -= 1
      default: break
      }
      read.append(byte)
    }
    endRun()
    return Data(read)
  }

  private static let numberBytes = Set("0123456789+-.eE".utf8)
  private static let numberForm = #"^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?$"#

  private static func number(_ run: [UInt8]) -> [UInt8] {
    let text = String(decoding: run, as: UTF8.self)
    guard let value = Double(text), value.isInfinite || value == 0,
      text.range(of: numberForm, options: .regularExpression) != nil
    else { return run }
    return Array((value == 0 ? "0" : "{}").utf8)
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
