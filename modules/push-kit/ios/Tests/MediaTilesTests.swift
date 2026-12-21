import XCTest

@testable import PushKitCore

final class MediaHandOverTests: XCTestCase {
  private func parse(_ att: [String]) throws -> PushPayload {
    try PushPayload.parse(userInfo: ["att": att, "tit": "Door"]) { _ in Data() }
  }

  func testParserAcceptsStillGifAndVideoInOrderAndSplitsAtTheFirstColon() throws {
    let payload = try parse([
      "IMAGE:artifact:art_still", "GIF:artifact:art_gif", "VIDEO:artifact:art_clip", "IMAGE:artifact:art_still1",
    ])
    let items = MediaHandOver.items(for: payload)
    XCTAssertEqual(items.map(\.kind), [.image, .gif, .video, .image])
    XCTAssertEqual(items.map(\.path), ["artifact:art_still", "artifact:art_gif", "artifact:art_clip", "artifact:art_still1"])
    // A kind that repeats is numbered from zero in the path.
    XCTAssertEqual(try parse(["AUDIO:artifact:art_audio0"]).attachments.first?.value, "artifact:art_audio0")
  }

  func testLiveIconAndNonWebURLsAreNotMedia() throws {
    let payload = try parse([
      "LIVE:https://h.example.com/embed", "LIVE_GRANT:live/dlv_AbCdEfGhIjKlMnOpQrStUv",
      "ICON:https://h.example.com/i.png", "IMAGE:file:///etc/passwd", "IMAGE:javascript:1", "GIF:data:image/gif;base64,AA",
      "IMAGE:https://h.example.com/signed.jpg?sig=S", "IMAGE:artifact:", "IMAGE:artifact:a/b", "IMAGE:media/d1/still", "IMAGE:artifact:../x", "IMAGE:artifact:a?w=1",
      "VIDEO:artifact:art_clip",
    ])
    XCTAssertEqual(MediaHandOver.items(for: payload).map(\.kind), [.video])
  }

  func testEightItemsAreKeptAndTheNinthIsDroppedAndLogged() throws {
    XCTAssertEqual(MediaHandOver.maxItems, 8)
    let payload = try parse((0..<9).map { "IMAGE:artifact:art_SECRET\($0)" })
    let parsed = MediaHandOver.parse(for: payload)
    XCTAssertEqual(parsed.items.count, 8)
    XCTAssertEqual(parsed.items.last?.path, "artifact:art_SECRET7")
    XCTAssertEqual(parsed.drops, [MediaHandOver.Drop(kind: "IMAGE", reason: .overLimit)])

    let dir = FileManager.default.temporaryDirectory.appendingPathComponent("drops-\(UUID().uuidString)")
    defer { try? FileManager.default.removeItem(at: dir) }
    let store = PushKitLogStore(directory: dir, maxEntries: 50, flushInterval: 60)
    MediaHandOver.log(parsed.drops, to: PushKitLog(subsystem: "test", source: "nse", store: store))
    store.flush()
    let lines = store.readLogs(source: "nse")
    XCTAssertEqual(lines.count, 1)
    XCTAssertEqual(lines.first?.metadata?["reason"], "over-limit")
    XCTAssertEqual(lines.first?.metadata?["kind"], "IMAGE")
    let raw = String(describing: lines)
    XCTAssertFalse(raw.contains("SECRETDELIVERY"))
  }

  func testUnknownKindAndBadPathAreDroppedWithTheirReason() throws {
    let payload = try parse([
      "BOGUS:artifact:art_x", "IMAGE:file:///etc/passwd", "ICON:https://h.example.com/i.png",
      "LIVE:https://h.example.com/embed", "GIF:artifact:art_gif",
    ])
    let parsed = MediaHandOver.parse(for: payload)
    XCTAssertEqual(parsed.items.map(\.kind), [.gif])
    XCTAssertEqual(
      parsed.drops,
      [MediaHandOver.Drop(kind: "other", reason: .unknownKind), MediaHandOver.Drop(kind: "IMAGE", reason: .badPath)])
  }

