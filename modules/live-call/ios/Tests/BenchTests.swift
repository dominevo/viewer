import Security
import XCTest

@testable import LiveCallCarriers
@testable import LiveCallCore
@testable import LiveCallTrial

/// One whole call over TLS with the hub's own code at the other end: `HUB_DIR=… node scripts/check-swift.mjs`.
final class BenchTests: XCTestCase {
  func testACallOverTheSocket() throws {
    let environment = ProcessInfo.processInfo.environment
    guard let address = environment["LIVE_CALL_BENCH"], let authority = environment["LIVE_CALL_BENCH_AUTHORITY"] else {
      throw XCTSkip("name a checkout of the server with HUB_DIR: scripts/check-swift.mjs then starts the bench")
    }
    let anchor = try XCTUnwrap(SecCertificateCreateWithData(nil, try Data(contentsOf: URL(fileURLWithPath: authority)) as CFData))
    let http = URLSession(configuration: .ephemeral, delegate: Trusting(anchor), delegateQueue: nil)
    let call = TrialCall(
      hub: try XCTUnwrap(URL(string: address)), http: http,
      makeSocket: { SocketCarrier(address: $0, ticket: $1, queue: $2, openMaxMs: 5000, anchor: anchor) }, makePeer: { nil })
    let done = expectation(description: "the call is over")
    var report = TrialReport()
    call.run {
      report = $0
      done.fulfill()
    }
    wait(for: [done], timeout: 15)
    XCTAssertEqual(report.end, "hungUp", "\(report)")
    XCTAssertEqual(report.sampleRate, 32_000)
    // 4 s of 32 ms frames.
    XCTAssertGreaterThan(report.frames, 100)
    XCTAssertGreaterThan(report.played, 95)
    XCTAssertGreaterThan(report.loudnessDb, -50)
    XCTAssertGreaterThan(report.voiceSent, 30)
    let answered = try XCTUnwrap(report.times["answer"])
    XCTAssertLessThan(try XCTUnwrap(report.times["ready"]), answered)
    XCTAssertGreaterThan(try XCTUnwrap(report.times["first sound"]), answered)
    print("times:", report.times.sorted { $0.value < $1.value }.map { "\($0.key) \($0.value)" }.joined(separator: ", "))
  }
}
