import XCTest

@testable import PushKitCore

final class ReviewClientTests: XCTestCase {
  private let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com")!, token: "DEVICE-TOKEN")
  private let path = ReviewFixtures.path

  private final class Stub: CameraControls.Transport {
    var requests: [URLRequest] = []
    var caps: [Int] = []
    let response: LiveGrant.Response
    init(_ status: Int?, _ body: String = "", overCap: Bool = false) {
      response = LiveGrant.Response(status: status, body: Data(body.utf8), overCap: overCap)
    }
    func send(_ request: URLRequest, completion: @escaping (LiveGrant.Response) -> Void) {
      requests.append(request)
      completion(response)
    }
    func send(_ request: URLRequest, maxBodyBytes: Int, completion: @escaping (LiveGrant.Response) -> Void) {
      caps.append(maxBodyBytes)
      send(request, completion: completion)
    }
  }

  func testEveryCallNamesTheCapTheTransferIsCutAt() {
    let stub = Stub(200, "x")
    ReviewClient.load(path: path, credentials: credentials, transport: stub) { _ in }
    ReviewClient.loadFrame(path: "\(path)/frame", credentials: credentials, transport: stub) { _ in }
    ReviewClient.submit(
      path: path, answers: [ReviewAnswerChoice(boxID: "b1", answerID: "correct")], credentials: credentials, transport: stub
    ) { _ in }
    XCTAssertEqual(stub.caps, [ReviewSetDecoder.maxBodyBytes, ReviewClient.maxFrameBytes, ReviewSetDecoder.maxBodyBytes])
  }

  func testAnAnswerCutAtTheCapIsTooLargeAndNeverRead() {
    var frame: Swift.Result<Data, ReviewClient.LoadFailure>?
    ReviewClient.loadFrame(path: "\(path)/frame", credentials: credentials, transport: Stub(200, overCap: true)) { frame = $0 }
    XCTAssertEqual(frame, .failure(.unavailable("too-large")))
    var set: Swift.Result<ReviewSet, ReviewClient.LoadFailure>?
    ReviewClient.load(path: path, credentials: credentials, transport: Stub(200, overCap: true)) { set = $0 }
    XCTAssertEqual(set, .failure(.unavailable("too-large")))
    var gone: Swift.Result<ReviewSet, ReviewClient.LoadFailure>?
    ReviewClient.load(path: path, credentials: credentials, transport: Stub(404, overCap: true)) { gone = $0 }
    XCTAssertEqual(gone, .failure(.gone), "the status of a refusal still decides")
  }

  func testAFrameIsDecodedOnlyWhenItsDeclaredSizeIsACamerasOwn() {
    XCTAssertTrue(ReviewClient.frameFits(pixelWidth: 1920, pixelHeight: 1080))
    XCTAssertTrue(ReviewClient.frameFits(pixelWidth: 7680, pixelHeight: 4320))
    XCTAssertFalse(ReviewClient.frameFits(pixelWidth: 8193, pixelHeight: 10))
    XCTAssertFalse(ReviewClient.frameFits(pixelWidth: 10, pixelHeight: 8193))
    XCTAssertFalse(ReviewClient.frameFits(pixelWidth: 8192, pixelHeight: 8192), "each side fits, the picture does not")
    XCTAssertFalse(ReviewClient.frameFits(pixelWidth: 0, pixelHeight: 1080))
    XCTAssertFalse(ReviewClient.frameFits(pixelWidth: 1920, pixelHeight: -1))
  }

  func testTheRequestsCarryTheDeviceCredentialOnTheReviewRoutes() throws {
    let get = try XCTUnwrap(ReviewClient.setRequest(path: path, credentials: credentials))
    XCTAssertEqual(get.httpMethod, "GET")
    XCTAssertTrue(get.url?.path.hasSuffix("/review/\(ReviewFixtures.ref)") == true)
    XCTAssertEqual(get.value(forHTTPHeaderField: "Authorization"), "Bearer DEVICE-TOKEN")
    let frame = try XCTUnwrap(ReviewClient.frameRequest(path: "\(path)/frame", credentials: credentials))
    XCTAssertTrue(frame.url?.path.hasSuffix("/review/\(ReviewFixtures.ref)/frame") == true)
    XCTAssertNil(ReviewClient.setRequest(path: "\(path)/frame", credentials: credentials))
    let insecure = ApiCredentials(endpoint: URL(string: "http://hub.example.com")!, token: "T")
    XCTAssertNil(ReviewClient.setRequest(path: path, credentials: insecure))
  }

