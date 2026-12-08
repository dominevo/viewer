import XCTest

@testable import PushKitCore

final class PushKitLogStoreTests: XCTestCase {
  private var dir: URL!

  override func setUpWithError() throws {
    dir = FileManager.default.temporaryDirectory.appendingPathComponent("logs-\(UUID().uuidString)")
  }

  override func tearDown() { try? FileManager.default.removeItem(at: dir) }

  private func store(max: Int = 2000) -> PushKitLogStore {
    PushKitLogStore(directory: dir, maxEntries: max, flushInterval: 60)
  }

  private func at(_ ms: Int64) -> Date { Date(timeIntervalSince1970: Double(ms) / 1000) }

  func testMessageAndMetadataAreRedactedBeforeTheyReachTheFile() throws {
    let s = store()
    s.log(
      level: "error", tag: "nse", message: "fetch https://h.example/a?sig=SECRETSIG Bearer abc.def",
      metadata: ["url": "https://h.example/x?sig=SECRETSIG", "note": "token=TOPSECRET", "count": 2],
      source: "nse")
    s.flush()
    let raw = try String(contentsOf: dir.appendingPathComponent("nse.json"), encoding: .utf8)
    for secret in ["SECRETSIG", "abc.def", "TOPSECRET"] { XCTAssertFalse(raw.contains(secret), secret) }
    XCTAssertEqual(s.readLogs().first?.metadata?["count"], "2")
  }

  func testEachSourceHasItsOwnFileAndIsKeptApart() {
    let s = store()
    s.log(level: "info", tag: "t", message: "from nse", source: "nse", now: at(1))
    s.log(level: "info", tag: "t", message: "from app", source: "app", now: at(2))
    s.flush()
    XCTAssertTrue(FileManager.default.fileExists(atPath: dir.appendingPathComponent("nse.json").path))
    XCTAssertTrue(FileManager.default.fileExists(atPath: dir.appendingPathComponent("app.json").path))
    XCTAssertEqual(s.readLogs(source: "nse").map(\.message), ["from nse"])
    XCTAssertEqual(s.readLogs().map(\.message), ["from nse", "from app"])
  }

  func testEachFileKeepsOnlyTheNewestEntries() {
    let s = store(max: 5)
    for n in 1...12 { s.log(level: "info", tag: "t", message: "m\(n)", source: "nse", now: at(Int64(n))) }
    s.flush()
    XCTAssertEqual(s.readLogs().map(\.message), (8...12).map { "m\($0)" })
    // trimmed across flushes too
    s.log(level: "info", tag: "t", message: "m13", source: "nse", now: at(13))
    s.flush()
    XCTAssertEqual(s.readLogs().map(\.message), (9...13).map { "m\($0)" })
  }

  func testCorruptFileIsMovedAsideAndLoggingContinues() throws {
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    try Data("{not json".utf8).write(to: dir.appendingPathComponent("nse.json"))
    let s = store()
    s.log(level: "warn", tag: "t", message: "after", source: "nse", now: at(5))
    s.flush()
    XCTAssertEqual(s.readLogs().map(\.message), ["after"])
    let names = try FileManager.default.contentsOfDirectory(atPath: dir.path)
    XCTAssertTrue(names.contains { $0.hasPrefix("nse.corrupt-") })
  }

  func testTsFromIsExclusiveAndLimitKeepsTheOldestAfterTheCursor() {
    let s = store()
    for n in 1...6 { s.log(level: "info", tag: "t", message: "m\(n)", source: "nse", now: at(Int64(n) * 10)) }
    XCTAssertEqual(s.readLogs(tsFrom: 30).map(\.message), ["m4", "m5", "m6"])
    XCTAssertEqual(s.readLogs(tsFrom: 30, limit: 2).map(\.message), ["m4", "m5"])
    XCTAssertEqual(s.readLogs(tsFrom: 60), [])
  }

  func testAnotherProcessSeesFlushedLinesAndPushKitLogFeedsTheStore() {
    let writer = store()
    let log = PushKitLog(subsystem: "t", category: "nse", source: "nse", store: writer)
    log.error("boom https://h.example/p?sig=ZZZ")
    log.flush()
    let reader = store()
    let entries = reader.readLogs()
    XCTAssertEqual(entries.count, 1)
    XCTAssertEqual(entries[0].level, "error")
    XCTAssertEqual(entries[0].tag, "nse")
    XCTAssertFalse(entries[0].message.contains("ZZZ"))
  }
}
