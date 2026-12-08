import Foundation
import XCTest

@testable import PushKitCore

struct Vector {
  let name: String
  let userInfo: [String: Any]
  let plaintext: [String: Any]?
  let keyFile: String
  let sealedForOtherKey: Bool
}

enum Fixtures {
  static func data(_ name: String) throws -> Data {
    guard let url = Bundle.module.url(forResource: name, withExtension: nil, subdirectory: "Fixtures") else {
      throw NSError(domain: "Fixtures", code: 1, userInfo: [NSLocalizedDescriptionKey: "missing \(name)"])
    }
    return try Data(contentsOf: url)
  }

  static func json(_ name: String) throws -> [String: Any] {
    try JSONSerialization.jsonObject(with: try data(name)) as! [String: Any]
  }

  /// The PEM string exactly as the device stores it (JSON-wrapped by the backend).
  static func privateKey(_ file: String) throws -> String {
    try json(file)["privateKey"] as! String
  }

  static func vector(_ name: String) throws -> Vector {
    let raw = try json("vector-\(name).json")
    return Vector(
      name: name, userInfo: raw["userInfo"] as! [String: Any], plaintext: raw["plaintext"] as? [String: Any],
      keyFile: raw["key"] as! String, sealedForOtherKey: raw["sealedForOtherKey"] as! Bool)
  }

  static let vectorNames = [
    "dominevo-actions", "ipv6-background-call", "unicode-and-api-actions",
    "critical-no-extras", "plaintext-payload",
  ]

  static func decryptor(_ keyFile: String = "TEST-ONLY-keypair.json") throws -> EnvelopeDecryptor {
    try EnvelopeDecryptor(privateKeyPEM: try privateKey(keyFile))
  }
}

func jsonEqual(_ a: Any, _ b: Any, file: StaticString = #filePath, line: UInt = #line) {
  XCTAssertTrue((a as AnyObject).isEqual(b), "\(a) != \(b)", file: file, line: line)
}