  func testAudioIsAcceptedAndOrderIsPreserved() throws {
    let payload = try parse([
      "LIVE_GRANT:live/dlv_AbCdEfGhIjKlMnOpQrStUv", "IMAGE:artifact:art_still", "GIF:artifact:art_gif",
      "VIDEO:artifact:art_clip", "AUDIO:artifact:art_audio", "IMAGE:artifact:art_still1",
    ])
    let items = MediaHandOver.items(for: payload)
    XCTAssertEqual(items.map(\.kind), [.image, .gif, .video, .audio, .image])
    XCTAssertEqual(items[3].byteCap, AttachmentPolicy.audioCap)
    let back = MediaHandOver.items(fromUserInfo: [PushKitUserInfo.media: try XCTUnwrap(MediaHandOver.userInfoValue(for: payload))])
    XCTAssertEqual(back, items)
  }

  func testAudioMapsToAnAudioTileAfterTheClipAndNeverIsTheDefault() {
    func item(_ kind: MediaItem.Kind, _ name: String) -> MediaItem {
      MediaItem(kind: kind, path: "artifact:art_\(name)")
    }
    let model = MediaTileModel.build(
      items: [item(.image, "s"), item(.audio, "a"), item(.image, "o"), item(.video, "v")], hasLive: true)
    XCTAssertEqual(model.tiles.map(\.kind), [.live, .still, .clip, .audio, .otherStill])
    XCTAssertNil(model.tiles.first { $0.kind == .audio }?.posterID)
    XCTAssertEqual(model.defaultID, "m0")
    // Audio is the pane only when it is all the push has.
    XCTAssertEqual(MediaTileModel.build(items: [item(.audio, "a")], hasLive: false).tiles.first?.kind, .audio)
  }

  func testAFullStripIsWiderThanASmallPhoneSoItScrolls() {
    XCTAssertGreaterThan(MediaStripMetrics.contentWidth(tiles: 9), 320)  // live + 8 items
    XCTAssertEqual(MediaStripMetrics.contentWidth(tiles: 0), 0)
  }

  func testNoMediaMeansNoUserInfoValue() throws {
    XCTAssertNil(MediaHandOver.userInfoValue(for: try parse(["LIVE:https://h.example.com/embed"])))
    XCTAssertEqual(PushKitUserInfo.media, "pushKitMedia")
  }

  func testUserInfoRoundTripKeepsOrderAndRevalidates() throws {
    let payload = try parse(["IMAGE:artifact:art_still", "GIF:artifact:art_gif", "VIDEO:artifact:art_clip"])
    let value = try XCTUnwrap(MediaHandOver.userInfoValue(for: payload))
    XCTAssertEqual(value.first, ["kind": "IMAGE", "path": "artifact:art_still"])
    let back = MediaHandOver.items(fromUserInfo: [PushKitUserInfo.media: value])
    XCTAssertEqual(back, MediaHandOver.items(for: payload))
    // A tampered entry is dropped on the way in.
    let tampered: [[String: String]] = [["kind": "IMAGE", "path": "file:///x"], ["kind": "IMAGE", "url": "https://h.example.com/a.jpg"], ["kind": "BOGUS", "path": "artifact:art_x"], ["kind": "GIF"]]
    XCTAssertTrue(MediaHandOver.items(fromUserInfo: [PushKitUserInfo.media: tampered]).isEmpty)
    XCTAssertTrue(MediaHandOver.items(fromUserInfo: [:]).isEmpty)
  }

  func testMediaRequestIsAGetWithTheBearerHeaderNeverInTheURL() throws {
    let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com")!, token: "DEVICE-TOKEN")
    let item = MediaItem(kind: .image, path: "artifact:art_01HX-9")
    let request = try XCTUnwrap(item.request(credentials: credentials, timeout: 20))
    XCTAssertEqual(request.httpMethod, "GET")
    XCTAssertEqual(request.url?.absoluteString, "https://hub.example.com/addon/artifacts/a/art_01HX-9")
    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer DEVICE-TOKEN")
    XCTAssertFalse(request.url?.absoluteString.contains("DEVICE-TOKEN") ?? true)
    XCTAssertNil(item.request(credentials: ApiCredentials(endpoint: URL(string: "http://hub.example.com")!, token: "T"), timeout: 20))
  }

