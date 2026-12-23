import XCTest

@testable import PushKitCore

/// The cap on a hub answer's body: the transfer is stopped, not buffered and measured afterwards.
final class CappedBodyTests: XCTestCase {
  func testADeclaredLengthOverTheCapStopsBeforeAnyByte() {
    var body = CappedBody(limit: 10)
    XCTAssertFalse(body.accepts(declaredLength: 11))
    XCTAssertTrue(body.isOver)
    XCTAssertFalse(body.accepts(Data("x".utf8)), "nothing is taken after the stop")
    XCTAssertEqual(body.data, Data())
  }

  func testAnUndeclaredOrFittingLengthGoesOn() {
    var unknown = CappedBody(limit: 10)
    XCTAssertTrue(unknown.accepts(declaredLength: -1))
    var exact = CappedBody(limit: 10)
    XCTAssertTrue(exact.accepts(declaredLength: 10))
    XCTAssertFalse(exact.isOver)
  }

  func testTheBytesReceivedStopTheTransferTheMomentTheyPassTheCap() {
    var body = CappedBody(limit: 10)
    XCTAssertTrue(body.accepts(declaredLength: -1))
    XCTAssertTrue(body.accepts(Data(repeating: 1, count: 6)))
    XCTAssertTrue(body.accepts(Data(repeating: 2, count: 4)), "exactly the cap fits")
    XCTAssertEqual(body.data.count, 10)
    XCTAssertFalse(body.accepts(Data(repeating: 3, count: 1)))
    XCTAssertTrue(body.isOver)
    XCTAssertEqual(body.data, Data(), "what was held is let go")
    XCTAssertFalse(body.accepts(Data()), "over stays over")
  }

  func testAServerThatUnderDeclaresIsStillStopped() {
    var body = CappedBody(limit: 4)
    XCTAssertTrue(body.accepts(declaredLength: 2))
    XCTAssertFalse(body.accepts(Data(repeating: 1, count: 5)))
  }

  // MARK: the transport itself, served by a URL protocol

  private final class Served: URLProtocol {
    static var headers: [String: String] = [:]
    static var chunks: [Data] = []
    override class func canInit(with request: URLRequest) -> Bool { request.url?.host == "capped.example.test" }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
      guard let url = request.url,
        let head = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: Served.headers)
      else { return }
      client?.urlProtocol(self, didReceive: head, cacheStoragePolicy: .notAllowed)
      for chunk in Served.chunks { client?.urlProtocol(self, didLoad: chunk) }
      client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
  }

  private func fetch(cap: Int, headers: [String: String] = [:], chunks: [Data]) -> LiveGrant.Response? {
    Served.headers = headers
    Served.chunks = chunks
    let done = expectation(description: "answered")
    var answer: LiveGrant.Response?
    URLSessionControlsTransport(protocolClasses: [Served.self]).send(
      URLRequest(url: URL(string: "https://capped.example.test/frame")!), maxBodyBytes: cap
    ) {
      answer = $0
      done.fulfill()
    }
    wait(for: [done], timeout: 5)
    return answer
  }

  func testTheTransportHandsOverABodyUnderTheCap() {
    let answer = fetch(cap: 10, chunks: [Data("hello".utf8), Data("you".utf8)])
    XCTAssertEqual(answer?.status, 200)
    XCTAssertEqual(answer?.body, Data("helloyou".utf8))
    XCTAssertEqual(answer?.overCap, false)
  }

  func testTheTransportCutsABodyThatGrowsPastTheCap() {
    let answer = fetch(cap: 10, chunks: [Data(repeating: 1, count: 8), Data(repeating: 2, count: 8), Data(repeating: 3, count: 8)])
    XCTAssertEqual(answer?.status, 200)
    XCTAssertEqual(answer?.overCap, true)
    XCTAssertEqual(answer?.body, Data())
  }

  func testTheTransportCutsABodyDeclaredOverTheCap() {
    let answer = fetch(cap: 10, headers: ["Content-Length": "4096"], chunks: [Data(repeating: 1, count: 4)])
    XCTAssertEqual(answer?.status, 200)
    XCTAssertEqual(answer?.overCap, true)
    XCTAssertEqual(answer?.body, Data())
  }
}
