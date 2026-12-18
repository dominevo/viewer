import XCTest

@testable import PushKitCore
@testable import WatchCore

final class WatchNetFailureTests: XCTestCase {
  private let url = "NSURLErrorDomain"

  func testOfflineWithoutAPath() {
    let failure = WatchNetFailure.make(domain: url, code: -1009, path: nil)
    XCTAssertEqual(failure.kind, .offline)
    XCTAssertEqual(failure.code, -1009)
  }

  func testOfflineWithAnUnsatisfiedPathThatNamesNoPolicy() {
    let failure = WatchNetFailure.make(domain: url, code: -1009, path: "unsatisfied (No network route), interface: none")
    XCTAssertEqual(failure.kind, .offline)
    XCTAssertEqual(failure.pathStatus, "unsatisfied")
  }

  func testPolicyDeniedWhenThePathSaysSo() {
    let failure = WatchNetFailure.make(
      domain: url, code: -1009, path: "unsatisfied (Path was denied by NECP policy), interface: en0")
    XCTAssertEqual(failure.kind, .policyDenied)
    XCTAssertEqual(failure.pathStatus, "unsatisfied")
  }

  func testPathParsing() {
    XCTAssertEqual(WatchNetFailure.parsePath("satisfied (Path is satisfied), interface: wifi").status, "satisfied")
    XCTAssertEqual(WatchNetFailure.parsePath("requiresConnection").status, "requiresConnection")
    XCTAssertNil(WatchNetFailure.parsePath("requiresConnection").reason)
    XCTAssertEqual(WatchNetFailure.parsePath("unsatisfied (Denied)").reason, "Denied")
  }

  func testTlsTimeoutAndResolve() {
    XCTAssertEqual(WatchNetFailure.make(domain: url, code: -1200, path: nil).kind, .tls)
    XCTAssertEqual(WatchNetFailure.make(domain: url, code: -1001, path: nil).kind, .timeout)
    XCTAssertEqual(WatchNetFailure.make(domain: url, code: -1003, path: nil).kind, .cannotResolve)
  }

  func testAnythingElseIsOtherAndKeepsTheCode() {
    XCTAssertEqual(WatchNetFailure.make(domain: url, code: -1004, path: nil).kind, .other)
    let foreign = WatchNetFailure.make(domain: "NWError", code: -1009, path: nil)
    XCTAssertEqual(foreign.kind, .other)
    XCTAssertEqual(foreign.code, -1009)
  }

  func testHttpStatus() {
    XCTAssertEqual(WatchNetFailure.http(status: 401).kind, .http(401))
    XCTAssertEqual(WatchNetFailure.http(status: 503).kind, .http(503))
    XCTAssertEqual(WatchNetFailure.http(status: 503).httpStatus, 503)
  }

  func testTextsAndHint() {
    let en = ["en"]
    XCTAssertEqual(WatchNetText.reason(.http(503), preferredLanguages: en), "The hub answered 503")
    XCTAssertEqual(WatchNetText.reason(.other, code: -1004, preferredLanguages: en), "Network error -1004")
    XCTAssertEqual(WatchNetText.reason(.policyDenied, preferredLanguages: ["it"]), "Rete bloccata per questa app")
    XCTAssertNotNil(WatchNetText.hint(.offline, preferredLanguages: en))
    XCTAssertNotNil(WatchNetText.hint(.policyDenied, preferredLanguages: en))
    XCTAssertNil(WatchNetText.hint(.tls, preferredLanguages: en))
    XCTAssertNil(WatchNetText.hint(.http(503), preferredLanguages: en))
  }

  func testHomeStateCarriesTheFailure() {
    let failure = WatchNetFailure.http(status: 503)
    XCTAssertEqual(
      WatchHomePage.state(load: .unreachable(failure), answered: false, rowCount: 0), .unreachable(failure))
    XCTAssertEqual(WatchHomePage.state(load: .unreachable(failure), answered: true, rowCount: 2), .rows)
  }
}