  func testCapsFollowTheAttachmentPolicy() {
    let path = "artifact:art_a"
    XCTAssertEqual(MediaItem(kind: .image, path: path).byteCap, AttachmentPolicy.imageCap)
    XCTAssertEqual(MediaItem(kind: .gif, path: path).byteCap, AttachmentPolicy.imageCap)
    XCTAssertEqual(MediaItem(kind: .video, path: path).byteCap, AttachmentPolicy.videoCap)
  }
}

final class MediaTileModelTests: XCTestCase {
  private func item(_ kind: MediaItem.Kind, _ name: String) -> MediaItem {
    MediaItem(kind: kind, path: "artifact:art_\(name)")
  }

  func testHubOrderOfClipAndGifDoesNotChangeTheStripOrder() {
    let model = MediaTileModel.build(
      items: [item(.video, "v"), item(.gif, "g"), item(.image, "s"), item(.image, "o")], hasLive: false)
    XCTAssertEqual(model.tiles.map(\.kind), [.still, .gif, .clip, .otherStill])
    XCTAssertEqual(model.tiles.map(\.id), ["m2", "m1", "m0", "m3"])
  }

  func testOnlyStillsAreFetchedWhenTheNotificationOpens() {
    let model = MediaTileModel.build(
      items: [item(.image, "s"), item(.gif, "g"), item(.video, "v"), item(.audio, "a"), item(.image, "o")], hasLive: true)
    XCTAssertEqual(model.fetchedAtOpen.map(\.kind), [.still, .otherStill])
    let gifOnly = MediaTileModel.build(items: [item(.gif, "g"), item(.video, "v")], hasLive: false)
    XCTAssertTrue(gifOnly.fetchedAtOpen.isEmpty)
    XCTAssertEqual(gifOnly.defaultID, "m0", "a GIF selected by default is fetched by the selection, not by the open")
  }

  func testStillGifClipExtraStillsOrderAndPosters() {
    let model = MediaTileModel.build(
      items: [item(.image, "s"), item(.gif, "g"), item(.video, "v"), item(.image, "o")], hasLive: true)
    XCTAssertEqual(model.tiles.map(\.kind), [.live, .still, .gif, .clip, .otherStill])
    XCTAssertEqual(model.tiles.map(\.id), ["live", "m0", "m1", "m2", "m3"])
    XCTAssertEqual(model.tile(id: "m1")?.posterID, "m0")
    XCTAssertEqual(model.tile(id: "m2")?.posterID, "m0")
    XCTAssertEqual(model.tile(id: "live")?.posterID, "m0")
    XCTAssertNil(model.tile(id: "m0")?.posterID)
    XCTAssertNil(model.tile(id: "m3")?.posterID)
  }

  func testTheStillIsTheDefaultNeverLive() {
    let withLive = MediaTileModel.build(items: [item(.image, "s"), item(.video, "v")], hasLive: true)
    XCTAssertEqual(withLive.defaultID, "m0")
    // A video listed first does not displace the still.
    let clipFirst = MediaTileModel.build(items: [item(.video, "v"), item(.image, "s")], hasLive: true)
    XCTAssertEqual(clipFirst.tile(id: clipFirst.defaultID ?? "")?.kind, .still)
  }

  func testWithoutAStillTheFirstNonLiveTileIsTheDefaultAndLiveOnlyIsLive() {
    XCTAssertEqual(MediaTileModel.build(items: [item(.gif, "g")], hasLive: true).defaultID, "m0")
    XCTAssertEqual(MediaTileModel.build(items: [], hasLive: true).defaultID, "live")
    XCTAssertNil(MediaTileModel.build(items: [], hasLive: false).defaultID)
  }

