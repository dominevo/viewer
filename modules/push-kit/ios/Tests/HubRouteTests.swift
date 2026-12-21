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

  func testTheHubsOutboxEntryIdIsOneSegmentOnEveryRoute() throws {
    // `<ruleId>:<dedupRef>:<targetId>`; a rowid dedupRef also carries `@` (`<recordId>@<deviceId>:<recordAt>`).
    for id in ["rule-1:trk-1:tgt-1", "rule-1:292786@7:1797070200000:tgt-1"] {
      for path in ["media/\(id)/still", "media/\(id)/image/2", "live/7/\(id)", "push/delivery/\(id)"] {
        XCTAssertEqual(HubRoute.segments(of: path)?.contains(id), true, path)
        let namespace: HubRoute.Namespace = path.hasPrefix("push") ? .personalDevices : .pipelineAnalytics
        let request = try XCTUnwrap(HubRoute.request(namespace, path: path, method: "GET", credentials: creds, timeout: 5), path)
        let encoded = id.replacingOccurrences(of: ":", with: "%3A").replacingOccurrences(of: "@", with: "%40")
        XCTAssertTrue(request.url?.absoluteString.contains("/" + encoded) ?? false, request.url?.absoluteString ?? "")
        XCTAssertNil(request.url?.query)
      }
      let action = try XCTUnwrap(
        HubRoute.request(.pipelineAnalytics, segments: ["action", id, "c1"], method: "POST", credentials: creds, timeout: 5))
      XCTAssertEqual(action.url?.lastPathComponent, "c1")
      XCTAssertEqual(action.url?.pathComponents.dropLast().last, id, "the hub decodes each segment")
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

  func testTheReasonAnUnusableRequestGivesIsNamed() {
    let clear = ApiCredentials(endpoint: URL(string: "http://hub.example.com")!, token: "T")
    XCTAssertEqual(HubRoute.unavailableReason(path: "media/d1/still", credentials: clear), "insecure-endpoint")
    XCTAssertEqual(HubRoute.unavailableReason(path: "media/../x", credentials: creds), "bad-path")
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
