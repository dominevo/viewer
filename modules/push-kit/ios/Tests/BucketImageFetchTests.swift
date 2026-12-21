import XCTest

@testable import PushKitCore

private final class FakeHub: HTTPSending, @unchecked Sendable {
  var response: Result<HTTPResponse, Error>
  private(set) var requests: [URLRequest] = []
  init(_ response: Result<HTTPResponse, Error>) { self.response = response }
  func send(_ request: URLRequest) async throws -> Int { try await exchange(request).status }
  func exchange(_ request: URLRequest) async throws -> HTTPResponse {
    requests.append(request)
    return try response.get()
  }
}

final class BucketImageFetchTests: XCTestCase {
  private let png = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00])
  private let imageId = "art_Zy-_0123456789abcdefgh"
  private let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example/")!, token: "tok")

  private func store() -> BucketImageStore {
    BucketImageStore(
      directory: FileManager.default.temporaryDirectory.appendingPathComponent("bucket-fetch-\(UUID().uuidString)"))
  }

  func testACachedImageIsNotFetched() async throws {
    let images = store()
    try images.write(png, id: imageId)
    let hub = FakeHub(.success(HTTPResponse(status: 200, body: png)))
    let outcome = await BucketImageFetch.ensure(id: imageId, store: images, credentials: credentials, http: hub)
    XCTAssertEqual(outcome, .cached)
    XCTAssertTrue(hub.requests.isEmpty)
  }

  func testAMissFetchesWritesThenTheStoreServesIt() async throws {
    let images = store()
    let hub = FakeHub(.success(HTTPResponse(status: 200, body: png)))
    let outcome = await BucketImageFetch.ensure(id: imageId, store: images, credentials: credentials, http: hub)
    XCTAssertEqual(outcome, .fetched)
    let request = try XCTUnwrap(hub.requests.first)
    XCTAssertEqual(
      request.url?.absoluteString, "https://hub.example/addon/artifacts/a/\(imageId)?w=256")
    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer tok")
    XCTAssertEqual(request.timeoutInterval, 4)
    XCTAssertEqual(try Data(contentsOf: try XCTUnwrap(images.url(for: imageId))), png)
  }

  func testRefusalsAndTimeoutsWriteNothing() async {
    let cases: [(Result<HTTPResponse, Error>, String)] = [
      (.success(HTTPResponse(status: 403, body: Data())), "http-403"),
      (.success(HTTPResponse(status: 429, body: Data())), "rate-limited"),
      (.success(HTTPResponse(status: 401, body: Data())), "credential-unknown"),
      (.failure(URLError(.timedOut)), "timeout"),
      (.success(HTTPResponse(status: 200, body: Data("<html>".utf8))), "not-an-image"),
      (.success(HTTPResponse(status: 200, body: png + Data(count: BucketImageStore.maxBytes))), "too-large"),
    ]
    for (response, reason) in cases {
      let images = store()
      let outcome = await BucketImageFetch.ensure(
        id: imageId, store: images, credentials: credentials, http: FakeHub(response))
      XCTAssertEqual(outcome, .failed(reason))
      XCTAssertNil(images.url(for: imageId), reason)
    }
  }

  func testAFailedFetchLeavesTheGlyph() async {
    let images = store()
    let hub = FakeHub(.failure(URLError(.notConnectedToInternet)))
    let outcome = await BucketImageFetch.ensure(id: imageId, store: images, credentials: credentials, http: hub)
    guard case .failed = outcome else { return XCTFail("a failed fetch is a failure") }
    let group = BucketIdentity(id: "b", name: "Home", glyph: .home, colorHex: "#24292F", imageId: imageId)
    XCTAssertEqual(BucketAvatarPlan.plan(for: group, store: images), .glyph(.home))
  }

  func testAnIdWithPathCharactersIsNeverFetched() async {
    let hub = FakeHub(.success(HTTPResponse(status: 200, body: png)))
    for bad in ["../x", "a/b", "..", "a.b", "a?w=1", ""] {
      XCTAssertNil(BucketImageFetch.request(id: bad, credentials: credentials), bad)
      let outcome = await BucketImageFetch.ensure(id: bad, store: store(), credentials: credentials, http: hub)
      XCTAssertEqual(outcome, .failed("bad-request"), bad)
    }
    XCTAssertTrue(hub.requests.isEmpty)
  }

  func testNoCredentialsMeansNoRequest() async {
    let hub = FakeHub(.success(HTTPResponse(status: 200, body: png)))
    let outcome = await BucketImageFetch.ensure(id: imageId, store: store(), credentials: nil, http: hub)
    XCTAssertEqual(outcome, .failed("no-credentials"))
    XCTAssertTrue(hub.requests.isEmpty)
  }

  func testWithNeitherImageNorGlyphTheAvatarIsTheInitial() throws {
    let images = store()
    let asset = BucketIdentity(id: "b", name: "  ci", glyph: nil, colorHex: "#24292F", imageId: imageId)
    XCTAssertEqual(BucketAvatarPlan.plan(for: asset, store: images), .initial("C"))
    try images.write(png, id: imageId)
    guard case .picture = BucketAvatarPlan.plan(for: asset, store: images) else { return XCTFail("cached image wins") }
    let glyph = BucketIdentity(id: "b", name: "Home", glyph: .home, colorHex: "#24292F")
    XCTAssertEqual(BucketAvatarPlan.plan(for: glyph, store: nil), .glyph(.home))
    XCTAssertNil(BucketAvatarPlan.plan(for: BucketIdentity(id: "b", name: " ", glyph: nil, colorHex: "#24292F"), store: nil))
  }

  func testAnUndecodablePictureFallsBackToTheGlyphThenTheInitial() throws {
    let images = store()
    try images.write(png, id: imageId)
    let withGlyph = BucketIdentity(id: "b", name: "Home", glyph: .home, colorHex: "#24292F", imageId: imageId)
    XCTAssertEqual(BucketAvatarPlan.plan(for: withGlyph, store: images, skippingPicture: true), .glyph(.home))
    let bare = BucketIdentity(id: "b", name: "home", glyph: nil, colorHex: "#24292F", imageId: imageId)
    XCTAssertEqual(BucketAvatarPlan.plan(for: bare, store: images, skippingPicture: true), .initial("H"))
  }
}
