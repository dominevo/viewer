import XCTest

@testable import PushKitCore

/// The loading state and the request of the content area (planning#1502).
final class NotificationContentLoadTests: XCTestCase {
  private let ref = "dlv_AbCdEfGhIjKlMnOpQrStUv"
  private lazy var path = "content/\(ref)"
  private let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com")!, token: "DEVICE-TOKEN", expiresAt: nil)

  private func content() throws -> NotificationContent {
    try NotificationContentWire.decode(Fixtures.data("content/calendar-timed.json")).get()
  }

  private func response(_ status: Int?, _ body: Data = Data()) -> LiveGrant.Response { LiveGrant.Response(status: status, body: body) }

  // MARK: state machine

  func testNoReferenceIsTheNormalNoContentCaseAndAsksNothing() {
    var load = NotificationContentLoad()
    XCTAssertNil(load.begin(reference: nil, hasCredentials: true))
    XCTAssertEqual(load.phase, .none)
  }

  func testAReferenceWithoutACredentialIsRefusedWithoutAnyRequest() {
    var load = NotificationContentLoad()
    XCTAssertNil(load.begin(reference: path, hasCredentials: false))
    XCTAssertEqual(load.phase, .refused(.noCredentials))
  }

  func testLoadingThenShownThenTheSameAnswerTwiceIsDroppedTheSecondTime() throws {
    var load = NotificationContentLoad()
    let ticket = try XCTUnwrap(load.begin(reference: path, hasCredentials: true))
    XCTAssertEqual(load.phase, .loading)
    XCTAssertTrue(load.finish(ticket, .success(try content())))
    XCTAssertEqual(load.phase, .shown(try content()))
    XCTAssertFalse(load.finish(ticket, .failure(.unavailable)), "a ticket is used once")
    XCTAssertEqual(load.phase, .shown(try content()))
  }

  func testARefusalIsKeptWithItsReason() throws {
    var load = NotificationContentLoad()
    let ticket = try XCTUnwrap(load.begin(reference: path, hasCredentials: true))
    XCTAssertTrue(load.finish(ticket, .failure(.newerRenderer)))
    XCTAssertEqual(load.phase, .refused(.newerRenderer))
  }

  func testAnAnswerAfterTheNotificationWasReplacedIsDropped() throws {
    var load = NotificationContentLoad()
    let old = try XCTUnwrap(load.begin(reference: path, hasCredentials: true))
    load.replaced()
    XCTAssertEqual(load.phase, .none)
    XCTAssertFalse(load.finish(old, .success(try content())))
    XCTAssertEqual(load.phase, .none, "a late answer draws nothing")
  }

  func testANewReadSupersedesTheOneStillInFlight() throws {
    var load = NotificationContentLoad()
    let first = try XCTUnwrap(load.begin(reference: path, hasCredentials: true))
    let second = try XCTUnwrap(load.begin(reference: path, hasCredentials: true))
    XCTAssertFalse(load.finish(first, .success(try content())))
    XCTAssertEqual(load.phase, .loading)
    XCTAssertTrue(load.finish(second, .success(try content())))
  }

  func testARefusedPhaseIsLeftByTheNextRead() throws {
    var load = NotificationContentLoad()
    _ = load.begin(reference: path, hasCredentials: false)
    XCTAssertNotNil(load.begin(reference: path, hasCredentials: true))
    XCTAssertEqual(load.phase, .loading)
  }

  // MARK: request

  func testTheRequestIsAnHttpsGetOnTheContentRouteOfThisDeliveryOnly() throws {
    let request = try XCTUnwrap(NotificationContentClient.request(path: path, credentials: credentials))
    XCTAssertEqual(request.httpMethod, "GET")
    XCTAssertTrue(request.url?.path.hasSuffix("/content/\(ref)") == true)
    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer DEVICE-TOKEN")
    XCTAssertNil(request.httpBody)
    let insecure = ApiCredentials(endpoint: URL(string: "http://hub.example.com")!, token: "T", expiresAt: nil)
    XCTAssertNil(NotificationContentClient.request(path: path, credentials: insecure))
    for other in ["controls/\(ref)", "live/\(ref)", "content/camera-3", "content/\(ref)/extra", "content", "../content/\(ref)"] {
      XCTAssertNil(NotificationContentClient.request(path: other, credentials: credentials), other)
    }
  }

