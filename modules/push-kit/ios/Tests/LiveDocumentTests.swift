import XCTest

@testable import PushKitCore

final class LiveDocumentTests: XCTestCase {
  private let slot = PushSlot.hub(key: "server-a")
  private let washer: [String: Any] = [
    "id": "d7", "title": "Washing machine", "subtitle": "Cotton", "icon": "washing-machine", "tone": "primary", "state": "running",
    "startedAt": 1_798_000_000_000, "endsAt": 1_798_005_400_000, "endsAtSource": "device",
  ]
  private func document(_ items: [Any], _ extra: [String: Any] = [:]) -> [String: Any] {
    ["v": 1, "group": "devices", "at": 1_798_000_100_000, "more": 0, "items": items].merging(extra) { $1 }
  }
  private func decode(_ object: [String: Any]) throws -> LiveDocument {
    try LiveDocument.decode(try JSONSerialization.data(withJSONObject: object))
  }

  func testReadsARowAndIgnoresWhatItDoesNotKnow() throws {
    var row = washer
    row["speed"] = 9
    row["steps"] = ["done": 1]
    let read = try decode(document([row], ["later": true]))
    let item = try XCTUnwrap(read.items.first)
    XCTAssertEqual(item.title, "Washing machine")
    XCTAssertEqual(item.tone, .primary)
    XCTAssertEqual(item.endsAt, Date(timeIntervalSince1970: 1_798_005_400))
    XCTAssertFalse(item.endIsEstimate)
    XCTAssertFalse(read.hideNames)
  }

  func testAMalformedFieldIsAbsentAndAMalformedRowIsLeftOut() throws {
    var odd = washer
    odd["endsAt"] = "soon"
    odd["fraction"] = 7
    odd["image"] = "https://elsewhere.example/x.png"
    let read = try decode(document([odd, ["id": "x"], "text", ["id": "y", "title": "Y", "state": "dancing"]]))
    XCTAssertEqual(read.items.map(\.id), ["d7"])
    XCTAssertNil(read.items[0].endsAt)
    XCTAssertEqual(read.items[0].fraction, 1)
    XCTAssertNil(read.items[0].imageId, "only a hub artifact key names a picture")
  }

  func testAtMostThreeRowsAndTheRestIsCounted() throws {
    let rows = (0..<5).map { index in washer.merging(["id": "d\(index)"]) { $1 } }
    let read = try decode(document(rows, ["more": 2]))
    XCTAssertEqual(read.items.count, 3)
    XCTAssertEqual(read.more, 4)
  }

  func testANewerDocumentAndAnEmptyOneAreNamed() {
    XCTAssertThrowsError(try decode(document([washer], ["v": 2]))) { XCTAssertEqual($0 as? LiveCardProblem, .newer) }
    XCTAssertThrowsError(try decode(document([]))) { XCTAssertEqual($0 as? LiveCardProblem, .format) }
    XCTAssertThrowsError(try LiveDocument.decode(Data("x".utf8))) { XCTAssertEqual($0 as? LiveCardProblem, .format) }
  }

  /// An addon may later send its own card design: whatever is in that place, this build draws its fixed layouts.
  func testADesignNeverChangesNorBreaksTheCard() throws {
    let plain = try decode(document([washer]))
    XCTAssertNil(plain.design)
    let designs: [(Any, LiveDesignRef?)] = [
      (["v": 1, "key": "design:abc"], LiveDesignRef(version: 1, key: "design:abc")),
      (["v": 99, "key": "design:abc", "tree": ["type": "stack", "children": [1, "x"]]], LiveDesignRef(version: 99, key: "design:abc")),
      (["v": 1.5, "key": "design:abc"], nil), (["tree": ["type": "stack"]], nil), ("design:abc", nil), ([1, 2], nil), (NSNull(), nil),
    ]
    for (design, expected) in designs {
      let read = try decode(document([washer], ["design": design]))
      XCTAssertEqual(read.items, plain.items)
      XCTAssertEqual(read.design, expected)
      let item = try XCTUnwrap(read.lead)
      let now = Date(timeIntervalSince1970: 1_798_000_200)
      XCTAssertEqual(
        LiveLook.make(item, document: read, now: now, isStale: false), LiveLook.make(item, document: plain, now: now, isStale: false))
    }
  }

  func testTheLeadIsWhatNeedsAPersonThenTheSoonestEnd() throws {
    let at = Date(timeIntervalSince1970: 0)
    func item(_ id: String, _ state: LiveState = .running, ends: Double? = nil) -> LiveItem {
      LiveItem(id: id, title: id, icon: "wind", state: state, endsAt: ends.map { Date(timeIntervalSince1970: $0) })
    }
    func lead(_ items: [LiveItem]) -> String? { LiveDocument(group: "g", at: at, items: items).lead?.id }
    XCTAssertEqual(lead([item("a"), item("b", ends: 90), item("c", ends: 60)]), "c")
    XCTAssertEqual(lead([item("a", ends: 10), item("b", .waiting)]), "b")
    XCTAssertEqual(lead([item("a", .done, ends: 5), item("b")]), "b")
    XCTAssertEqual(lead([item("a", .done)]), "a")
  }

  // MARK: Sealed

  func testOpensWithThePhonesOwnKeyWhicheverSlotHoldsIt() throws {
    let store = InMemorySecretStore()
    let key = try LiveSeal.commit(store, slot: slot)
    let sealed = try LiveSeal.seal(document([washer]), store: store, slot: slot)
    let resolver = PushKeyResolver(config: LiveSeal.config, store: store)
    for fingerprint in [key.fingerprint, nil, "unknown"] {
      let card = LiveCard.open(sealed: sealed, fingerprint: fingerprint, resolver: resolver)
      XCTAssertEqual(card.outcome, "ok")
    }
  }

  func testEveryFailureHasItsOwnName() throws {
    let store = InMemorySecretStore()
    let other = InMemorySecretStore()
    _ = try LiveSeal.commit(store, slot: slot)
    _ = try LiveSeal.commit(other, slot: slot)
    let sealed = try LiveSeal.seal(document([washer]), store: store, slot: slot)
    func outcome(_ sealed: String, _ store: InMemorySecretStore) -> String {
      LiveCard.open(sealed: sealed, fingerprint: nil, resolver: PushKeyResolver(config: LiveSeal.config, store: store)).outcome
    }
    XCTAssertEqual(outcome(sealed, InMemorySecretStore()), "no-key")
    XCTAssertEqual(outcome(sealed, other), "wrong-key")
    XCTAssertEqual(outcome("not sealed", store), "sealed")
    let newer = try LiveSeal.seal(document([washer], ["v": 9]), store: store, slot: slot)
    XCTAssertEqual(outcome(newer, store), "newer")
  }
}
