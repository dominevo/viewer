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
    {"deviceId":101,"listedAt":1999900000,"version":"AbCd-_1234x","items":[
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

  private func preview(version: String? = "AbCd-_1234x") -> CameraControls.Preview {
    guard case .preview(let value) = ControlsPreview.outcome(for: response(200, okBody)) else { fatalError() }
    return CameraControls.Preview(deviceID: value.deviceID, entries: value.entries, listedAt: value.listedAt, version: version)
  }

  func testTheAnswerCarriesItsVersionAndAMissingOneIsUnversioned() {
    XCTAssertEqual(preview().version, "AbCd-_1234x")
    let bare = okBody.replacingOccurrences(of: #""version":"AbCd-_1234x","#, with: "")
    guard case .preview(let value) = ControlsPreview.outcome(for: response(200, bare)) else { return XCTFail() }
    XCTAssertNil(value.version)
  }

  func testTheCacheRoundTripsByVersionWithNoExpiry() {
    let cache = ControlsPreviewCache(directory: tempDirectory())
    XCTAssertNil(cache.read(version: "AbCd-_1234x"))
    cache.write(preview())
    let hit = cache.read(version: "AbCd-_1234x")
    XCTAssertEqual(hit?.deviceID, 101)
    XCTAssertEqual(hit?.entries.count, 2)
    XCTAssertEqual(hit?.version, "AbCd-_1234x")
    XCTAssertNil(cache.read(version: "OtherVersion1"))
  }

  func testNoStateIsEverWritten() throws {
    let directory = tempDirectory()
    let cache = ControlsPreviewCache(directory: directory)
    XCTAssertEqual(preview().entries.compactMap { entry -> String? in
      if case .device(let d) = entry { return d.state }
      return nil
    }, ["on"], "the fixture carries a state")
    cache.write(preview())
    let files = try FileManager.default.contentsOfDirectory(atPath: directory.path)
    let text = try String(contentsOf: directory.appendingPathComponent(files[0]), encoding: .utf8)
    XCTAssertFalse(text.contains("\"state\""))
    XCTAssertFalse(text.contains("\"on\""))
    XCTAssertFalse(text.contains("DEVICE-TOKEN"))
    guard case .device(let device)? = cache.read(version: "AbCd-_1234x")?.entries.first else { return XCTFail() }
    XCTAssertNil(device.state)
  }

  func testAListWithoutAVersionIsNotWritten() throws {
    let directory = tempDirectory()
    ControlsPreviewCache(directory: directory).write(preview(version: nil))
    XCTAssertTrue(((try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? []).isEmpty)
  }

  func testTheCacheKeepsAtMost64ListsAndDropsTheLeastRecentlyUsed() throws {
    let directory = tempDirectory()
    let cache = ControlsPreviewCache(directory: directory)
    let max = ControlsPreviewCache.maxLists
    for index in 0..<max {
      cache.write(preview(version: "v\(index)"))
      let when = Date(timeIntervalSince1970: 1_000_000 + Double(index))
      try FileManager.default.setAttributes(
        [.modificationDate: when],
        ofItemAtPath: directory.appendingPathComponent(ControlsPreviewCache.fileName(version: "v\(index)")).path)
    }
    XCTAssertNotNil(cache.read(version: "v0"), "a read marks the list as just used")
    cache.write(preview(version: "v\(max)"))
    XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: directory.path).count, max)
    XCTAssertNotNil(cache.read(version: "v0"))
    XCTAssertNil(cache.read(version: "v1"), "the least recently used one went")
    XCTAssertNotNil(cache.read(version: "v\(max)"))
  }

  func testAFailedListKeepsChipsOnceAnythingWasDrawn() {
    var record = ControlsDrawnRecord()
    XCTAssertTrue(record.clearsChipsOnFailedList, "nothing drawn: clear")
    record.drew()  // GET ok
    XCTAssertFalse(record.clearsChipsOnFailedList, "a re-list fails: chips kept")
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

  func testAVersionAlreadyCachedMakesNoRequest() {
    let cache = ControlsPreviewCache(directory: tempDirectory())
    cache.write(preview())
    let stub = Stub(response(200, okBody))
    var result: ControlsPreview.Result?
    ControlsPreview.fetch(path: path, version: "AbCd-_1234x", credentials: credentials, transport: stub, cache: cache) { result = $0 }
    XCTAssertEqual(result, .cached)
    XCTAssertTrue(stub.requests.isEmpty)
  }

  func testAMissFetchesOnceAndStoresUnderTheAnswersVersion() {
    let cache = ControlsPreviewCache(directory: tempDirectory())
    let stub = Stub(response(200, okBody))
    var result: ControlsPreview.Result?
    ControlsPreview.fetch(path: path, version: "PushVersion1", credentials: credentials, transport: stub, cache: cache) { result = $0 }
    XCTAssertEqual(result, .stored(entries: 2))
    XCTAssertEqual(stub.requests.map(\.httpMethod), ["GET"])
    XCTAssertNotNil(cache.read(version: "AbCd-_1234x"), "the GET's version wins")
    XCTAssertNil(cache.read(version: "PushVersion1"))
    let again = Stub(response(200, okBody))
    ControlsPreview.fetch(path: path, credentials: credentials, transport: again, cache: cache) { result = $0 }
    XCTAssertEqual(again.requests.count, 1, "no push version: a GET is made even though the list is cached")
  }

  func testAnUnversionedAnswerIsNotCachedAndARefusalStoresNothing() throws {
    let directory = tempDirectory()
    let cache = ControlsPreviewCache(directory: directory)
    let bare = okBody.replacingOccurrences(of: #""version":"AbCd-_1234x","#, with: "")
    var result: ControlsPreview.Result?
    ControlsPreview.fetch(path: path, credentials: credentials, transport: Stub(response(200, bare)), cache: cache) { result = $0 }
    XCTAssertEqual(result, .skipped(reason: "unversioned"))
    ControlsPreview.fetch(path: path, credentials: credentials, transport: Stub(response(405)), cache: cache) { result = $0 }
    XCTAssertEqual(result, .skipped(reason: "unsupported-hub"))
    XCTAssertTrue(((try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? []).isEmpty)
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