  func testStripIsHiddenForOneItemOnly() {
    XCTAssertFalse(MediaTileModel.build(items: [item(.image, "s")], hasLive: false).showsStrip)
    XCTAssertFalse(MediaTileModel.build(items: [], hasLive: true).showsStrip)
    XCTAssertTrue(MediaTileModel.build(items: [item(.image, "s")], hasLive: true).showsStrip)
    XCTAssertTrue(MediaTileModel.build(items: [item(.image, "s"), item(.gif, "g")], hasLive: false).showsStrip)
  }
}

final class MediaCacheTests: XCTestCase {
  func testKeyIsAStableHashOfTheFullPath() {
    XCTAssertEqual(MediaCache.key(for: "artifact:art_still"), MediaCache.key(for: "artifact:art_still"))
    XCTAssertNotEqual(MediaCache.key(for: "artifact:art_still/0"), MediaCache.key(for: "artifact:art_still1"))
    XCTAssertEqual(MediaCache.key(for: "artifact:art_still").count, 64)
    // SHA-256 of the string, so a delivery id never reaches the file system.
    XCTAssertEqual(
      MediaCache.key(for: "https://a.example/x"),
      "39021306bfa34811afd3241f2fb3c3aa85ffb75aa21c7bd4a6a0abef0e6b3bbd")
  }

  func testFileNameUsesTheAllowListedExtension() {
    XCTAssertTrue(MediaCache.fileName(for: MediaItem(kind: .video, path: "artifact:art_clip")).hasSuffix(".mp4"))
    XCTAssertTrue(MediaCache.fileName(for: MediaItem(kind: .gif, path: "artifact:art_gif")).hasSuffix(".gif"))
    let still = MediaItem(kind: .image, path: "artifact:art_still")
    XCTAssertEqual(MediaCache.fileName(for: still), MediaCache.key(for: still.path) + ".jpg")
    XCTAssertFalse(MediaCache.fileName(for: still).contains("/"))
  }

  func testExpiryIsAgeBased() {
    let now = Date()
    XCTAssertFalse(MediaCache.isExpired(modified: now.addingTimeInterval(-3600), now: now))
    XCTAssertTrue(MediaCache.isExpired(modified: now.addingTimeInterval(-MediaCache.maxAge - 1), now: now))
  }

  func testTotalSizeBoundEvictsOldestFirstAndNeverTheProtected() {
    let now = Date()
    func entry(_ name: String, mb: Int64, ageMinutes: Double) -> MediaCache.Entry {
      MediaCache.Entry(name: name, bytes: mb * 1024 * 1024, modified: now.addingTimeInterval(-ageMinutes * 60))
    }
    let entries = [entry("new", mb: 60, ageMinutes: 1), entry("mid", mb: 60, ageMinutes: 30), entry("old", mb: 60, ageMinutes: 90)]
    XCTAssertEqual(MediaCache.evictions(entries: entries, now: now), ["old"])
    XCTAssertEqual(MediaCache.evictions(entries: entries, now: now, protected: ["old"]), ["mid"])
    XCTAssertEqual(MediaCache.evictions(entries: [entries[0], entries[1]], now: now), [])
    let expired = entry("stale", mb: 1, ageMinutes: MediaCache.maxAge / 60 + 5)
    XCTAssertEqual(MediaCache.evictions(entries: [expired, entries[0]], now: now), ["stale"])
  }

  func testTextsCoverBothLanguages() {
    XCTAssertEqual(MediaText.text(.retry, preferredLanguages: ["it-IT"]), "Riprova")
    XCTAssertEqual(MediaText.text(.retry, preferredLanguages: ["en-US"]), "Retry")
    XCTAssertEqual(MediaText.text(.unavailable, preferredLanguages: []), "Unavailable")
    XCTAssertEqual(MediaText.text(.audio, preferredLanguages: ["it-IT"]), "Audio")
    XCTAssertEqual(MediaText.text(.audio, preferredLanguages: ["en-US"]), "Audio")
  }
}
