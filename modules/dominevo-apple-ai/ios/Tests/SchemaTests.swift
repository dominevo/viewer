import XCTest

@testable import DominevoAppleAiCore

final class SchemaTests: XCTestCase {
  private func parse(_ json: String) -> AppleAiSchema? {
    try? AppleAiSchemaParser.parse(json: json)
  }

  private func field(_ json: String) -> AppleAiSchema? {
    guard case .object(_, let properties)? = parse("{\"type\":\"object\",\"properties\":{\"f\":\(json)}}") else { return nil }
    return properties.first?.schema
  }

  func testEveryConstructOfTheSubsetIsKept() {
    XCTAssertEqual(field("{\"type\":\"string\",\"description\":\"The room\"}"), .string(description: "The room", constant: nil, maxLength: nil))
    XCTAssertEqual(field("{\"type\":\"string\",\"const\":\"Kitchen\"}"), .string(description: nil, constant: "Kitchen", maxLength: nil))
    XCTAssertEqual(field("{\"enum\":[\"Kitchen\",\"Meeting\"]}"), .choice(description: nil, values: ["Kitchen", "Meeting"]))
    XCTAssertEqual(field("{\"type\":\"integer\",\"minimum\":1,\"maximum\":5}"), .integer(description: nil, minimum: 1, maximum: 5))
    XCTAssertEqual(field("{\"type\":\"number\",\"minimum\":0,\"maximum\":1}"), .number(description: nil, minimum: 0, maximum: 1))
    XCTAssertEqual(field("{\"type\":\"boolean\"}"), .boolean(description: nil))
    XCTAssertEqual(
      field("{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"maxItems\":3}"),
      .array(description: nil, items: .string(description: nil, constant: nil, maxLength: nil), minItems: nil, maxItems: 3)
    )
  }

  func testRequiredDecidesWhichFieldsAreOptional() {
    let schema = parse("{\"type\":\"object\",\"properties\":{\"a\":{\"type\":\"string\"},\"b\":{\"type\":\"boolean\"}},\"required\":[\"b\"],\"additionalProperties\":false}")
    XCTAssertEqual(
      schema,
      .object(description: nil, properties: [
        AppleAiSchemaProperty(name: "a", schema: .string(description: nil, constant: nil, maxLength: nil), isOptional: true),
        AppleAiSchemaProperty(name: "b", schema: .boolean(description: nil), isOptional: false),
      ])
    )
  }

  /// The rule: what cannot be enforced is refused. Each line is a constraint that an earlier mapper could drop.
  func testAConstraintThatCannotBeHeldIsRefusedNeverDropped() {
    let refused = [
      "{\"type\":\"string\",\"pattern\":\"^K\"}",
      "{\"type\":\"string\",\"minLength\":2}",
      "{\"type\":\"string\",\"format\":\"date\"}",
      "{\"type\":\"number\",\"multipleOf\":0.5}",
      "{\"type\":\"number\",\"exclusiveMinimum\":0}",
      "{\"type\":\"integer\",\"minimum\":1.5}",
      "{\"type\":\"integer\",\"minimum\":5,\"maximum\":1}",
      "{\"type\":\"integer\",\"maximum\":1e30}",
      "{\"type\":\"number\",\"minimum\":\"0\"}",
      "{\"type\":\"number\",\"minimum\":true}",
      "{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"uniqueItems\":true}",
      "{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"minItems\":-1}",
      "{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"minItems\":4,\"maxItems\":2}",
      "{\"type\":\"array\"}",
      "{\"type\":\"array\",\"items\":[{\"type\":\"string\"}]}",
      "{\"type\":[\"string\",\"null\"]}",
      "{\"type\":\"null\"}",
      "{\"$ref\":\"#/defs/room\"}",
      "{\"anyOf\":[{\"type\":\"string\"},{\"type\":\"integer\"}]}",
      "{\"enum\":[1,2]}",
      "{\"enum\":[]}",
      "{\"enum\":[\"a\",\"a\"]}",
      "{\"type\":\"integer\",\"enum\":[\"a\"]}",
      "{\"type\":\"string\",\"const\":3}",
      "{\"type\":\"string\",\"description\":3}",
      "{\"type\":\"object\",\"properties\":{\"x\":{\"type\":\"string\"}},\"additionalProperties\":{\"type\":\"string\"}}",
      "{\"type\":\"object\",\"properties\":{\"x\":{\"type\":\"string\"}},\"required\":[\"y\"]}",
      "{\"type\":\"object\",\"properties\":{\"x\":{\"type\":\"string\"}},\"patternProperties\":{}}",
      "{\"type\":\"object\",\"properties\":{}}",
      "{\"type\":\"object\",\"properties\":{\"x\":true}}",
    ]
    for json in refused {
      XCTAssertNil(field(json), json)
    }
  }

