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
    XCTAssertEqual(field("{\"type\":\"string\",\"description\":\"The room\"}"), .string(description: "The room", constant: nil))
    XCTAssertEqual(field("{\"type\":\"string\",\"const\":\"Kitchen\"}"), .string(description: nil, constant: "Kitchen"))
    XCTAssertEqual(field("{\"enum\":[\"Kitchen\",\"Meeting\"]}"), .choice(description: nil, values: ["Kitchen", "Meeting"]))
    XCTAssertEqual(field("{\"type\":\"integer\",\"minimum\":1,\"maximum\":5}"), .integer(description: nil, minimum: 1, maximum: 5))
    XCTAssertEqual(field("{\"type\":\"number\",\"minimum\":0,\"maximum\":1}"), .number(description: nil, minimum: 0, maximum: 1))
    XCTAssertEqual(field("{\"type\":\"boolean\"}"), .boolean(description: nil))
    XCTAssertEqual(
      field("{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"maxItems\":3}"),
      .array(description: nil, items: .string(description: nil, constant: nil), minItems: nil, maxItems: 3)
    )
  }

  func testRequiredDecidesWhichFieldsAreOptional() {
    let schema = parse("{\"type\":\"object\",\"properties\":{\"a\":{\"type\":\"string\"},\"b\":{\"type\":\"boolean\"}},\"required\":[\"b\"],\"additionalProperties\":false}")
    XCTAssertEqual(
      schema,
      .object(description: nil, properties: [
        AppleAiSchemaProperty(name: "a", schema: .string(description: nil, constant: nil), isOptional: true),
        AppleAiSchemaProperty(name: "b", schema: .boolean(description: nil), isOptional: false),
      ])
    )
  }

  /// The rule: what cannot be enforced is refused. Each line is a constraint that an earlier mapper could drop.
  func testAConstraintThatCannotBeHeldIsRefusedNeverDropped() {
    let refused = [
      "{\"type\":\"string\",\"pattern\":\"^K\"}",
      "{\"type\":\"string\",\"minLength\":2}",
      "{\"type\":\"string\",\"maxLength\":20}",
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
}
