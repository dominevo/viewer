import XCTest

@testable import PushKitCore

/// What the hub adds to the sealed payload (planning#1242): `media`, `sentAt`, `ttl`, `kind`, `asleep`. Each is
/// optional, because an older hub or a trimmed push sends none of them.
final class DeliveryFactsTests: XCTestCase {
  private func parse(_ extra: [String: Any], att: [String] = []) throws -> PushPayload {
    var info: [String: Any] = ["att": att, "tit": "Door"]
    info.merge(extra) { _, new in new }
    return try PushPayload.parse(userInfo: info) { _ in Data() }
  }

  func testPresentKeysAreDecoded() throws {
    let payload = try parse(
      [
        "media": [["t": "IMAGE", "bytes": 120_000], ["t": "VIDEO", "bytes": NSNull()]], "sentAt": 1_700_000_000_000.0,
        "ttl": 90, "kind": "person", "asleep": true,
      ], att: ["LIVE:https://h.example.com/e", "IMAGE:artifact:art_IMAGE", "VIDEO:artifact:art_VIDEO"])
    XCTAssertEqual(payload.mediaHints, [PushMediaHint(kind: "IMAGE", bytes: 120_000), PushMediaHint(kind: "VIDEO", bytes: nil)])
    XCTAssertEqual(payload.sentAtMs, 1_700_000_000_000)
    XCTAssertEqual(payload.ttlSeconds, 90)
    XCTAssertEqual(payload.eventKind, "person")
    XCTAssertEqual(payload.asleep, true)
    let items = MediaHandOver.items(for: payload)
    XCTAssertEqual(items.map(\.bytes), [120_000, nil])
  }

  func testAbsentKeysLeaveEverythingUnknown() throws {
    let payload = try parse([:], att: ["IMAGE:artifact:art_IMAGE"])
    XCTAssertTrue(payload.mediaHints.isEmpty)
    XCTAssertNil(payload.sentAtMs)
    XCTAssertNil(payload.ttlSeconds)
    XCTAssertNil(payload.eventKind)
    XCTAssertNil(payload.asleep)
    XCTAssertEqual(MediaHandOver.items(for: payload).map(\.bytes), [nil])
    XCTAssertNil(DeliveryHandOver.userInfoValue(for: payload))
    XCTAssertEqual(DeliveryHandOver.facts(fromUserInfo: [:]), .unknown)
  }

  func testATrimmedPayloadMayKeepOnlySomeKeys() throws {
    // Over 4 KB the media list goes first, then the rest, so any subset can arrive.
    let payload = try parse(["sentAt": 5_000.0, "ttl": 30], att: ["IMAGE:artifact:art_IMAGE", "GIF:artifact:art_GIF"])
    XCTAssertTrue(payload.mediaHints.isEmpty)
    XCTAssertEqual(MediaHandOver.items(for: payload).map(\.bytes), [nil, nil])
    XCTAssertEqual(payload.sentAtMs, 5_000)
    XCTAssertNil(payload.eventKind)
    XCTAssertNil(payload.asleep)
  }

  func testNullAndNonsenseSizesAreUnknownNeverZero() throws {
    let payload = try parse(
      ["media": [["t": "IMAGE", "bytes": 0], ["t": "GIF", "bytes": -4], ["t": "VIDEO", "bytes": "9"], "junk", ["t": "AUDIO"],
        ["t": "IMAGE", "bytes": 1e30], ["t": "IMAGE", "bytes": 1.5]]],
      att: ["IMAGE:artifact:art_IMAGE", "GIF:artifact:art_GIF", "VIDEO:artifact:art_VIDEO", "AUDIO:artifact:art_AUDIO"])
    XCTAssertEqual(payload.mediaHints.map(\.bytes), [nil, nil, nil, nil, nil, nil, nil])
    XCTAssertEqual(MediaHandOver.items(for: payload).map(\.bytes), [nil, nil, nil, nil])
  }

  func testAHintForAnotherKindIsIgnoredAndTimesNeedToBePositive() throws {
    let payload = try parse(
      ["media": [["t": "GIF", "bytes": 777]], "sentAt": 0, "ttl": true, "asleep": "yes"], att: ["IMAGE:artifact:art_IMAGE"])
    XCTAssertEqual(MediaHandOver.items(for: payload).map(\.bytes), [nil])
    XCTAssertNil(payload.sentAtMs)
    XCTAssertNil(payload.ttlSeconds)
    XCTAssertNil(payload.asleep)
  }

