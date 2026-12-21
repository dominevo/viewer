import XCTest

@testable import PushKitCore

final class ControlsPreviewTests: XCTestCase {
  private let ref = "dlv_AbCdEfGhIjKlMnOpQrStUv"
  private lazy var path = "controls/\(ref)"
  private let credentials = ApiCredentials(
    endpoint: URL(string: "https://hub.example.com")!, token: "DEVICE-TOKEN", expiresAt: nil)
  private let now = Date(timeIntervalSince1970: 2_000_000)

  private func response(_ status: Int?, _ json: String = "") -> LiveGrant.Response {
    LiveGrant.Response(status: status, body: Data(json.utf8))
  }

  private let okBody = #"""
    {"deviceId":101,"listedAt":1999900000,"items":[
      {"kind":"device","deviceId":7,"name":"Kitchen","family":"light","state":{"known":true,"value":"on"},
       "control":{"kind":"toggle","actionId":"a1","label":"Off"},"confirm":false},
      {"kind":"future-kind"},
      {"kind":"action","actionId":"act1","name":"Open","needsInput":false}]}
    """#

  private func tempDirectory() -> URL {
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("cp-\(UUID().uuidString)")
    addTeardownBlock { try? FileManager.default.removeItem(at: url) }
    return url
  }

  // MARK: request and decoder

  func testTheRequestIsAnHttpsGetOnTheControlsRouteWithTheDeviceCredential() throws {
    let request = try XCTUnwrap(ControlsPreview.request(path: path, credentials: credentials))
    XCTAssertEqual(request.httpMethod, "GET")
    XCTAssertTrue(request.url?.path.hasSuffix("/controls/\(ref)") == true)
    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer DEVICE-TOKEN")
    XCTAssertNil(request.httpBody)
    let insecure = ApiCredentials(endpoint: URL(string: "http://hub.example.com")!, token: "T", expiresAt: nil)
    XCTAssertNil(ControlsPreview.request(path: path, credentials: insecure))
    XCTAssertNil(ControlsPreview.request(path: "live/\(ref)", credentials: credentials))
  }

  func testA200DecodesTheCameraTheChipsAndWhenTheHubReadThem() throws {
    guard case .preview(let preview) = ControlsPreview.outcome(for: response(200, okBody)) else { return XCTFail() }
    XCTAssertEqual(preview.deviceID, 101)
    XCTAssertEqual(preview.entries.count, 2, "an unknown kind is dropped, not a failed body")
    XCTAssertEqual(preview.listedAt, Date(timeIntervalSince1970: 1_999_900))
  }

  func testEachRefusalIsNamedAndAnOldHubIsJustNoPrefetch() {
    XCTAssertEqual(ControlsPreview.outcome(for: response(404, #"{"reason":"unknown"}"#)), .gone)
    XCTAssertEqual(ControlsPreview.outcome(for: response(404, #"{"reason":"expired"}"#)), .gone)
    XCTAssertEqual(ControlsPreview.outcome(for: response(404)), .unsupported)
    XCTAssertEqual(ControlsPreview.outcome(for: response(405)), .unsupported)
    XCTAssertEqual(ControlsPreview.outcome(for: response(405, "<html>no</html>")), .unsupported)
    XCTAssertEqual(
      ControlsPreview.outcome(for: response(401, #"{"reason":"no-caller"}"#)), .refused(status: 401, reason: "no-caller"))
    XCTAssertEqual(
      ControlsPreview.outcome(for: response(403, #"{"reason":"no-access"}"#)), .refused(status: 403, reason: "no-access"))
    XCTAssertEqual(ControlsPreview.outcome(for: response(500)), .refused(status: 500, reason: nil))
    XCTAssertEqual(ControlsPreview.outcome(for: response(nil)), .network)
    XCTAssertEqual(ControlsPreview.outcome(for: response(200, "{}")), .badBody)
  }

  func testAReasonThatIsNotAShortWordNeverReachesTheOutcome() {
    XCTAssertEqual(
      ControlsPreview.outcome(for: response(500, #"{"reason":"token=DEVICE-TOKEN rest"}"#)), .refused(status: 500, reason: nil))
  }

  // MARK: cache

  private func preview(listedAt: Date) -> CameraControls.Preview {
    guard case .preview(let value) = ControlsPreview.outcome(for: response(200, okBody)) else { fatalError() }
    return CameraControls.Preview(deviceID: value.deviceID, entries: value.entries, listedAt: listedAt)
  }

  func testTheCacheRoundTripsAndExpires() {
    let cache = ControlsPreviewCache(directory: tempDirectory())
    XCTAssertEqual(cache.read(ref: ref, now: now).decision, .miss(reason: "no-list"))
    let stored = preview(listedAt: now.addingTimeInterval(-30))
    cache.write(stored, ref: ref)
    let hit = cache.read(ref: ref, now: now)
    XCTAssertEqual(hit.decision, .draw)
    XCTAssertEqual(hit.preview?.deviceID, 101)
    XCTAssertEqual(hit.preview?.entries, stored.entries)
    XCTAssertEqual(
      cache.read(ref: ref, now: now.addingTimeInterval(ControlsCacheDecision.maxListAge + 31)).decision,
      .miss(reason: "list-too-old"))
    XCTAssertEqual(cache.read(ref: "dlv_OtherOtherOtherOther1", now: now).decision, .miss(reason: "no-list"))
  }

  func testAnEmptyListIsNotDrawnFromCache() {
    XCTAssertEqual(ControlsCacheDecision.evaluate(listedAt: now, entries: 0, now: now), .miss(reason: "empty-list"))
  }

  func testTheStoredFileIsPrunedWithTheMediaCache() throws {
    let directory = tempDirectory()
    let cache = ControlsPreviewCache(directory: directory)
    cache.write(preview(listedAt: now), ref: ref)
    let name = ControlsPreviewCache.fileName(ref: ref)
    let entry = MediaCache.Entry(name: name, bytes: 100, modified: now)
    XCTAssertEqual(MediaCache.evictions(entries: [entry], now: now.addingTimeInterval(MediaCache.maxAge + 1)), [name])
    XCTAssertTrue(MediaCache.evictions(entries: [entry], now: now).isEmpty)
    XCTAssertTrue(FileManager.default.fileExists(atPath: directory.appendingPathComponent(name).path))
  }

  func testNothingOfThePassIsStored() throws {
    let directory = tempDirectory()
    let cache = ControlsPreviewCache(directory: directory)
    cache.write(preview(listedAt: now), ref: ref)
    let files = try FileManager.default.contentsOfDirectory(atPath: directory.path)
    let text = try String(contentsOf: directory.appendingPathComponent(files[0]), encoding: .utf8)
    XCTAssertFalse(text.contains("shareToken"))
    XCTAssertFalse(text.contains("DEVICE-TOKEN"))
  }

  // MARK: taps

  func testATapWaitsForTheFreshList() {
    XCTAssertFalse(ControlsTapGate.allows(freshListAnswered: false))
    XCTAssertTrue(ControlsTapGate.allows(freshListAnswered: true))
  }

  // MARK: budget

  func testTheBudgetRunsOnlyWithAReferenceCredentialsAndTime() {
    typealias B = ControlsPreview.Budget
    XCTAssertEqual(B.decide(controlsPath: path, hasCredentials: true, elapsed: 1), .run)
    XCTAssertEqual(B.decide(controlsPath: nil, hasCredentials: true, elapsed: 1), .skip(reason: "no-controls-reference"))
    XCTAssertEqual(B.decide(controlsPath: "live/\(ref)", hasCredentials: true, elapsed: 1), .skip(reason: "no-controls-reference"))
    XCTAssertEqual(B.decide(controlsPath: path, hasCredentials: false, elapsed: 1), .skip(reason: "no-credentials"))
    XCTAssertEqual(B.decide(controlsPath: path, hasCredentials: true, elapsed: 20), .skip(reason: "no-time-left"))
  }

  func testTheDeliveryNeverWaitsLongerThanTheGraceNorWhenShortOfTime() {
    typealias B = ControlsPreview.Budget
    XCTAssertEqual(B.joinWait(readElapsed: 0.5, extensionElapsed: 2), B.joinGrace)
    XCTAssertEqual(B.joinWait(readElapsed: 3.5, extensionElapsed: 2), 0.5, accuracy: 0.001)
    XCTAssertEqual(B.joinWait(readElapsed: 5, extensionElapsed: 2), 0)
    XCTAssertEqual(B.joinWait(readElapsed: 0, extensionElapsed: 22), 0)
  }

  // MARK: fetch

  private final class Stub: CameraControls.Transport {
    let answer: LiveGrant.Response?
    var requests: [URLRequest] = []
    init(_ answer: LiveGrant.Response?) { self.answer = answer }
    func send(_ request: URLRequest, completion: @escaping (LiveGrant.Response) -> Void) {
      requests.append(request)
      if let answer { completion(answer) }
    }
  }

  func testFetchStoresOnA200AndOnlyThenAndNeverMakesAPost() {
    let cache = ControlsPreviewCache(directory: tempDirectory())
    let stub = Stub(response(200, okBody))
    var result: ControlsPreview.Result?
    ControlsPreview.fetch(path: path, credentials: credentials, transport: stub, cache: cache) { result = $0 }
    XCTAssertEqual(result, .stored(entries: 2))
    XCTAssertEqual(stub.requests.map(\.httpMethod), ["GET"])
    XCTAssertNotNil(cache.read(ref: ref, now: Date(timeIntervalSince1970: 1_999_950)).preview)

    let none = ControlsPreviewCache(directory: tempDirectory())
    var refused: ControlsPreview.Result?
    ControlsPreview.fetch(path: path, credentials: credentials, transport: Stub(response(405)), cache: none) { refused = $0 }
    XCTAssertEqual(refused, .skipped(reason: "unsupported-hub"))
    XCTAssertEqual(none.read(ref: ref, now: now).decision, .miss(reason: "no-list"))
  }

  func testFetchGivesUpAtTheBound() {
    let done = expectation(description: "bound")
    var result: ControlsPreview.Result?
    ControlsPreview.fetch(
      path: path, credentials: credentials, transport: Stub(nil), cache: nil, bound: 0.05
    ) {
      result = $0
      done.fulfill()
    }
    wait(for: [done], timeout: 2)
    XCTAssertEqual(result, .skipped(reason: "timeout"))
  }
}
