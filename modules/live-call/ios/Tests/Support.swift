import Foundation
import XCTest

enum Vectors {
  private static let folder = URL(fileURLWithPath: #filePath)
    .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    .appendingPathComponent("vectors")

  static func protocolFile() throws -> [String: Any] { try object("protocol.json") }
  static func scenarios(_ part: String) throws -> [[String: Any]] { try list(object("scenarios.json"), part) }

  static func addresses(_ part: String) throws -> [String] {
    let list = try XCTUnwrap(object("addresses.json")[part] as? [String])
    XCTAssertFalse(list.isEmpty, part)
    return list
  }

  static func list(_ file: [String: Any], _ part: String) throws -> [[String: Any]] {
    let list = try XCTUnwrap(file[part] as? [[String: Any]])
    XCTAssertFalse(list.isEmpty, part)
    return list
  }

  private static func object(_ name: String) throws -> [String: Any] {
    let data = try Data(contentsOf: folder.appendingPathComponent(name))
    return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
  }
}

extension Data {
  init(hex: String) {
    let digits = Array(hex.utf8)
    self.init(stride(from: 0, to: digits.count - 1, by: 2).map { UInt8(String(decoding: digits[$0...$0 + 1], as: UTF8.self), radix: 16)! })
  }

  var hex: String { map { String(format: "%02x", $0) }.joined() }
}