  func testTheRootIsAnObject() {
    XCTAssertNil(parse("{\"type\":\"string\"}"))
    XCTAssertNil(parse("[1]"))
    XCTAssertNil(parse("not json"))
    XCTAssertNotNil(parse("{\"type\":\"object\",\"title\":\"Room\",\"properties\":{\"room\":{\"type\":\"string\"}}}"))
  }

  func testADocumentNestedPastTheBoundIsRefused() {
    func nested(_ levels: Int) -> String {
      var json = "{\"type\":\"string\"}"
      for _ in 0..<levels { json = "{\"type\":\"array\",\"items\":\(json)}" }
      return json
    }
    XCTAssertNotNil(field(nested(AppleAiSchemaParser.maxDepth - 1)))
    XCTAssertNil(field(nested(AppleAiSchemaParser.maxDepth + 1)))
  }

  /// The shape the hub's schema takes: an object at the root, two object levels, every field required, a longest
  /// string and a longest list.
  func testTheShellSchemaShapeMaps() throws {
    var fields: [String] = []
    for index in 0..<23 { fields.append("\"f\(index)\":{\"type\":\"string\",\"maxLength\":40}") }
    fields.append("\"inner\":{\"type\":\"object\",\"properties\":{\"tags\":{\"type\":\"array\",\"maxItems\":5,\"items\":{\"type\":\"string\",\"maxLength\":12}}},\"required\":[\"tags\"]}")
    let names = (0..<23).map { "\"f\($0)\"" } + ["\"inner\""]
    let json = "{\"type\":\"object\",\"properties\":{\(fields.joined(separator: ","))},\"required\":[\(names.joined(separator: ","))]}"
    guard case .object(_, let properties) = try AppleAiSchemaParser.parse(json: json) else { return XCTFail("not an object") }
    XCTAssertEqual(properties.count, 24)
    XCTAssertTrue(properties.allSatisfy { !$0.isOptional })
    XCTAssertEqual(properties.first { $0.name == "f0" }?.schema, .string(description: nil, constant: nil, maxLength: 40))
    XCTAssertEqual(
      properties.first { $0.name == "inner" }?.schema,
      .object(description: nil, properties: [
        AppleAiSchemaProperty(
          name: "tags", schema: .array(description: nil, items: .string(description: nil, constant: nil, maxLength: 12), minItems: nil, maxItems: 5),
          isOptional: false)
      ]))
  }

  func testALongestStringIsABoundNotAnAnnotation() {
    XCTAssertThrowsError(try AppleAiSchemaParser.parse(json: "{\"type\":\"object\",\"properties\":{\"a\":{\"type\":\"string\",\"maxLength\":0}}}"))
    XCTAssertThrowsError(try AppleAiSchemaParser.parse(json: "{\"type\":\"object\",\"properties\":{\"a\":{\"type\":\"string\",\"maxLength\":\"4\"}}}"))
    XCTAssertThrowsError(try AppleAiSchemaParser.parse(json: "{\"type\":\"object\",\"properties\":{\"a\":{\"type\":\"string\",\"const\":\"Kitchen\",\"maxLength\":3}}}"))
  }

  func testAStringPastItsBoundDoesNotHold() {
    let schema = AppleAiSchema.object(description: nil, properties: [
      AppleAiSchemaProperty(name: "room", schema: .string(description: nil, constant: nil, maxLength: 7), isOptional: false),
      AppleAiSchemaProperty(
        name: "tags", schema: .array(description: nil, items: .string(description: nil, constant: nil, maxLength: 3), minItems: nil, maxItems: nil),
        isOptional: false),
    ])
    XCTAssertTrue(AppleAiSchemaCheck.needed(schema))
    XCTAssertFalse(AppleAiSchemaCheck.needed(kitchenSchema))
    XCTAssertTrue(AppleAiSchemaCheck.holds(schema, json: "{\"room\":\"Kitchen\",\"tags\":[\"abc\",\"\u{1F600}\u{1F600}\u{1F600}\"]}"))
    XCTAssertFalse(AppleAiSchemaCheck.holds(schema, json: "{\"room\":\"Kitchens\",\"tags\":[]}"))
    XCTAssertFalse(AppleAiSchemaCheck.holds(schema, json: "{\"room\":\"Kitchen\",\"tags\":[\"abcd\"]}"))
    XCTAssertFalse(AppleAiSchemaCheck.holds(schema, json: "{\"room\":7,\"tags\":[]}"))
    XCTAssertFalse(AppleAiSchemaCheck.holds(schema, json: "{\"room\":"))
  }
}
