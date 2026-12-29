import XCTest

@testable import DominevoDeviceKeyCore

/// The vectors that the hub and every app run. `HUB_PROOF_VECTORS` names the file, as for the JavaScript specs:
///
///     HUB_PROOF_VECTORS=<path>/hub-proof-vectors.json swift test
final class HubProofVectorTests: XCTestCase {
  private struct Vectors: Decodable {
    struct Key: Decodable { let publicKeySpki: String }
    struct Asked: Decodable { let origin: String; let nonce: String }
    struct Proof: Decodable {
      let name: String
      let key: String
      let asked: Asked
      /// `nil`: not in the form of a proof, so no app gets as far as the signature.
      let answer: Answer?
      let verifies: Bool

      enum CodingKeys: CodingKey { case name, key, asked, answer, verifies }

      init(from decoder: Decoder) throws {
        let fields = try decoder.container(keyedBy: CodingKeys.self)
        name = try fields.decode(String.self, forKey: .name)
        key = try fields.decode(String.self, forKey: .key)
        asked = try fields.decode(Asked.self, forKey: .asked)
        verifies = try fields.decode(Bool.self, forKey: .verifies)
        let read = try? fields.decode(Answer.self, forKey: .answer)
        answer = read?.isProof == true ? read : nil
      }
    }
    struct Answer: Decodable {
      let v: Int
      let keyId: String
      let alg: String
      let ts: Int
      let via: String
      let sig: String

      var isProof: Bool { v == 1 && alg == "ES256" && ["lan", "vpn", "proxy", "other"].contains(via) }
    }
    let publicKeys: [String: Key]
    let proofs: [Proof]
  }

  private func bytes(_ base64Url: String) -> Data? {
    if base64Url.contains("=") { return nil }
    let standard = base64Url.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
    return Data(base64Encoded: standard + String(repeating: "=", count: (4 - standard.count % 4) % 4))
  }

  func testEveryVector() throws {
    guard let path = ProcessInfo.processInfo.environment["HUB_PROOF_VECTORS"] else {
      throw XCTSkip("HUB_PROOF_VECTORS names no file")
    }
    let vectors = try JSONDecoder().decode(Vectors.self, from: Data(contentsOf: URL(fileURLWithPath: path)))
    XCTAssertGreaterThanOrEqual(vectors.proofs.count, 43)
    var reached = 0
    for proof in vectors.proofs {
      guard let answer = proof.answer, let signature = bytes(answer.sig) else {
        XCTAssertFalse(proof.verifies, proof.name)
        continue
      }
      let spki = try XCTUnwrap(bytes(try XCTUnwrap(vectors.publicKeys[proof.key]).publicKeySpki))
      let text = [
        "dominevo-hub-proof-v1", proof.asked.origin, proof.asked.nonce, answer.keyId, String(answer.ts), answer.via,
      ].joined(separator: "\n")
      let outcome = Es256.verify(publicKeySpki: spki, signature: signature, message: Data(text.utf8))
      XCTAssertEqual(outcome, proof.verifies ? .valid : .invalid, proof.name)
      reached += 1
    }
    print("hub proof vectors: \(vectors.proofs.count) read, \(reached) of them reached the verifier")
  }
}
