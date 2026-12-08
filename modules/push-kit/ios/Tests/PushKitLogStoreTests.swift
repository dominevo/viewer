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
    XCTAssertEqual(s.readLogs(source: "nse").first?.metadata?["count"], "2")
  }

  func testEachSourceHasItsOwnFileAndIsKeptApart() {
    let s = store()
    s.log(level: "info", tag: "t", message: "from nse", source: "nse", now: at(1))
    s.log(level: "info", tag: "t", message: "from app", source: "app", now: at(2))
    s.flush()
    XCTAssertTrue(FileManager.default.fileExists(atPath: dir.appendingPathComponent("nse.json").path))
    XCTAssertTrue(FileManager.default.fileExists(atPath: dir.appendingPathComponent("app.json").path))
    XCTAssertEqual(s.readLogs(source: "nse").map(\.message), ["from nse"])
    XCTAssertEqual(s.readLogs(source: "app").map(\.message), ["from app"])
  }

  func testEachFileKeepsOnlyTheNewestEntries() {
    let s = store(max: 5)
    for n in 1...12 { s.log(level: "info", tag: "t", message: "m\(n)", source: "nse", now: at(Int64(n))) }
    s.flush()
    XCTAssertEqual(s.readLogs(source: "nse").map(\.message), (8...12).map { "m\($0)" })
    // trimmed across flushes too
    s.log(level: "info", tag: "t", message: "m13", source: "nse", now: at(13))
    s.flush()
    XCTAssertEqual(s.readLogs(source: "nse").map(\.message), (9...13).map { "m\($0)" })
  }

  func testCorruptFileIsMovedAsideAndLoggingContinues() throws {
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    try Data("{not json".utf8).write(to: dir.appendingPathComponent("nse.json"))
    let s = store()
    s.log(level: "warn", tag: "t", message: "after", source: "nse", now: at(5))
    s.flush()
    XCTAssertEqual(s.readLogs(source: "nse").map(\.message), ["after"])
    let names = try FileManager.default.contentsOfDirectory(atPath: dir.path)
    XCTAssertTrue(names.contains { $0.hasPrefix("nse.corrupt-") })
  }

  func testSeqCursorIsExclusiveAndLimitKeepsTheFirstAfterTheCursor() {
    let s = store()
    for n in 1...6 { s.log(level: "info", tag: "t", message: "m\(n)", source: "nse", now: at(Int64(n) * 10)) }
    let all = s.readLogs(source: "nse")
    XCTAssertEqual(all.count, 6)
    XCTAssertEqual(s.readLogs(source: "nse", afterSeq: all[2].seq).map(\.message), ["m4", "m5", "m6"])
    XCTAssertEqual(s.readLogs(source: "nse", afterSeq: all[2].seq, limit: 2).map(\.message), ["m4", "m5"])
    XCTAssertEqual(s.readLogs(source: "nse", afterSeq: all[5].seq), [])
  }

  func testEqualTimestampsAcrossABatchBoundaryAreNeitherLostNorRepeated() {
    let s = store()
    for n in 1...5 { s.log(level: "info", tag: "t", message: "m\(n)", source: "nse", now: at(100)) }
    let first = s.readLogs(source: "nse", limit: 2)
    let second = s.readLogs(source: "nse", afterSeq: first.last!.seq, limit: 2)
    let third = s.readLogs(source: "nse", afterSeq: second.last!.seq, limit: 2)
    XCTAssertEqual((first + second + third).map(\.message), ["m1", "m2", "m3", "m4", "m5"])
  }

  func testALateLineWithAnOlderTimestampIsStillAfterTheReadersCursorOfItsOwnSource() {
    let s = store()
    s.log(level: "info", tag: "t", message: "app new", source: "app", now: at(1000))
    let appCursor = s.readLogs(source: "app").last!.seq
    // nse flushes later, with an older ts than what the app cursor already passed
    s.log(level: "info", tag: "t", message: "nse late", source: "nse", now: at(500))
    XCTAssertEqual(s.readLogs(source: "nse", afterSeq: 0).map(\.message), ["nse late"])
    XCTAssertEqual(s.readLogs(source: "app", afterSeq: appCursor), [])
  }

  func testSeqKeepsGrowingAcrossARestartAndAWipedFile() throws {
    let a = store()
    a.log(level: "info", tag: "t", message: "one", source: "nse", now: at(5))
    a.flush()
    let before = a.readLogs(source: "nse").last!.seq
    let b = store()  // a new process
    b.log(level: "info", tag: "t", message: "two", source: "nse", now: at(5))
    XCTAssertGreaterThan(b.readLogs(source: "nse").last!.seq, before)
    try FileManager.default.removeItem(at: dir.appendingPathComponent("nse.json"))
    let c = store()
    c.log(level: "info", tag: "t", message: "three", source: "nse", now: at(5))
    XCTAssertGreaterThan(c.readLogs(source: "nse").last!.seq, before + 1)
  }

  func testOnlyTwoCorruptFilesAreKeptPerSource() throws {
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    let s = store()
    for n in 1...5 {
      try Data("{bad".utf8).write(to: dir.appendingPathComponent("nse.json"))
      s.log(level: "info", tag: "t", message: "x\(n)", source: "nse", now: at(Int64(n)))
      s.flush()
      Thread.sleep(forTimeInterval: 0.003)
    }
    let names = try FileManager.default.contentsOfDirectory(atPath: dir.path)
    XCTAssertLessThanOrEqual(names.filter { $0.hasPrefix("nse.corrupt-") }.count, 2)
  }

  func testAnotherProcessSeesFlushedLinesAndPushKitLogFeedsTheStore() {
    let writer = store()
    let log = PushKitLog(subsystem: "t", category: "nse", source: "nse", store: writer)
    log.error("boom https://h.example/p?sig=ZZZ")
    log.flush()
    let reader = store()
    let entries = reader.readLogs(source: "nse")
    XCTAssertEqual(entries.count, 1)
    XCTAssertEqual(entries[0].level, "error")
    XCTAssertEqual(entries[0].tag, "nse")
    XCTAssertFalse(entries[0].message.contains("ZZZ"))
  }
}
