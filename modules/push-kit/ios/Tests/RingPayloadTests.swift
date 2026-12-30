import Foundation
import XCTest

@testable import PushKitCore

final class RingPayloadTests: XCTestCase {
  private func ring(_ overrides: [String: Any] = [:]) -> [String: Any] {
    var body: [String: Any] = ["v": 1, "op": "ring", "cid": "evt-42", "dev": 7, "nam": " Front door "]
    for (key, value) in overrides { body[key] = value }
    return ["ring": body]
  }

  private let refuse: (String) throws -> Data = { _ in throw EnvelopeError.keyUnwrapFailed }

  func testAClearRingParses() {
    guard case .ring(let payload) = RingPayload.parse(userInfo: ring(), decrypt: refuse) else {
      return XCTFail("expected a ring")
    }
    XCTAssertEqual(payload.operation, .ring)
    XCTAssertEqual(payload.callId, "evt-42")
    XCTAssertEqual(payload.deviceId, 7)
    XCTAssertEqual(payload.displayName, "Front door")
    XCTAssertNil(payload.expiresAt)
  }

  func testASealedRingIsOpenedWithTheDecryptor() throws {
    let plaintext = try JSONSerialization.data(withJSONObject: ring(["op": "cancel", "rsn": "answered-elsewhere"]))
    let parsed = RingPayload.parse(userInfo: ["e": "sealed"]) { sealed in
      XCTAssertEqual(sealed, "sealed")
      return plaintext
    }
    guard case .ring(let payload) = parsed else { return XCTFail("expected a ring") }
    XCTAssertEqual(payload.operation, .cancel)
    XCTAssertEqual(payload.reason, "answered-elsewhere")
  }

  func testWhatCannotBeReadIsNamedNotThrown() {
    XCTAssertEqual(RingPayload.parse(userInfo: ["e": "sealed"], decrypt: refuse), .invalid(.decryptionFailed))
    XCTAssertEqual(RingPayload.parse(userInfo: ["aps": [:]], decrypt: refuse), .invalid(.notARing))
    XCTAssertEqual(RingPayload.parse(userInfo: ring(["v": 2]), decrypt: refuse), .invalid(.unsupportedVersion))
    XCTAssertEqual(RingPayload.parse(userInfo: ring(["dev": 0]), decrypt: refuse), .invalid(.malformed))
    XCTAssertEqual(RingPayload.parse(userInfo: ring(["op": "dial"]), decrypt: refuse), .invalid(.malformed))
    XCTAssertEqual(RingPayload.parse(userInfo: ring(["cid": "a/../b"]), decrypt: refuse), .invalid(.malformed))
    XCTAssertEqual(RingPayload.parse(userInfo: ring(["cid": "a?hub=x"]), decrypt: refuse), .invalid(.malformed))
  }

  func testTheSamePressIsTheSameCall() {
    XCTAssertEqual(RingPayload.callUUID(for: "evt-42"), RingPayload.callUUID(for: "evt-42"))
    XCTAssertNotEqual(RingPayload.callUUID(for: "evt-42"), RingPayload.callUUID(for: "evt-43"))
  }

  func testRingTimeIsBoundedAndAnExpiredRingIsZero() {
    let now = Date(timeIntervalSince1970: 1_000)
    func payload(exp: Double?) -> RingPayload {
      guard case .ring(let p) = RingPayload.parse(userInfo: ring(exp.map { ["exp": $0] } ?? [:]), decrypt: refuse)
      else { fatalError("fixture") }
      return p
    }
    XCTAssertEqual(payload(exp: nil).ringSeconds(now: now), RingPayload.defaultRingSeconds)
    XCTAssertEqual(payload(exp: 1_010_000).ringSeconds(now: now), 10)
    XCTAssertEqual(payload(exp: 999_000).ringSeconds(now: now), 0)
    XCTAssertEqual(payload(exp: 9_000_000).ringSeconds(now: now), RingPayload.maxRingSeconds)
  }

  func testOnlyItsOwnCallClearsAnAnsweredRing() throws {
    let name = "ring-tests-\(UUID().uuidString)"
    let defaults = try XCTUnwrap(UserDefaults(suiteName: name))
    defer { defaults.removePersistentDomain(forName: name) }
    let store = AnsweredRingStore(defaults: defaults, servicePrefix: "t")
    let at = Date(timeIntervalSince1970: 5_000)
    store.write(AnsweredRing(callId: "evt-42", deviceId: 7, hubId: nil, at: at))
    store.clear(callId: "evt-41")
    XCTAssertEqual(store.consume(now: at)?.callId, "evt-42")
    store.write(AnsweredRing(callId: "evt-42", deviceId: 7, hubId: nil, at: at))
    store.clear(callId: "evt-42")
    XCTAssertNil(store.consume(now: at))
  }

  func testAnAnsweredRingIsReadOnceAndGoesStale() {
    let defaults = UserDefaults(suiteName: "ring-tests-\(UUID().uuidString)")!
    let store = AnsweredRingStore(defaults: defaults, servicePrefix: "t")
    let at = Date(timeIntervalSince1970: 5_000)
    store.write(AnsweredRing(callId: "evt-42", deviceId: 7, hubId: "hub-a", at: at))
    XCTAssertEqual(store.consume(now: at.addingTimeInterval(5))?.deviceId, 7)
    XCTAssertNil(store.consume(now: at.addingTimeInterval(5)))
    store.write(AnsweredRing(callId: "evt-42", deviceId: 7, hubId: nil, at: at))
    XCTAssertNil(store.consume(now: at.addingTimeInterval(AnsweredRingStore.timeToLive + 1)))
  }
}
