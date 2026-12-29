import CryptoKit
import XCTest

@testable import DominevoDeviceKeyCore

final class Es256Tests: XCTestCase {
  private let key = P256.Signing.PrivateKey()
  private let message = Data("a text".utf8)
  private var spki: Data { key.publicKey.derRepresentation }

  private func signature(over text: Data) throws -> Data { try key.signature(for: text).rawRepresentation }

  private func verify(key spki: Data? = nil, signature: Data, message: Data? = nil) -> Es256.Outcome {
    Es256.verify(publicKeySpki: spki ?? self.spki, signature: signature, message: message ?? self.message)
  }

  func testAcceptsWhatTheKeySigned() throws {
    XCTAssertEqual(verify(signature: try signature(over: message)), .valid)
    XCTAssertEqual(verify(signature: try signature(over: Data()), message: Data()), .valid)
  }

  func testReadsASliceOfALongerBuffer() throws {
    let buffer = Data([9, 9, 9]) + (try signature(over: message)) + Data([9])
    let keys = Data([9]) + spki
    XCTAssertEqual(verify(key: keys.dropFirst(), signature: buffer.dropFirst(3).prefix(64)), .valid)
  }

  func testRefusesAnotherTextAndAnotherKey() throws {
    let good = try signature(over: message)
    XCTAssertEqual(verify(signature: good, message: Data("another".utf8)), .invalid)
    XCTAssertEqual(verify(key: P256.Signing.PrivateKey().publicKey.derRepresentation, signature: good), .invalid)
  }

  func testRefusesEverySignatureThatIsNot64Bytes() throws {
    let good = try signature(over: message)
    let der = try key.signature(for: message).derRepresentation
    for wrong in [Data(), good.dropLast(), good + Data([0]), der, Data(count: 1_000_000)] {
      XCTAssertEqual(verify(signature: wrong), .invalid, "\(wrong.count) bytes")
    }
  }

  func testRefusesHalvesOutOfRange() throws {
    let good = try signature(over: message)
    let order = Data([
      0xff, 0xff, 0xff, 0xff, 0x00, 0x00, 0x00, 0x00, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
      0xbc, 0xe6, 0xfa, 0xad, 0xa7, 0x17, 0x9e, 0x84, 0xf3, 0xb9, 0xca, 0xc2, 0xfc, 0x63, 0x25, 0x51,
    ])
    for half in [Data(count: 32), order, Data(repeating: 0xff, count: 32)] {
      XCTAssertEqual(verify(signature: half + good.suffix(32)), .invalid)
      XCTAssertEqual(verify(signature: good.prefix(32) + half), .invalid)
      XCTAssertEqual(verify(signature: half + half), .invalid)
    }
  }

  func testTakesAMessageUpToItsLimit() throws {
    let longest = Data(count: Es256.maxMessageLength)
    let longer = Data(count: Es256.maxMessageLength + 1)
    XCTAssertEqual(verify(signature: try signature(over: longest), message: longest), .valid)
    XCTAssertEqual(verify(signature: try signature(over: longer), message: longer), .invalid)
  }

  func testSaysThatAKeyCannotBeUsed() throws {
    let good = try signature(over: message)
    func changed(_ index: Int, _ value: UInt8) -> Data {
      var copy = spki
      copy[index] = value
      return copy
    }
    let wrong: [(String, Data)] = [
      ("nothing", Data()),
      ("one byte less", spki.dropLast()),
      ("one byte more", spki + Data([0])),
      ("another curve of the same length", changed(22, 0x08)),
      ("a compressed point", changed(26, 0x02)),
      ("a short compressed key", key.publicKey.compressedRepresentation),
      ("the bare point", key.publicKey.x963Representation),
      ("a point that is not on the curve", changed(90, spki[90] ^ 1)),
      ("the point zero", spki.prefix(27) + Data(count: 64)),
      ("a P-384 key", P384.Signing.PrivateKey().publicKey.derRepresentation),
      ("text", Data(repeating: 0x41, count: 91)),
      ("a megabyte", Data(count: 1_000_000)),
    ]
    for (name, spki) in wrong {
      XCTAssertEqual(verify(key: spki, signature: good), .unusableKey, name)
    }
  }
}