  func testTheDeviceIdIsAPositiveIntegerOrNothing() throws {
    XCTAssertEqual(try parse(["deviceId": 42]).deviceId, 42)
    XCTAssertNil(try parse([:]).deviceId)
    XCTAssertNil(try parse(["deviceId": 0]).deviceId)
    XCTAssertNil(try parse(["deviceId": -3]).deviceId)
    XCTAssertNil(try parse(["deviceId": "42"]).deviceId)
    XCTAssertNil(try parse(["deviceId": true]).deviceId)
    XCTAssertNil(try parse(["deviceId": 4.5]).deviceId)
  }

  func testTheDeviceIdTravelsInTheHandOverAndIsDroppedWhenMalformed() throws {
    let payload = try parse(["deviceId": 42])
    let info: [AnyHashable: Any] = [PushKitUserInfo.delivery: try XCTUnwrap(DeliveryHandOver.userInfoValue(for: payload))]
    XCTAssertEqual(DeliveryHandOver.facts(fromUserInfo: info).deviceId, 42)
    XCTAssertNil(DeliveryHandOver.userInfoValue(for: try parse([:])))
    for bad: Any in [0, -1, "7", false] {
      XCTAssertNil(DeliveryHandOver.facts(fromUserInfo: [PushKitUserInfo.delivery: ["deviceId": bad]]).deviceId)
    }
  }

  func testTheFullPayloadKeepsTheDeviceIdWhenItInheritsHubAccess() throws {
    let merged = try parse(["deviceId": 9]).inheritingHubAccess(from: try parse(["h": "https://hub.example.com", "k": "cap"]))
    XCTAssertEqual(merged.deviceId, 9)
  }

  func testAsleepFalseIsKeptApartFromAbsent() throws {
    XCTAssertEqual(try parse(["asleep": false]).asleep, false)
    XCTAssertNil(try parse([:]).asleep)
  }

  func testTheHandOverRoundTripsThroughUserInfo() throws {
    let payload = try parse(
      ["media": [["t": "IMAGE", "bytes": 4_321], ["t": "GIF", "bytes": NSNull()]], "sentAt": 1_700_000_000_000.0, "ttl": 90, "kind": "person", "asleep": false],
      att: ["IMAGE:artifact:art_IMAGE", "GIF:artifact:art_GIF"])
    let info: [AnyHashable: Any] = [
      PushKitUserInfo.media: try XCTUnwrap(MediaHandOver.userInfoValue(for: payload)),
      PushKitUserInfo.delivery: try XCTUnwrap(DeliveryHandOver.userInfoValue(for: payload)),
    ]
    XCTAssertEqual(MediaHandOver.items(fromUserInfo: info), MediaHandOver.items(for: payload))
    XCTAssertEqual(MediaHandOver.items(fromUserInfo: info).map(\.bytes), [4_321, nil])
    let facts = DeliveryHandOver.facts(fromUserInfo: info)
    XCTAssertEqual(facts.sentAt, Date(timeIntervalSince1970: 1_700_000_000))
    XCTAssertEqual(facts.ttlSeconds, 90)
    XCTAssertEqual(facts.kind, "person")
    XCTAssertEqual(facts.asleep, false)
  }

  func testTheFullPayloadKeepsTheFactsWhenItInheritsHubAccess() throws {
    let full = try parse(["sentAt": 5_000.0, "ttl": 30, "kind": "k", "asleep": true, "media": [["t": "IMAGE", "bytes": 9]]])
    let trimmed = try parse(["h": "https://hub.example.com", "k": "cap"])
    let merged = full.inheritingHubAccess(from: trimmed)
    XCTAssertEqual(merged.hub, "https://hub.example.com")
    XCTAssertEqual(merged.sentAtMs, 5_000)
    XCTAssertEqual(merged.ttlSeconds, 30)
    XCTAssertEqual(merged.eventKind, "k")
    XCTAssertEqual(merged.asleep, true)
    XCTAssertEqual(merged.mediaHints.map(\.bytes), [9])
  }

  func testATrimmedPushWithoutFactsTakesThemFromTheOtherAndSelfWins() throws {
    let trimmed = try parse(["h": "https://hub.example.com", "k": "cap"])
    let full = try parse(["sentAt": 5_000.0, "ttl": 30, "media": [["t": "IMAGE", "bytes": 9]]])
    let filled = trimmed.inheritingHubAccess(from: full)
    XCTAssertEqual(filled.hub, "https://hub.example.com")
    XCTAssertEqual(filled.mediaHints.map(\.bytes), [9])
    XCTAssertEqual(filled.sentAtMs, 5_000)
    XCTAssertEqual(filled.ttlSeconds, 30)
    let own = try parse(["ttl": 99, "h": "https://own.example.com", "k": "own"])
    let merged = own.inheritingHubAccess(from: full)
    XCTAssertEqual(merged.ttlSeconds, 99)
    XCTAssertEqual(merged.sentAtMs, 5_000)
    XCTAssertEqual(merged.hub, "https://own.example.com")
  }
}
