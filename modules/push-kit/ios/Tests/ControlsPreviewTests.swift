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
    XCTAssertNil(cache.read(deviceID: 101, version: "AbCd-_1234x"))
    cache.write(preview(), readAt: Date())
    let hit = cache.read(deviceID: 101, version: "AbCd-_1234x")
    XCTAssertEqual(hit?.deviceID, 101)
    XCTAssertEqual(hit?.entries.count, 2)
    XCTAssertEqual(hit?.version, "AbCd-_1234x")
    XCTAssertNil(cache.read(deviceID: 101, version: "OtherVersion1"))
  }

  func testNoStateIsEverWritten() throws {
    let directory = tempDirectory()
    let cache = ControlsPreviewCache(directory: directory)
    XCTAssertEqual(preview().entries.compactMap { entry -> String? in
      if case .device(let d) = entry { return d.state }
      return nil
    }, ["on"], "the fixture carries a state")
    cache.write(preview(), readAt: Date())
    let files = try FileManager.default.contentsOfDirectory(atPath: directory.path)
    let text = try String(contentsOf: directory.appendingPathComponent(files[0]), encoding: .utf8)
    XCTAssertFalse(text.contains("\"state\""))
    XCTAssertFalse(text.contains("\"on\""))
    XCTAssertFalse(text.contains("DEVICE-TOKEN"))
    guard case .device(let device)? = cache.read(deviceID: 101, version: "AbCd-_1234x")?.entries.first else { return XCTFail() }
    XCTAssertNil(device.state)
  }

  /// A list stored by the build before `guarded` existed sits under the very name a new one would: it is a miss, it is
  /// deleted, and the entries are never read as guarded lights.
  func testAFileInTheOldFormatIsAMissAndIsRemovedWhileANewOneIsUsed() throws {
    let directory = tempDirectory()
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let name = ControlsPreviewCache.fileName(deviceID: 101, version: "AbCd-_1234x")
    let old = directory.appendingPathComponent(name)
    let oldJSON = """
      {"deviceID":101,"listedAt":1999900,"entries":[{"device":{"_0":{"deviceID":7,"name":"Kitchen","family":"light","confirm":false}}}]}
      """
    try Data(oldJSON.utf8).write(to: old)
    let cache = ControlsPreviewCache(directory: directory)
    XCTAssertNil(cache.read(deviceID: 101, version: "AbCd-_1234x"), "an old file is not a list")
    XCTAssertNil(cache.entryCount(deviceID: 101, version: "AbCd-_1234x"))
    XCTAssertFalse(FileManager.default.fileExists(atPath: old.path), "and it is cleaned up")
    cache.write(preview(), readAt: Date())
    XCTAssertEqual(cache.read(deviceID: 101, version: "AbCd-_1234x")?.entries.count, 2, "a file in the new format is used")
  }

  func testAListWithoutAVersionIsNotWritten() throws {
    let directory = tempDirectory()
    ControlsPreviewCache(directory: directory).write(preview(version: nil), readAt: Date())
    XCTAssertTrue(((try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? []).isEmpty)
  }

  func testTheCacheKeepsAtMost64ListsAndDropsTheLeastRecentlyUsed() throws {
    let directory = tempDirectory()
    let cache = ControlsPreviewCache(directory: directory)
    let max = ControlsPreviewCache.maxLists
    for index in 0..<max {
      cache.write(preview(version: "v\(index)"), readAt: Date())
      let when = Date(timeIntervalSince1970: 1_000_000 + Double(index))
      try FileManager.default.setAttributes(
        [.modificationDate: when],
        ofItemAtPath: directory.appendingPathComponent(ControlsPreviewCache.fileName(deviceID: 101, version: "v\(index)")).path)
    }
    XCTAssertNotNil(cache.read(deviceID: 101, version: "v0"), "a read marks the list as just used")
    cache.write(preview(version: "v\(max)"), readAt: Date())
    XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: directory.path).count, max)
    XCTAssertNotNil(cache.read(deviceID: 101, version: "v0"))
    XCTAssertNil(cache.read(deviceID: 101, version: "v1"), "the least recently used one went")
    XCTAssertNotNil(cache.read(deviceID: 101, version: "v\(max)"))
  }

  func testAFailedListKeepsChipsOnceAnythingWasDrawn() {
    var record = ControlsDrawnRecord()
    XCTAssertTrue(record.clearsChipsOnFailedList, "nothing drawn: clear")
    record.drew()  // GET ok
    XCTAssertFalse(record.clearsChipsOnFailedList, "a re-list fails: chips kept")
  }

  func testTheSameVersionForTwoCamerasIsTwoEntriesAndAMismatchedStoredCameraIsAMiss() throws {
    let directory = tempDirectory()
    let cache = ControlsPreviewCache(directory: directory)
    let other = CameraControls.Preview(
      deviceID: 202, entries: preview().entries, listedAt: now, version: "AbCd-_1234x")
    cache.write(preview(), readAt: Date())
    cache.write(other, readAt: Date())
    XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: directory.path).count, 2)
    XCTAssertEqual(cache.read(deviceID: 101, version: "AbCd-_1234x")?.deviceID, 101)
    XCTAssertEqual(cache.read(deviceID: 202, version: "AbCd-_1234x")?.deviceID, 202)
    XCTAssertNil(cache.read(deviceID: 303, version: "AbCd-_1234x"))
    // A file under camera 303's name that holds camera 101's list is rejected on read.
    try FileManager.default.copyItem(
      at: directory.appendingPathComponent(ControlsPreviewCache.fileName(deviceID: 101, version: "AbCd-_1234x")),
      to: directory.appendingPathComponent(ControlsPreviewCache.fileName(deviceID: 303, version: "AbCd-_1234x")))
    XCTAssertNil(cache.read(deviceID: 303, version: "AbCd-_1234x"))
  }

  func testAPushWithNoCameraCountsAsUncached() {
    let cache = ControlsPreviewCache(directory: tempDirectory())
    cache.write(preview(), readAt: Date())
    let stub = Stub(response(200, okBody))
    var result: ControlsPreview.Result?
    ControlsPreview.fetch(path: path, version: "AbCd-_1234x", credentials: credentials, transport: stub, cache: cache) { result = $0 }
    XCTAssertEqual(stub.requests.count, 1)
    XCTAssertEqual(result, .stored(entries: 2))
  }

  func testOnlyAPlainActionIsTappableBeforeTheStateArrives() {
    let chips = ControlChips.chips(from: preview().entries)
    let device = chips.first { $0.family != "action" }!
    let action = chips.first { $0.family == "action" }!
    XCTAssertTrue(ControlsTapPolicy.isTappable(chip: action, stateKnown: false))
    XCTAssertFalse(ControlsTapPolicy.isTappable(chip: device, stateKnown: false))
    XCTAssertTrue(ControlsTapPolicy.isTappable(chip: device, stateKnown: true))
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
    cache.write(preview(), readAt: Date())
    let stub = Stub(response(200, okBody))
    var result: ControlsPreview.Result?
    ControlsPreview.fetch(path: path, version: "AbCd-_1234x", deviceID: 101, credentials: credentials, transport: stub, cache: cache) { result = $0 }
    XCTAssertEqual(result, .cached)
    XCTAssertTrue(stub.requests.isEmpty)
  }

  func testAMissFetchesOnceAndStoresUnderTheAnswersVersion() {
    let cache = ControlsPreviewCache(directory: tempDirectory())
    let stub = Stub(response(200, okBody))
    var result: ControlsPreview.Result?
    ControlsPreview.fetch(path: path, version: "PushVersion1", deviceID: 101, credentials: credentials, transport: stub, cache: cache) { result = $0 }
    XCTAssertEqual(result, .stored(entries: 2))
    XCTAssertEqual(stub.requests.map(\.httpMethod), ["GET"])
    XCTAssertNotNil(cache.read(deviceID: 101, version: "AbCd-_1234x"), "the GET's version wins")
    XCTAssertNil(cache.read(deviceID: 101, version: "PushVersion1"))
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
