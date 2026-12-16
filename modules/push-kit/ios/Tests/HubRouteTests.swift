import XCTest

@testable import PushKitCore

final class HubRouteTests: XCTestCase {
  private let creds = ApiCredentials(endpoint: URL(string: "https://hub.example.com/base/")!, token: "DEVICE-TOKEN")

  func testSegmentsAcceptPlainHubPathsOnly() {
    XCTAssertEqual(HubRoute.segments(of: "media/d1/still/0"), ["media", "d1", "still", "0"])
    XCTAssertEqual(HubRoute.segments(of: "push/delivery/d-1_x.y~z"), ["push", "delivery", "d-1_x.y~z"])
    for bad in [
      "", "/media/d1", "media//d1", "media/d1/", "media/./d1", "media/../d1", "media/d1?sig=S", "media/d1#f",
      "https://h.example.com/a", "media/d 1", "media/d1/%2e%2e", "a/b/c/d/e/f/g", String(repeating: "a", count: 257),
    ] {
      XCTAssertNil(HubRoute.segments(of: bad), bad)
    }
  }

  func testRequestCarriesTheCredentialInTheHeaderNeverInTheURL() throws {
    let request = try XCTUnwrap(
      HubRoute.request(.pipelineAnalytics, path: "media/d1/still", method: "GET", credentials: creds, timeout: 7))
    XCTAssertEqual(request.url?.absoluteString, "https://hub.example.com/base/addon/pipeline-analytics/media/d1/still")
    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer DEVICE-TOKEN")
    XCTAssertEqual(request.httpMethod, "GET")
    XCTAssertEqual(request.timeoutInterval, 7)
    XCTAssertNil(request.url?.query)
    XCTAssertFalse(request.url?.absoluteString.contains("DEVICE-TOKEN") ?? true)
    let more = try XCTUnwrap(
      HubRoute.request(.personalDevices, path: "push/delivery/d1", method: "GET", credentials: creds, timeout: 4))
    XCTAssertEqual(more.url?.path, "/base/addon/provider-personal-devices/push/delivery/d1")
  }

  func testNoRequestOverClearTextOrForABadPath() {
    let clear = ApiCredentials(endpoint: URL(string: "http://hub.example.com")!, token: "T")
    XCTAssertNil(HubRoute.request(.pipelineAnalytics, path: "media/d1/still", method: "GET", credentials: clear, timeout: 5))
    XCTAssertNil(HubRoute.request(.pipelineAnalytics, path: "media/../x", method: "GET", credentials: creds, timeout: 5))
  }

  func testACodeIsPercentEncodedIntoItsSegment() throws {
    let request = try XCTUnwrap(
      HubRoute.request(.pipelineAnalytics, segments: ["action", "d1", "a b/c?"], method: "POST", credentials: creds, timeout: 5))
    XCTAssertEqual(request.url?.absoluteString, "https://hub.example.com/base/addon/pipeline-analytics/action/d1/a%20b%2Fc%3F")
    XCTAssertFalse(HubRoute.isUsableCode(""))
    XCTAssertFalse(HubRoute.isUsableCode("a\nb"))
  }

  func testRefusalMapping() {
    func body(_ reason: String) -> Data { Data(#"{"reason":"\#(reason)"}"#.utf8) }
    XCTAssertEqual(HubRefusal.of(status: 404), .gone)
    XCTAssertEqual(HubRefusal.of(status: 410, body: body("expired")), .gone)
    XCTAssertEqual(HubRefusal.of(status: 401, body: body("revoked")), .credential("revoked"))
    XCTAssertEqual(HubRefusal.of(status: 401, body: body("rotated")), .credential("rotated"))
    XCTAssertEqual(HubRefusal.of(status: 401, body: body("whatever the hub wrote")), .credential("unknown"))
    XCTAssertEqual(HubRefusal.of(status: 401), .credential("unknown"))
    XCTAssertEqual(HubRefusal.of(status: 409, body: body("already-used")), .failed(409, "already-used"))
    XCTAssertEqual(HubRefusal.of(status: 409, body: body("<script>")), .failed(409, nil))
    XCTAssertEqual(HubRefusal.of(status: 503), .failed(503, nil))
    XCTAssertEqual(HubRefusal.of(status: 404, body: body("unknown")).logReason, "gone")
    XCTAssertEqual(HubRefusal.credential("scope").logReason, "credential-scope")
    XCTAssertEqual(HubRefusal.failed(409, "refused").logReason, "http-409-refused")
    XCTAssertEqual(HubRefusal.failed(500, nil).logReason, "http-500")
  }

  func testTheGoneStateIsLocalizedInBothLanguages() {
    XCTAssertEqual(MediaText.text(.gone, preferredLanguages: ["en-US"]), "No longer available")
    XCTAssertEqual(MediaText.text(.gone, preferredLanguages: ["it-IT"]), "Non più disponibile")
  }
}
