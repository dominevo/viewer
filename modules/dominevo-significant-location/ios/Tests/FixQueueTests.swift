import XCTest
@testable import SignificantLocationCore

private final class MemoryStore: KeyValueStore {
  var values: [String: Any] = [:]
  func data(forKey key: String) -> Data? { values[key] as? Data }
  func set(_ data: Data?, forKey key: String) { values[key] = data }
  func bool(forKey key: String) -> Bool { (values[key] as? Bool) ?? false }
  func set(_ value: Bool, forKey key: String) { values[key] = value }
}

private func fix(_ i: Int) -> LocationFix {
  LocationFix(latitude: 45 + Double(i) / 100, longitude: 9, accuracy: 500, timestamp: Double(i))
}

final class FixQueueTests: XCTestCase {
  func testDrainReturnsOldestFirstAndEmptiesTheQueue() {
    let queue = FixQueue(store: MemoryStore())
    queue.append(fix(1))
    queue.append(fix(2))
    XCTAssertEqual(queue.drain().map(\.timestamp), [1, 2])
    XCTAssertEqual(queue.drain(), [])
  }

  func testQueueKeepsTheNewestWhenFull() {
    let queue = FixQueue(store: MemoryStore())
    for i in 1...(FixQueue.capacity + 5) { queue.append(fix(i)) }
    let drained = queue.drain()
    XCTAssertEqual(drained.count, FixQueue.capacity)
    XCTAssertEqual(drained.first?.timestamp, 6)
    XCTAssertEqual(drained.last?.timestamp, Double(FixQueue.capacity + 5))
  }

  func testCapacityCoversALongOfflineStretch() {
    XCTAssertEqual(FixQueue.capacity, 500)
    let queue = FixQueue(store: MemoryStore())
    for i in 1...500 { queue.append(fix(i)) }
    XCTAssertEqual(queue.drain().count, 500)
  }

  func testOverflowDropsTheOldestOneByOne() {
    let queue = FixQueue(store: MemoryStore())
    for i in 1...501 { queue.append(fix(i)) }
    let drained = queue.drain()
    XCTAssertEqual(drained.first?.timestamp, 2)
    XCTAssertEqual(drained.last?.timestamp, 501)
  }

  func testPeekLeavesTheQueueIntact() {
    let queue = FixQueue(store: MemoryStore())
    queue.append(fix(1))
    queue.append(fix(2))
    XCTAssertEqual(queue.peek().map(\.timestamp), [1, 2])
    XCTAssertEqual(queue.peek().map(\.timestamp), [1, 2])
  }

  func testDiscardThroughKeepsTheFixesThatArrivedMeanwhile() {
    let queue = FixQueue(store: MemoryStore())
    for i in 1...4 { queue.append(fix(i)) }
    queue.discard(through: 3)
    XCTAssertEqual(queue.drain().map(\.timestamp), [4])
  }

  func testSurvivesANewQueueOverTheSameStore() {
    let store = MemoryStore()
    FixQueue(store: store).append(fix(7))
    XCTAssertEqual(FixQueue(store: store).drain().map(\.timestamp), [7])
  }

  func testUnreadableQueueIsDroppedNotThrown() {
    let store = MemoryStore()
    store.set(Data("not json".utf8), forKey: "dominevo.significant-location.queue")
    let queue = FixQueue(store: store)
    XCTAssertEqual(queue.drain(), [])
    queue.append(fix(1))
    XCTAssertEqual(queue.drain().count, 1)
  }

  func testEnabledFlagPersists() {
    let store = MemoryStore()
    XCTAssertFalse(FixQueue(store: store).isEnabled)
    FixQueue(store: store).isEnabled = true
    XCTAssertTrue(FixQueue(store: store).isEnabled)
  }
}