  func testThePostCarriesTheChosenAnswersAndNothingElse() throws {
    let post = try XCTUnwrap(
      ReviewClient.submitRequest(
        path: path, answers: [ReviewAnswerChoice(boxID: "b1", answerID: "correct")], credentials: credentials))
    XCTAssertEqual(post.httpMethod, "POST")
    XCTAssertEqual(String(data: post.httpBody ?? Data(), encoding: .utf8), #"{"answers":[{"answerId":"correct","boxId":"b1"}]}"#)
    XCTAssertNil(ReviewClient.submitRequest(path: path, answers: [], credentials: credentials))
  }

  func testLoadDecodesTheSetAndNamesEachFailure() {
    func load(_ status: Int?, _ body: String = "") -> Swift.Result<ReviewSet, ReviewClient.LoadFailure> {
      var out: Swift.Result<ReviewSet, ReviewClient.LoadFailure>?
      ReviewClient.load(path: path, credentials: credentials, transport: Stub(status, body)) { out = $0 }
      return out ?? .failure(.unavailable("never-completed"))
    }
    if case .success(let set) = load(200, ReviewFixtures.body) { XCTAssertEqual(set.boxes.count, 2) } else { XCTFail() }
    XCTAssertEqual(load(404, #"{"reason":"expired"}"#), .failure(.gone))
    XCTAssertEqual(load(401, #"{"reason":"expired"}"#), .failure(.unauthorized))
    XCTAssertEqual(load(403, #"{"reason":"no-access"}"#), .failure(.refused("no-access")))
    XCTAssertEqual(load(500), .failure(.unavailable("http-500")))
    XCTAssertEqual(load(nil), .failure(.unavailable("network")))
    XCTAssertEqual(load(200, #"{"v":2}"#), .failure(.unavailable("bad-body")))
  }

  func testAnExpiredCredentialIsReportedOnceToTheSlot() {
    var reported: [(CredentialRefusal, String)] = []
    ReviewClient.load(
      path: path, credentials: credentials, transport: Stub(401, #"{"reason":"expired"}"#),
      onCredentialRefused: { reported.append(($0, $1)) }
    ) { _ in }
    XCTAssertEqual(reported.count, 1)
    XCTAssertEqual(reported.first?.0, .drop)
    XCTAssertEqual(reported.first?.1, "DEVICE-TOKEN")
  }

  func testTheFrameIsTakenAsSentAndAnEmptyOrHugeOneIsRefused() {
    func frame(_ body: String) -> Swift.Result<Data, ReviewClient.LoadFailure> {
      var out: Swift.Result<Data, ReviewClient.LoadFailure>?
      ReviewClient.loadFrame(path: "\(path)/frame", credentials: credentials, transport: Stub(200, body)) { out = $0 }
      return out ?? .failure(.unavailable("never-completed"))
    }
    XCTAssertEqual(try? frame("bytes").get(), Data("bytes".utf8))
    XCTAssertEqual(frame(""), .failure(.unavailable("bad-body")))
    XCTAssertEqual(frame(String(repeating: "x", count: ReviewClient.maxFrameBytes + 1)), .failure(.unavailable("bad-body")))
  }

  func testSubmitReadsPerBoxResultsAndMapsFailuresToWhatTheBarDoes() {
    func submit(_ status: Int?, _ body: String = "") -> ReviewSendOutcome {
      var out: ReviewSendOutcome?
      ReviewClient.submit(
        path: path, answers: [ReviewAnswerChoice(boxID: "b1", answerID: "correct")], credentials: credentials,
        transport: Stub(status, body)
      ) { out = $0 }
      return out ?? .notSent
    }
    let ok = #"""
      {"results":[{"boxId":"b1","status":"saved"},
        {"boxId":"b2","status":"refused","reason":"budget-full","text":"The training budget is full"},
        {"boxId":"b3","status":"already","answered":{"answerId":"wrong","at":1,"text":"Nothing there"}},
        {"boxId":"b4","status":"future"},{"status":"saved"}]}
      """#
    XCTAssertEqual(
      submit(200, ok),
      .results([
        ReviewResultEntry(boxID: "b1", result: .saved),
        ReviewResultEntry(boxID: "b2", result: .refused(text: "The training budget is full")),
        ReviewResultEntry(boxID: "b3", result: .already(ReviewAnswered(answerID: "wrong", text: "Nothing there"))),
      ]))
    XCTAssertEqual(submit(nil), .notSent)
    XCTAssertEqual(submit(500), .notSent)
    XCTAssertEqual(submit(200, "oops"), .notSent)
    XCTAssertEqual(submit(404, #"{"reason":"expired"}"#), .unavailable)
    XCTAssertEqual(submit(401, #"{"reason":"scope"}"#), .credentialRefused)
    XCTAssertEqual(submit(403, #"{"reason":"no-access"}"#), .unavailable)
    XCTAssertEqual(submit(409, #"{"reason":"camera-gone"}"#), .unavailable)
    XCTAssertEqual(submit(400, #"{"reason":"failed"}"#), .refused, "a POST the hub would not take is not an expired set")
    XCTAssertEqual(submit(413), .refused)
    XCTAssertEqual(submit(503, #"{"reason":"unavailable"}"#), .notSent)
  }
}
