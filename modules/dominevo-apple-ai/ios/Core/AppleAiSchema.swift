import Foundation

/// The schema of a structured answer, as far as the system model can be HELD to it. Every case maps to one
/// construct of the model's guided generation, so a value of this type is a schema the model cannot answer outside.
public indirect enum AppleAiSchema: Equatable, Sendable {
  case object(description: String?, properties: [AppleAiSchemaProperty])
  /// `maxLength` counts Unicode scalars, as JSON Schema does. Guided generation has no length construct: the
  /// bound is told to the model and CHECKED on the finished answer (`AppleAiSchemaCheck`), so it is held, not dropped.
  case string(description: String?, constant: String?, maxLength: Int?)
  /// One of these strings.
  case choice(description: String?, values: [String])
  case integer(description: String?, minimum: Int?, maximum: Int?)
  case number(description: String?, minimum: Double?, maximum: Double?)
  case boolean(description: String?)
  case array(description: String?, items: AppleAiSchema, minItems: Int?, maxItems: Int?)
}

public struct AppleAiSchemaProperty: Equatable, Sendable {
  public let name: String
  public let schema: AppleAiSchema
  public let isOptional: Bool
}

/// A schema this module will not run. It carries no text: the schema belongs to the app.
public struct AppleAiSchemaRefusal: Error, Equatable {
  public init() {}
}

/// Reads a JSON Schema document into `AppleAiSchema`.
///
/// RULE: a keyword that constrains the answer and has no counterpart in guided generation is REFUSED, never
/// dropped. A dropped bound gives an answer that looks checked and is not: the app would get a value outside the
/// schema it wrote, from an engine that declares its structured answers as constrained.
public enum AppleAiSchemaParser {
  /// Keywords that describe and do not constrain.
  private static let annotations: Set<String> = ["type", "description", "title", "$schema", "$id"]
  /// Deeper than any schema the shell accepts; a bound, so a hostile document cannot exhaust the stack.
  public static let maxDepth = 8
  /// Largest magnitude read as an integer bound: exact in a `Double`, far inside `Int`. `Int(Double)` traps
  /// outside `Int`'s range, and a trap here would take the app down on a schema an app wrote.
  private static let maxIntegerBound = 9_007_199_254_740_991.0

  public static func parse(json: String) throws -> AppleAiSchema {
    guard let data = json.data(using: .utf8), let document = try? JSONSerialization.jsonObject(with: data) else {
      throw AppleAiSchemaRefusal()
    }
    return try parse(document)
  }

  public static func parse(_ document: Any) throws -> AppleAiSchema {
    guard let node = document as? [String: Any] else { throw AppleAiSchemaRefusal() }
    let root = try map(node, depth: 0)
    // Guided generation answers an object; a bare string or list at the root has no named field to fill.
    guard case .object = root else { throw AppleAiSchemaRefusal() }
    return root
  }

  private static func allow(_ node: [String: Any], _ allowed: Set<String>) throws {
    for key in node.keys where !annotations.contains(key) && !allowed.contains(key) { throw AppleAiSchemaRefusal() }
  }

  private static func description(_ node: [String: Any]) throws -> String? {
    guard let raw = node["description"] else { return nil }
    guard let text = raw as? String else { throw AppleAiSchemaRefusal() }
    return text
  }

  /// A JSON number that is not a boolean. `JSONSerialization` gives both as `NSNumber`.
  private static func number(_ value: Any) -> Double? {
    guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
    let double = number.doubleValue
    return double.isFinite ? double : nil
  }

  private static func isBoolean(_ value: Any) -> Bool {
    guard let number = value as? NSNumber else { return false }
    return CFGetTypeID(number) == CFBooleanGetTypeID()
  }

  private static func integer(_ node: [String: Any], _ key: String, atLeast: Double? = nil) throws -> Int? {
    guard let raw = node[key] else { return nil }
    guard let value = number(raw), value == value.rounded(), abs(value) <= maxIntegerBound else { throw AppleAiSchemaRefusal() }
    if let atLeast, value < atLeast { throw AppleAiSchemaRefusal() }
    return Int(value)
  }

  private static func bound(_ node: [String: Any], _ key: String) throws -> Double? {
    guard let raw = node[key] else { return nil }
    guard let value = number(raw) else { throw AppleAiSchemaRefusal() }
    return value
  }

