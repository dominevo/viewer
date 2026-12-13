import XCTest

@testable import PushKitCore

final class MediaHandOverTests: XCTestCase {
  private func parse(_ att: [String]) throws -> PushPayload {
    try PushPayload.parse(userInfo: ["att": att, "tit": "Door"]) { _ in Data() }
  }

  func testParserAcceptsStillGifAndVideoInOrderAndSplitsAtTheFirstColon() throws {
    let payload = try parse([
      "IMAGE:https://h.example.com/a.jpg?x=1:2", "GIF:https://h.example.com/a.gif",
      "VIDEO:https://h.example.com/a.mp4", "IMAGE:https://h.example.com/b.jpg",
    ])
    let items = MediaHandOver.items(for: payload)
    XCTAssertEqual(items.map(\.kind), [.image, .gif, .video, .image])
    XCTAssertEqual(items[0].url.absoluteString, "https://h.example.com/a.jpg?x=1:2")
  }

  func testLiveIconAndNonWebURLsAreNotMedia() throws {
    let payload = try parse([
      "LIVE:https://h.example.com/embed", "LIVE_GRANT:https://h.example.com/g",
      "ICON:https://h.example.com/i.png", "IMAGE:file:///etc/passwd", "IMAGE:javascript:1", "GIF:data:image/gif;base64,AA",
      "VIDEO:https://h.example.com/ok.mp4",
    ])
    XCTAssertEqual(MediaHandOver.items(for: payload).map(\.kind), [.video])
  }

  func testEightItemsAreKeptAndTheNinthIsDroppedAndLogged() throws {
    XCTAssertEqual(MediaHandOver.maxItems, 8)
    let payload = try parse((0..<9).map { "IMAGE:https://h.example.com/\($0).jpg?sig=SECRETSIG" })
    let parsed = MediaHandOver.parse(for: payload)
    XCTAssertEqual(parsed.items.count, 8)
    XCTAssertEqual(parsed.items.last?.url.path, "/7.jpg")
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
    XCTAssertFalse(raw.contains("SECRETSIG"))
    XCTAssertFalse(raw.contains("h.example.com"))
  }

  func testUnknownKindAndBadURLAreDroppedWithTheirReason() throws {
    let payload = try parse([
      "BOGUS:https://h.example.com/a", "IMAGE:file:///etc/passwd", "ICON:https://h.example.com/i.png",
      "LIVE:https://h.example.com/embed", "GIF:https://h.example.com/a.gif",
    ])
    let parsed = MediaHandOver.parse(for: payload)
    XCTAssertEqual(parsed.items.map(\.kind), [.gif])
    XCTAssertEqual(
      parsed.drops,
      [MediaHandOver.Drop(kind: "other", reason: .unknownKind), MediaHandOver.Drop(kind: "IMAGE", reason: .badURL)])
  }

  func testAudioIsAcceptedAndOrderIsPreserved() throws {
    let payload = try parse([
      "LIVE_GRANT:https://h.example.com/g", "IMAGE:https://h.example.com/a.jpg", "GIF:https://h.example.com/a.gif",
      "VIDEO:https://h.example.com/a.mp4", "AUDIO:https://h.example.com/a.m4a", "IMAGE:https://h.example.com/b.jpg",
    ])
    let items = MediaHandOver.items(for: payload)
    XCTAssertEqual(items.map(\.kind), [.image, .gif, .video, .audio, .image])
    XCTAssertEqual(items[3].byteCap, AttachmentPolicy.audioCap)
    let back = MediaHandOver.items(fromUserInfo: [PushKitUserInfo.media: try XCTUnwrap(MediaHandOver.userInfoValue(for: payload))])
    XCTAssertEqual(back, items)
  }

  func testAudioMapsToAnAudioTileAfterTheClipAndNeverIsTheDefault() {
    func item(_ kind: MediaItem.Kind, _ name: String) -> MediaItem {
      MediaItem(kind: kind, url: URL(string: "https://h.example.com/\(name)")!)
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
    let payload = try parse(["IMAGE:https://h.example.com/a.jpg", "GIF:https://h.example.com/a.gif", "VIDEO:https://h.example.com/a.mp4"])
    let value = try XCTUnwrap(MediaHandOver.userInfoValue(for: payload))
    XCTAssertEqual(value.first, ["kind": "IMAGE", "url": "https://h.example.com/a.jpg"])
    let back = MediaHandOver.items(fromUserInfo: [PushKitUserInfo.media: value])
    XCTAssertEqual(back, MediaHandOver.items(for: payload))
    // A tampered entry is dropped on the way in.
    let tampered: [[String: String]] = [["kind": "IMAGE", "url": "file:///x"], ["kind": "BOGUS", "url": "https://h.example.com/a"], ["kind": "GIF"]]
    XCTAssertTrue(MediaHandOver.items(fromUserInfo: [PushKitUserInfo.media: tampered]).isEmpty)
    XCTAssertTrue(MediaHandOver.items(fromUserInfo: [:]).isEmpty)
  }

  func testCapsFollowTheAttachmentPolicy() {
    let url = URL(string: "https://h.example.com/a")!
    XCTAssertEqual(MediaItem(kind: .image, url: url).byteCap, AttachmentPolicy.imageCap)
    XCTAssertEqual(MediaItem(kind: .gif, url: url).byteCap, AttachmentPolicy.imageCap)
    XCTAssertEqual(MediaItem(kind: .video, url: url).byteCap, AttachmentPolicy.videoCap)
  }
}

final class MediaTileModelTests: XCTestCase {
  private func item(_ kind: MediaItem.Kind, _ name: String) -> MediaItem {
    MediaItem(kind: kind, url: URL(string: "https://h.example.com/\(name)")!)
  }

  func testHubOrderOfClipAndGifDoesNotChangeTheStripOrder() {
    let model = MediaTileModel.build(
      items: [item(.video, "v"), item(.gif, "g"), item(.image, "s"), item(.image, "o")], hasLive: false)
    XCTAssertEqual(model.tiles.map(\.kind), [.still, .gif, .clip, .otherStill])
    XCTAssertEqual(model.tiles.map(\.id), ["m2", "m1", "m0", "m3"])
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
  func testKeyIsAStableHashOfTheFullURL() {
    let a = URL(string: "https://h.example.com/a.jpg?t=1")!
    XCTAssertEqual(MediaCache.key(for: a), MediaCache.key(for: URL(string: "https://h.example.com/a.jpg?t=1")!))
    XCTAssertNotEqual(MediaCache.key(for: a), MediaCache.key(for: URL(string: "https://h.example.com/a.jpg?t=2")!))
    XCTAssertEqual(MediaCache.key(for: a).count, 64)
    // SHA-256 of the string, so a path or a token never reaches the file system.
    XCTAssertEqual(
      MediaCache.key(for: URL(string: "https://a.example/x")!),
      "39021306bfa34811afd3241f2fb3c3aa85ffb75aa21c7bd4a6a0abef0e6b3bbd")
  }

  func testFileNameUsesTheAllowListedExtension() {
    let video = MediaItem(kind: .video, url: URL(string: "https://h.example.com/clip")!)
    XCTAssertTrue(MediaCache.fileName(for: video).hasSuffix(".mp4"))
    let gif = MediaItem(kind: .gif, url: URL(string: "https://h.example.com/x.exe?f=a.gif")!)
    XCTAssertTrue(MediaCache.fileName(for: gif).hasSuffix(".gif"))
    let still = MediaItem(kind: .image, url: URL(string: "https://h.example.com/s.png")!)
    XCTAssertEqual(MediaCache.fileName(for: still), MediaCache.key(for: still.url) + ".png")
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