  func testEachStatusIsNamedAndOnlyA200ThatDecodesIsContent() throws {
    let ok = try Fixtures.data("content/calendar-timed.json")
    XCTAssertEqual(try NotificationContentClient.outcome(for: response(200, ok)).get(), try content())
    let cases: [(Int?, ContentRefusal)] = [
      (404, .gone), (410, .gone), (405, .unsupportedHub), (403, .noAccess), (401, .unauthorized), (500, .unavailable),
      (503, .unavailable), (nil, .unavailable),
    ]
    for (status, expected) in cases {
      guard case .failure(let reason) = NotificationContentClient.outcome(for: response(status, Data("{}".utf8))) else {
        return XCTFail("\(String(describing: status))")
      }
      XCTAssertEqual(reason, expected, "\(String(describing: status))")
    }
    guard case .failure(let reason) = NotificationContentClient.outcome(for: response(200, Data("not json".utf8))) else { return XCTFail() }
    XCTAssertEqual(reason, .notJSON, "a 200 whose body is not content names why")
  }

  func testTheReadIsCutAtTheContentCapAndACutAnswerIsTooLarge() {
    final class Capped: CameraControls.Transport {
      var caps: [Int] = []
      func send(_ request: URLRequest, completion: @escaping (LiveGrant.Response) -> Void) { XCTFail("the read names its cap") }
      func send(_ request: URLRequest, maxBodyBytes: Int, completion: @escaping (LiveGrant.Response) -> Void) {
        caps.append(maxBodyBytes)
        completion(LiveGrant.Response(status: 200, body: Data(), overCap: true))
      }
    }
    let transport = Capped()
    var got: Result<NotificationContent, ContentRefusal>?
    NotificationContentClient.load(path: path, credentials: credentials, transport: transport) { got = $0 }
    XCTAssertEqual(transport.caps, [NotificationContentLimits.maxBytes])
    guard case .failure(let reason)? = got else { return XCTFail() }
    XCTAssertEqual(reason, .tooLarge)
    guard case .failure(let refused) = NotificationContentClient.outcome(for: LiveGrant.Response(status: 403, body: Data(), overCap: true))
    else { return XCTFail() }
    XCTAssertEqual(refused, .noAccess, "the status of a refusal still decides")
  }

  func testTheCallReadsThroughTheTransportAndReportsOnly401ToTheCredentialSlot() throws {
    struct Fake: CameraControls.Transport {
      let answer: LiveGrant.Response
      func send(_ request: URLRequest, completion: @escaping (LiveGrant.Response) -> Void) { completion(answer) }
    }
    var refused: [(CredentialRefusal, String)] = []
    var got: Result<NotificationContent, ContentRefusal>?
    NotificationContentClient.load(
      path: path, credentials: credentials, transport: Fake(answer: response(401, Data(#"{"reason":"revoked"}"#.utf8))),
      onCredentialRefused: { refused.append(($0, $1)) }
    ) { got = $0 }
    XCTAssertEqual(got.flatMap { try? $0.get() }, nil)
    XCTAssertEqual(refused.count, 1)
    XCTAssertEqual(refused.first?.1, "DEVICE-TOKEN")

    refused = []
    NotificationContentClient.load(
      path: path, credentials: credentials, transport: Fake(answer: response(403, Data(#"{"reason":"no-access"}"#.utf8))),
      onCredentialRefused: { refused.append(($0, $1)) }
    ) { got = $0 }
    XCTAssertTrue(refused.isEmpty, "a 403 is the delivery's own refusal, not the credential")
    guard case .failure(.noAccess)? = got else { return XCTFail() }

    NotificationContentClient.load(
      path: "controls/\(ref)", credentials: credentials, transport: Fake(answer: response(200)), onCredentialRefused: nil
    ) { got = $0 }
    guard case .failure(.unavailable)? = got else { return XCTFail("a bad path asks nothing") }
  }
}
