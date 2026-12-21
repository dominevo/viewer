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

  func testADeliveryIsNamedByItsOpaqueReferenceOnEveryRoute() throws {
    let ref = "dlv_AbCdEfGhIjKlMnOpQrStUv"
    for path in ["live/\(ref)", "controls/\(ref)", "push/delivery/\(ref)"] {
      let namespace: HubRoute.Namespace = path.hasPrefix("push") ? .personalDevices : .pipelineAnalytics
      let request = try XCTUnwrap(HubRoute.request(namespace, path: path, method: "GET", credentials: creds, timeout: 5), path)
      XCTAssertTrue(request.url?.absoluteString.hasSuffix("/" + path) ?? false, request.url?.absoluteString ?? "")
      XCTAssertNil(request.url?.query)
    }
    let action = try XCTUnwrap(
      HubRoute.request(.pipelineAnalytics, segments: ["action", ref, "c1"], method: "POST", credentials: creds, timeout: 5))
    XCTAssertTrue(action.url?.absoluteString.hasSuffix("/action/\(ref)/c1") ?? false)
  }

  func testOnlyTheOpaqueReferenceShapeIsADeliveryRef() {
    XCTAssertTrue(HubRoute.isDeliveryRef("dlv_AbCdEfGhIjKlMnOpQrStUv"))
    XCTAssertTrue(HubRoute.isDeliveryRef("dlv_" + String(repeating: "-_", count: 11)))
    // The old names: a camera id, the internal outbox id, a UUID, a wrong length or prefix, a character outside base64url.
    for bad in [
      "", "7", "rule-1:trk-1:tgt-1", "rule-1:292786@7:1797070200000:tgt-1", "11111111-2222-3333-4444-555555555555",
      "dlv_short", "dlv_AbCdEfGhIjKlMnOpQrStUvX", "DLV_AbCdEfGhIjKlMnOpQrStUv", "xxx_AbCdEfGhIjKlMnOpQrStUv",
      "dlv_AbCdEfGhIjKlMnOpQr.tUv", "dlv_AbCdEfGhIjKlMnOpQr:tUv",
    ] {
      XCTAssertFalse(HubRoute.isDeliveryRef(bad), bad)
    }
  }

  func testArtifactRequestIsOneGetOfTheArtifactWithTheBearerAndAnOptionalWidth() throws {
    let plain = try XCTUnwrap(HubRoute.artifactRequest(value: "artifact:art_01HX-9", mediaType: "IMAGE", credentials: creds, timeout: 7))
    XCTAssertEqual(plain.url?.absoluteString, "https://hub.example.com/base/addon/artifacts/a/art_01HX-9")
    XCTAssertEqual(plain.httpMethod, "GET")
    XCTAssertEqual(plain.timeoutInterval, 7)
    XCTAssertEqual(plain.value(forHTTPHeaderField: "Authorization"), "Bearer DEVICE-TOKEN")
    XCTAssertFalse(plain.url?.absoluteString.contains("DEVICE-TOKEN") ?? true)
    let sized = try XCTUnwrap(HubRoute.artifactRequest(value: "artifact:art_1", mediaType: "IMAGE", width: 480, credentials: creds, timeout: 7))
    XCTAssertEqual(sized.url?.absoluteString, "https://hub.example.com/base/addon/artifacts/a/art_1?w=480")
    XCTAssertEqual(sized.url?.query, "w=480")
    XCTAssertEqual(HubRoute.artifactQuery(width: nil, mediaType: "IMAGE"), [])
    XCTAssertEqual(HubRoute.artifactQuery(width: 0, mediaType: "IMAGE"), [])
  }

  func testWidthRoundsUpTheLadderAndAClipOrAudioAsksNone() throws {
    func asked(_ width: Int?, _ type: String) -> String? {
      HubRoute.artifactQuery(width: width, mediaType: type).first?.value
    }
    XCTAssertEqual(asked(200, "IMAGE"), "256")
    XCTAssertEqual(asked(2000, "IMAGE"), "1280")
    XCTAssertEqual(asked(1, "GIF"), "64")
    XCTAssertEqual(asked(480, "IMAGE"), "480")
    XCTAssertEqual(asked(481, "IMAGE"), "640")
    XCTAssertEqual(asked(1280, "IMAGE"), "1280")
    XCTAssertNil(asked(200, "VIDEO"))
    XCTAssertNil(asked(200, "AUDIO"))
    XCTAssertNil(asked(-5, "IMAGE"))
    let clip = try XCTUnwrap(
      HubRoute.artifactRequest(value: "artifact:art_1", mediaType: "VIDEO", width: 200, credentials: creds, timeout: 5))
    XCTAssertNil(clip.url?.query)
    let still = try XCTUnwrap(
      HubRoute.artifactRequest(value: "artifact:art_1", mediaType: "IMAGE", width: 200, credentials: creds, timeout: 5))
    XCTAssertEqual(still.url?.query, "w=256")
  }

  func testOnlyAnArtifactValueIsARequestableAttachment() {
    let clear = ApiCredentials(endpoint: URL(string: "http://hub.example.com")!, token: "T")
    XCTAssertEqual(HubRoute.artifactId(of: "artifact:art_1"), "art_1")
    for bad in [
      "", "artifact:", "media/d1/still", "artifact:a/b", "artifact:a:b", "artifact:a?w=1", "artifact:..%2f", "artifact:a b",
      "ARTIFACT:a", "https://h.example.com/a", String(repeating: "a", count: 129).prefix(0) + "artifact:" + String(repeating: "a", count: 129),
    ] {
      XCTAssertNil(HubRoute.artifactId(of: String(bad)), String(bad))
      XCTAssertNil(HubRoute.artifactRequest(value: String(bad), mediaType: "IMAGE", credentials: creds, timeout: 5), String(bad))
    }
    XCTAssertNil(HubRoute.artifactRequest(value: "artifact:art_1", mediaType: "IMAGE", credentials: clear, timeout: 5))
    XCTAssertEqual(HubRoute.artifactUnavailableReason(value: "artifact:art_1", credentials: clear), "insecure-endpoint")
    XCTAssertEqual(HubRoute.artifactUnavailableReason(value: "media/d1/still", credentials: creds), "bad-path")
  }

  private let ref = "dlv_AbCdEfGhIjKlMnOpQrStUv"

  func testTheReasonAnUnusableRequestGivesIsNamed() {
    let clear = ApiCredentials(endpoint: URL(string: "http://hub.example.com")!, token: "T")
    XCTAssertEqual(HubRoute.unavailableReason(path: "media/d1/still", credentials: clear), "insecure-endpoint")
    XCTAssertEqual(HubRoute.unavailableReason(path: "media/../x", credentials: creds), "bad-path")
    // A delivery route with a malformed `dlv_` reference is a bad path, not a refusal by the hub.
    for path in ["push/delivery/dlv_short", "live/dlv_short", "controls/rule-1:trk-1:tgt-1", "live/7/\(ref)"] {
      XCTAssertEqual(HubRoute.unavailableReason(path: path, credentials: creds), "bad-path", path)
    }
    XCTAssertEqual(HubRoute.unavailableReason(path: "live/\(ref)", credentials: creds), "bad-request")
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
      HubRoute.request(.personalDevices, path: "push/delivery/dlv_AbCdEfGhIjKlMnOpQrStUv", method: "GET", credentials: creds, timeout: 4))
    XCTAssertEqual(more.url?.path, "/base/addon/provider-personal-devices/push/delivery/dlv_AbCdEfGhIjKlMnOpQrStUv")
  }

  func testNoRequestOverClearTextOrForABadPath() {
    let clear = ApiCredentials(endpoint: URL(string: "http://hub.example.com")!, token: "T")
    XCTAssertNil(HubRoute.request(.pipelineAnalytics, path: "media/d1/still", method: "GET", credentials: clear, timeout: 5))
    XCTAssertNil(HubRoute.request(.pipelineAnalytics, path: "media/../x", method: "GET", credentials: creds, timeout: 5))
  }

  func testACodeIsPercentEncodedIntoItsSegment() throws {
    let request = try XCTUnwrap(
      HubRoute.request(.pipelineAnalytics, segments: ["action", "dlv_AbCdEfGhIjKlMnOpQrStUv", "a b/c?"], method: "POST", credentials: creds, timeout: 5))
    XCTAssertEqual(request.url?.absoluteString, "https://hub.example.com/base/addon/pipeline-analytics/action/dlv_AbCdEfGhIjKlMnOpQrStUv/a%20b%2Fc%3F")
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