  private static func map(_ node: [String: Any], depth: Int) throws -> AppleAiSchema {
    guard depth <= maxDepth else { throw AppleAiSchemaRefusal() }
    let about = try description(node)
    if let values = node["enum"] {
      guard let strings = values as? [String], !strings.isEmpty, Set(strings).count == strings.count else { throw AppleAiSchemaRefusal() }
      if let type = node["type"], (type as? String) != "string" { throw AppleAiSchemaRefusal() }
      try allow(node, ["enum"])
      return .choice(description: about, values: strings)
    }
    // A union of types, a reference and a combinator all arrive here without a single string type.
    guard let type = node["type"] as? String else { throw AppleAiSchemaRefusal() }
    switch type {
    case "object":
      return try object(node, about, depth)
    case "string":
      try allow(node, ["const", "maxLength"])
      let longest = try integer(node, "maxLength", atLeast: 1)
      guard let constant = node["const"] else { return .string(description: about, constant: nil, maxLength: longest) }
      guard let value = constant as? String else { throw AppleAiSchemaRefusal() }
      if let longest, value.unicodeScalars.count > longest { throw AppleAiSchemaRefusal() }
      return .string(description: about, constant: value, maxLength: longest)
    case "integer":
      try allow(node, ["minimum", "maximum"])
      let low = try integer(node, "minimum")
      let high = try integer(node, "maximum")
      if let low, let high, low > high { throw AppleAiSchemaRefusal() }
      return .integer(description: about, minimum: low, maximum: high)
    case "number":
      try allow(node, ["minimum", "maximum"])
      let low = try bound(node, "minimum")
      let high = try bound(node, "maximum")
      if let low, let high, low > high { throw AppleAiSchemaRefusal() }
      return .number(description: about, minimum: low, maximum: high)
    case "boolean":
      try allow(node, [])
      return .boolean(description: about)
    case "array":
      try allow(node, ["items", "minItems", "maxItems"])
      guard let items = node["items"] as? [String: Any] else { throw AppleAiSchemaRefusal() }
      let low = try integer(node, "minItems", atLeast: 0)
      let high = try integer(node, "maxItems", atLeast: 0)
      if let low, let high, low > high { throw AppleAiSchemaRefusal() }
      return .array(description: about, items: try map(items, depth: depth + 1), minItems: low, maxItems: high)
    default:
      throw AppleAiSchemaRefusal()
    }
  }

  private static func object(_ node: [String: Any], _ about: String?, _ depth: Int) throws -> AppleAiSchema {
    try allow(node, ["properties", "required", "additionalProperties"])
    // The model fills the declared fields and no other. `false` says exactly that; `true` asks for a freedom the
    // answer never uses, and a schema for the extra fields would be dropped.
    if let extra = node["additionalProperties"], !isBoolean(extra) { throw AppleAiSchemaRefusal() }
    let properties: [String: Any]
    if let raw = node["properties"] {
      guard let declared = raw as? [String: Any] else { throw AppleAiSchemaRefusal() }
      properties = declared
    } else {
      properties = [:]
    }
    var required: Set<String> = []
    if let raw = node["required"] {
      guard let names = raw as? [String] else { throw AppleAiSchemaRefusal() }
      required = Set(names)
    }
    for name in required where properties[name] == nil { throw AppleAiSchemaRefusal() }
    // An object with no field gives the model nothing to answer.
    guard !properties.isEmpty else { throw AppleAiSchemaRefusal() }
    // Sorted: a dictionary has no order, and the same schema must always become the same prompt.
    let mapped = try properties.keys.sorted().map { name -> AppleAiSchemaProperty in
      guard let child = properties[name] as? [String: Any] else { throw AppleAiSchemaRefusal() }
      return AppleAiSchemaProperty(name: name, schema: try map(child, depth: depth + 1), isOptional: !required.contains(name))
    }
    return .object(description: about, properties: mapped)
  }
}

/// The bounds guided generation cannot hold by construction, checked on the finished answer. Today that is one:
/// the longest a string may be. Everything else in `AppleAiSchema` the model cannot answer outside.
public enum AppleAiSchemaCheck {
  /// Whether this schema has a bound that needs the check at all.
  public static func needed(_ schema: AppleAiSchema) -> Bool {
    switch schema {
    case .string(_, _, let maxLength): return maxLength != nil
    case .object(_, let properties): return properties.contains { needed($0.schema) }
    case .array(_, let items, _, _): return needed(items)
    case .choice, .integer, .number, .boolean: return false
    }
  }

  /// `false` when the document is not JSON or a string in it is longer than its schema allows.
  public static func holds(_ schema: AppleAiSchema, json: String) -> Bool {
    guard let data = json.data(using: .utf8), let value = try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed]) else {
      return false
    }
    return holds(schema, value)
  }

  private static func holds(_ schema: AppleAiSchema, _ value: Any) -> Bool {
    switch schema {
    case .string(_, _, let maxLength):
      guard let maxLength else { return true }
      guard let text = value as? String else { return false }
      return text.unicodeScalars.count <= maxLength
    case .object(_, let properties):
      guard let fields = value as? [String: Any] else { return false }
      return properties.allSatisfy { property in
        guard let field = fields[property.name], !(field is NSNull) else { return true }
        return holds(property.schema, field)
      }
    case .array(_, let items, _, _):
      guard let list = value as? [Any] else { return false }
      return list.allSatisfy { holds(items, $0) }
    case .choice, .integer, .number, .boolean:
      return true
    }
  }
}
