import XCTest

@testable import SignificantLocationCore

final class UploadLedgerTests: XCTestCase {
  private var folder = URL(fileURLWithPath: "/")
  private let body = Data("{\"json\":{\"locations\":[]}}".utf8)

  override func setUpWithError() throws {
    folder = FileManager.default.temporaryDirectory.appendingPathComponent("ledger-\(UUID().uuidString)")
  }
  override func tearDown() { try? FileManager.default.removeItem(at: folder) }

  /// A new process: only the disk is left.
  private func ledger() -> UploadLedger { UploadLedger(directory: folder) }
  private func files() -> [String] { ((try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? []).sorted() }
  @discardableResult
  private func begun(_ id: String = "u1", hub: String = "hub-a") throws -> URL {
    try XCTUnwrap(try ledger().begin(uploadId: id, hubId: hub, body: body, seconds: 600))
  }

  func testBeginKeepsTheBodyAndTheEntry() throws {
    let file = try begun()
    XCTAssertEqual(try Data(contentsOf: file), body)
    let entry = try XCTUnwrap(try ledger().entry())
    XCTAssertEqual([entry.uploadId, entry.hubId, entry.state.rawValue], ["u1", "hub-a", "queued"])
    XCTAssertEqual(entry.seconds, 600)
  }

  func testOnlyOneAtATime() throws {
    try begun()
    XCTAssertNil(try ledger().begin(uploadId: "u2", hubId: "hub-a", body: body, seconds: 600))
    XCTAssertEqual(try ledger().entry()?.uploadId, "u1")
  }

  func testAnIdThatIsNoFileNameIsRefused() throws {
    XCTAssertNil(try ledger().begin(uploadId: "../u1", hubId: "hub-a", body: body, seconds: 600))
    XCTAssertNil(try ledger().begin(uploadId: "", hubId: "hub-a", body: body, seconds: 600))
    XCTAssertEqual(files(), [])
  }

  func testEveryFileIsReadableAfterTheFirstUnlockAndNotBefore() throws {
    var options: [Data.WritingOptions] = []
    let ledger = UploadLedger(directory: folder) { data, url, how in
      options.append(how)
      try data.write(to: url, options: how)
    }
    _ = try ledger.begin(uploadId: "u1", hubId: "hub-a", body: body, seconds: 600)
    try ledger.finish(uploadId: "u1", status: 200, answer: Data("{}".utf8), at: 5)
    XCTAssertEqual(options.count, 3)
    for how in options {
      XCTAssertTrue(how.contains(.completeFileProtectionUntilFirstUserAuthentication))
      XCTAssertTrue(how.contains(.atomic))
    }
  }

  func testTheFolderStaysOutOfTheBackup() throws {
    try begun()
    XCTAssertEqual(try folder.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup, true)
  }

  func testTheAnswerIsKeptAndTheBodyIsDeleted() throws {
    let file = try begun()
    XCTAssertTrue(try ledger().finish(uploadId: "u1", status: 200, answer: Data("yes".utf8), at: 5))
    let entry = try XCTUnwrap(try ledger().entry())
    XCTAssertEqual(entry.state, .finished)
    XCTAssertEqual([entry.status.map(String.init), entry.answer], ["200", "yes"])
    XCTAssertEqual(entry.finishedAt, 5)
    XCTAssertFalse(FileManager.default.fileExists(atPath: file.path))
  }

  func testAnUploadThatFailedHasNoStatus() throws {
    try begun()
    XCTAssertTrue(try ledger().finish(uploadId: "u1", status: nil, answer: nil, at: 5))
    XCTAssertNil(try ledger().entry()?.status)
    XCTAssertEqual(try ledger().entry()?.state, .finished)
  }

  func testAnAnswerOverTheLimitIsNotKept() throws {
    try begun()
    try ledger().finish(uploadId: "u1", status: 200, answer: Data(count: UploadLedger.maxAnswerBytes + 1), at: 5)
    XCTAssertEqual(try ledger().entry()?.status, 200)
    XCTAssertNil(try ledger().entry()?.answer)
  }

  func testAnAnswerWithTheWrongIdOrASecondOneChangesNothing() throws {
    try begun()
    XCTAssertFalse(try ledger().finish(uploadId: "u0", status: 200, answer: nil, at: 5))
    XCTAssertEqual(try ledger().entry()?.state, .queued)
    try ledger().finish(uploadId: "u1", status: 200, answer: nil, at: 5)
    XCTAssertFalse(try ledger().finish(uploadId: "u1", status: 500, answer: nil, at: 6))
    XCTAssertEqual(try ledger().entry()?.status, 200)
  }

  func testACancelledOneKeepsNoAnswer() throws {
    try begun()
    XCTAssertTrue(try ledger().markCancelled(hubId: "hub-a"))
    XCTAssertFalse(try ledger().finish(uploadId: "u1", status: 200, answer: Data("yes".utf8), at: 5))
    XCTAssertEqual(try ledger().entry()?.state, .cancelled)
    XCTAssertNil(try ledger().entry()?.answer)
  }

  func testCancellingAFinishedOneDropsItsAnswer() throws {
    try begun()
    try ledger().finish(uploadId: "u1", status: 200, answer: Data("yes".utf8), at: 5)
    XCTAssertTrue(try ledger().markCancelled(hubId: "hub-a"))
    XCTAssertNil(try ledger().entry()?.answer)
  }

  func testAnotherHubsUploadIsNotCancelled() throws {
    try begun()
    XCTAssertFalse(try ledger().markCancelled(hubId: "hub-b"))
    XCTAssertEqual(try ledger().entry()?.state, .queued)
  }

  func testRemoveLeavesNothing() throws {
    try begun()
    try ledger().remove()
    XCTAssertEqual(files(), [])
    XCTAssertNil(try ledger().entry())
  }

  // MARK: a launch

  func testALaunchKnowsWhetherAnythingWasLeft() throws {
    XCTAssertTrue(ledger().isEmpty)
    let file = try begun()
    XCTAssertFalse(ledger().isEmpty)
    try FileManager.default.removeItem(at: folder.appendingPathComponent(UploadLedger.entryFile))
    XCTAssertFalse(ledger().isEmpty, "a body alone counts")
    try FileManager.default.removeItem(at: file)
    XCTAssertTrue(ledger().isEmpty)
  }

  func testALaunchKeepsTheEntryWhoseTaskIsStillThere() throws {
    try begun()
    XCTAssertEqual(try ledger().reconcile(taskIds: ["u1", "stray"]), ["stray"])
    XCTAssertEqual(try ledger().entry()?.state, .queued)
    XCTAssertEqual(files().count, 2)
  }

  func testALaunchWithNoMatchingTaskDeletesTheBodyAndTheEntry() throws {
    try begun()
    XCTAssertEqual(try ledger().reconcile(taskIds: []), [])
    XCTAssertEqual(files(), [])
  }

  func testALaunchFinishesACancelWhateverTheTaskDoes() throws {
    try begun()
    _ = try ledger().markCancelled(hubId: "hub-a")
    XCTAssertEqual(try ledger().reconcile(taskIds: ["u1"]), ["u1"])
    XCTAssertEqual(files(), [])
  }

  func testALaunchKeepsAnAnswerNobodyHasReadYet() throws {
    try begun()
    try ledger().finish(uploadId: "u1", status: 200, answer: Data("yes".utf8), at: 5)
    XCTAssertEqual(try ledger().reconcile(taskIds: []), [])
    XCTAssertEqual(try ledger().entry()?.answer, "yes")
  }

  func testALaunchDeletesABodyWithoutAnEntry() throws {
    let file = try begun()
    try FileManager.default.removeItem(at: folder.appendingPathComponent(UploadLedger.entryFile))
    XCTAssertEqual(try ledger().reconcile(taskIds: ["u1"]), ["u1"])
    XCTAssertFalse(FileManager.default.fileExists(atPath: file.path))
  }

  func testAnEntryThatCannotBeReadIsNotTakenForNone() throws {
    try begun()
    let entry = folder.appendingPathComponent(UploadLedger.entryFile)
    try FileManager.default.setAttributes([.posixPermissions: 0], ofItemAtPath: entry.path)
    XCTAssertThrowsError(try ledger().entry())
    XCTAssertThrowsError(try ledger().reconcile(taskIds: []))
    XCTAssertThrowsError(try ledger().begin(uploadId: "u2", hubId: "hub-a", body: body, seconds: 600))
    XCTAssertEqual(files().count, 2)
  }

  func testADamagedEntryIsNoEntry() throws {
    try begun()
    try Data("x".utf8).write(to: folder.appendingPathComponent(UploadLedger.entryFile))
    XCTAssertNil(try ledger().entry())
    XCTAssertEqual(try ledger().reconcile(taskIds: ["u1"]), ["u1"])
    XCTAssertEqual(files(), [])
  }

  func testNothingSecretIsWritten() throws {
    try begun()
    for name in files() where name == UploadLedger.entryFile {
      let text = try String(contentsOf: folder.appendingPathComponent(name), encoding: .utf8)
      XCTAssertFalse(text.lowercased().contains("bearer") || text.contains("locations"))
    }
  }
}
