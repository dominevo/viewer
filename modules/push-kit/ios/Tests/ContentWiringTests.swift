import XCTest

@testable import PushKitCore

/// The `content` reference travelling through the push (planning#1502), in the shape of the review reference.
final class ContentWiringTests: XCTestCase {
  private let ref = "dlv_AbCdEfGhIjKlMnOpQrStUv"
  private lazy var path = "content/\(ref)"

  private func parse(_ extra: [String: Any]) throws -> PushPayload {
    try PushPayload.parse(userInfo: ["enc": "x"], language: "en") { _ in
      try JSONSerialization.data(withJSONObject: ["tit": "Meeting"].merging(extra) { $1 })
    }
  }

  func testAWellFormedReferenceIsReadAndHandedOver() throws {
    let payload = try parse(["content": path])
    XCTAssertEqual(payload.contentValue, path)
    XCTAssertEqual(payload.contentPath, path)
    XCTAssertFalse(payload.contentIsMalformed)
    XCTAssertEqual(ContentHandOver.userInfoValue(for: payload), path)
    XCTAssertEqual(ContentHandOver.path(fromUserInfo: [PushKitUserInfo.contentPath: path]), path)
  }

  func testAMalformedReferenceIsIgnoredAndFlaggedForTheLog() throws {
    for bad in ["content/7", "controls/\(ref)", "review/\(ref)", "content/\(ref)/frame", "/content/\(ref)", "content/\(ref)?a=1", "content/../\(ref)", "content"] {
      let payload = try parse(["content": bad])
      XCTAssertEqual(payload.contentValue, bad, "the raw value is kept for the log")
      XCTAssertNil(payload.contentPath, bad)
      XCTAssertTrue(payload.contentIsMalformed, bad)
      XCTAssertNil(ContentHandOver.userInfoValue(for: payload), bad)
    }
    XCTAssertNil(ContentHandOver.path(fromUserInfo: [PushKitUserInfo.contentPath: "review/\(ref)"]))
    XCTAssertNil(ContentHandOver.path(fromUserInfo: [PushKitUserInfo.contentPath: 7]))
    XCTAssertNil(ContentHandOver.path(fromUserInfo: [PushKitUserInfo.reviewPath: path]), "its own key only")
  }

  func testThePushWithoutAReferenceCarriesNone() throws {
    let payload = try parse([:])
    XCTAssertNil(payload.contentValue)
    XCTAssertNil(payload.contentPath)
    XCTAssertFalse(payload.contentIsMalformed)
    XCTAssertNil(ContentHandOver.userInfoValue(for: payload))
  }

  func testTheFullPayloadFetchedForATrimmedPushSuppliesTheReference() throws {
    let trimmed = try parse(["more": "push/delivery/\(ref)"])
    let full = try parse(["content": path])
    XCTAssertEqual(trimmed.inheritingHubAccess(from: full).contentPath, path)
    XCTAssertEqual(full.inheritingHubAccess(from: trimmed).contentPath, path, "what this payload carries wins, or stays")
  }

  // MARK: a text that only says the content again (planning#1607)

  func testTheMarkOfATextThatRepeatsTheContentTravelsWithTheReference() throws {
    let marked = try parse(["content": path, "rep": 1])
    XCTAssertTrue(marked.bodyRepeatsContent)
    XCTAssertTrue(ContentHandOver.bodyRepeats(in: marked))
    XCTAssertTrue(ContentHandOver.bodyRepeats(fromUserInfo: [PushKitUserInfo.contentPath: path, PushKitUserInfo.bodyRepeatsContent: true]))
  }

  func testATextIsNeverLeftOutWithoutTheMarkOrWithoutAContent() throws {
    XCTAssertFalse(ContentHandOver.bodyRepeats(in: try parse(["content": path])), "the sender's own words")
    for other in [0, 2, "1", [1]] as [Any] {
      XCTAssertFalse(ContentHandOver.bodyRepeats(in: try parse(["content": path, "rep": other])), "\(other)")
    }
    XCTAssertFalse(ContentHandOver.bodyRepeats(in: try parse(["rep": 1])), "nothing is drawn")
    XCTAssertFalse(ContentHandOver.bodyRepeats(in: try parse(["content": "content/7", "rep": 1])))
    XCTAssertFalse(ContentHandOver.bodyRepeats(fromUserInfo: [PushKitUserInfo.contentPath: path]))
    XCTAssertFalse(ContentHandOver.bodyRepeats(fromUserInfo: [PushKitUserInfo.bodyRepeatsContent: true]))
  }

  /// The mark speaks of the content it came with: one payload's mark is never read onto the content of the other.
  func testTheMarkComesFromThePayloadThatSuppliesTheContent() throws {
    let trimmed = try parse(["more": "push/delivery/\(ref)"])
    let marked = try parse(["content": path, "rep": 1])
    let plain = try parse(["content": path])
    XCTAssertTrue(trimmed.inheritingHubAccess(from: marked).bodyRepeatsContent)
    XCTAssertFalse(plain.inheritingHubAccess(from: marked).bodyRepeatsContent)
    XCTAssertTrue(marked.inheritingHubAccess(from: plain).bodyRepeatsContent)
  }

  func testTheTextIsLeftOutOnlyWhileTheAreaIsDrawn() {
    XCTAssertTrue(ContentHandOver.leavesBodyOut(repeats: true, areaHeight: 120))
    XCTAssertFalse(ContentHandOver.leavesBodyOut(repeats: true, areaHeight: 0), "cleared, refused, or another panel is up")
    XCTAssertFalse(ContentHandOver.leavesBodyOut(repeats: false, areaHeight: 120))
  }

  func testTheReviewAndContentReferencesAreIndependent() throws {
    let both = try parse(["content": path, "review": "review/\(ref)"])
    XCTAssertEqual(both.contentPath, path)
    XCTAssertEqual(both.reviewPath, "review/\(ref)")
    XCTAssertNil(try parse(["review": "review/\(ref)"]).contentPath)
    XCTAssertNil(try parse(["content": path]).reviewPath)
  }

  func testOnlyTheContentShapeIsRequestable() {
    let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com")!, token: "T")
    XCTAssertEqual(HubRoute.unavailableReason(path: path, credentials: credentials), "bad-request")
    for bad in ["content/\(ref)/frame", "content/\(ref)/x", "content/7", "content", "content/\(ref)/\(ref)"] {
      XCTAssertEqual(HubRoute.unavailableReason(path: bad, credentials: credentials), "bad-path", bad)
    }
    let insecure = ApiCredentials(endpoint: URL(string: "http://hub.example.com")!, token: "T")
    XCTAssertEqual(HubRoute.unavailableReason(path: path, credentials: insecure), "insecure-endpoint")
  }

  func testAContentReferenceAloneJustifiesTheExtensionCategory() throws {
    XCTAssertTrue(ExtensionCategory.neededByPayload(try parse(["content": path]), hasButtons: false))
    XCTAssertFalse(ExtensionCategory.neededByPayload(try parse(["content": "content/7"]), hasButtons: false))
    XCTAssertFalse(ExtensionCategory.neededByPayload(try parse([:]), hasButtons: false))
    XCTAssertTrue(ExtensionCategory.needed(hasButtons: false, hasImage: false, hasLive: false, hasGrant: false, hasContent: true))
    XCTAssertFalse(ExtensionCategory.needed(hasButtons: false, hasImage: false, hasLive: false, hasGrant: false))
  }

  // MARK: the two extensions, which no spec runs

  /// The code of an extension file: no line comments, every run of white space one space.
  private func code(_ file: String) throws -> String {
    let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    return try String(contentsOf: root.appendingPathComponent(file), encoding: .utf8)
      .split(separator: "\n").filter { !$0.trimmingCharacters(in: .whitespaces).hasPrefix("//") }
      .joined(separator: " ").split(whereSeparator: \.isWhitespace).joined(separator: " ")
  }

  func testTheServiceExtensionStartsTheReadAndWaitsForItInTheSharedGrace() throws {
    let code = try code("ServiceExtension/NotificationService.swift")
    let start = try XCTUnwrap(code.range(of: " startContentPrefetch(payload,"))
    let media = try XCTUnwrap(code.range(of: "await attachFirstMedia(payload,"))
    let join = try XCTUnwrap(code.range(of: "await grace.join(extensionElapsed:"))
    XCTAssertLessThan(start.lowerBound, media.lowerBound)
    XCTAssertLessThan(media.lowerBound, join.lowerBound)
    XCTAssertEqual(code.components(separatedBy: "DeliveryGrace()").count, 2, "one grace for both reads")
    XCTAssertEqual(code.components(separatedBy: "started: started, grace: grace)").count, 3)
    XCTAssertTrue(code.contains("transport: URLSessionControlsTransport(), cache: cache, grace: grace )"))
  }

  func testTheContentExtensionReadsTheKeptFileAndDoesNotPruneIt() throws {
    let code = try code("ContentExtension/NotificationViewController.swift")
    XCTAssertTrue(code.contains("ContentCoordinator( transport: URLSessionControlsTransport(), cache: NotificationContentCache(appGroup:"))
    XCTAssertTrue(code.contains("let keptContent = contentPath.flatMap { NotificationContentCache.fileName(slot: slot, path: $0) }"))
    let prune = try XCTUnwrap(code.range(of: "prefetcher.prune(protected: Set(items.map(MediaCache.fileName(for:)) + [keptContent]"))
    let read = try XCTUnwrap(code.range(of: "contentRead?.start("))
    XCTAssertLessThan(prune.lowerBound, read.lowerBound)
  }

  /// The text goes and comes back where the height is set, from the height the area really has and before the header is
  /// measured: one change of size, never two.
  func testTheTextIsLeftOutInTheSameMeasureAsTheArea() throws {
    let service = try code("ServiceExtension/NotificationService.swift")
    XCTAssertTrue(service.contains("content.userInfo[PushKitUserInfo.bodyRepeatsContent] = ContentHandOver.bodyRepeats(in: payload)"))
    let code = try code("ContentExtension/NotificationViewController.swift")
    XCTAssertTrue(code.contains("bodyRepeats = ContentHandOver.bodyRepeats(fromUserInfo: content.userInfo)"))
    let area = try XCTUnwrap(code.range(of: "let areaHeight = "))
    let text = try XCTUnwrap(code.range(of: "header.leaveBodyOut(ContentHandOver.leavesBodyOut(repeats: bodyRepeats, areaHeight: Double(areaHeight)))"))
    let measured = try XCTUnwrap(code.range(of: "fitted(header)"))
    XCTAssertLessThan(area.lowerBound, text.lowerBound)
    XCTAssertLessThan(text.lowerBound, measured.lowerBound)
    let header = try self.code("ContentExtension/Header.swift")
    // What the text is (the body, the content's summary, or nothing) is one rule of the core (`ContentCardTests`).
    XCTAssertTrue(header.contains("let text = ContentHandOver.openedText(body: body, summary: summary, leftOut: bodyIsOut)"))
    XCTAssertTrue(header.contains("bodyLabel.text = ([text] + notes)"), "a line of ours stays when the text goes")
  }

  /// The header and the question become one card where the height is set (planning#1818): decided before the question
  /// and the header are measured, the gap between them and the total follow the same decision, and the summary of a
  /// content is on the header only while that content is shown.
  func testTheHeaderJoinsTheQuestionInTheSameMeasure() throws {
    let code = try code("ContentExtension/NotificationViewController.swift")
    let decided = try XCTUnwrap(code.range(of: "let joined = ContentSizing.joinsHeader("))
    let told = try XCTUnwrap(code.range(of: "askSlot.setJoined(joined)"))
    let asked = try XCTUnwrap(code.range(of: "let askMeasured = "))
    let header = try XCTUnwrap(code.range(of: "header.setJoined(isOneCard)"))
    let measured = try XCTUnwrap(code.range(of: "fitted(header)"))
    XCTAssertLessThan(try XCTUnwrap(code.range(of: "let areaHeight = ")).lowerBound, decided.lowerBound)
    XCTAssertLessThan(decided.lowerBound, told.lowerBound)
    XCTAssertLessThan(told.lowerBound, asked.lowerBound)
    XCTAssertLessThan(asked.lowerBound, header.lowerBound)
    XCTAssertLessThan(header.lowerBound, measured.lowerBound)
    XCTAssertTrue(code.contains("stack.setCustomSpacing(headerGap, after: header)"))
    XCTAssertTrue(code.contains("ContentSizing.totalHeight(states: others + [mediaState], waited: waited, joins: isOneCard ? 1 : 0, flushEnd: endsInCard)"))
    let shown = try XCTUnwrap(code.range(of: "header.showSummary(area.summary)"))
    let cleared = try XCTUnwrap(code.range(of: "header.showSummary(nil)"))
    XCTAssertLessThan(shown.lowerBound, cleared.lowerBound)
    XCTAssertTrue(try self.code("ContentExtension/ContentSlot.swift").contains("inset: content.cardInset"))
  }

  /// Two notifications with nothing but a live view draw the same signature: the second forgets the first's, or its player
  /// would never start.
  func testANewNotificationForgetsWhatThePaneDrew() throws {
    let code = try self.code("ContentExtension/NotificationViewController.swift")
    let start = try XCTUnwrap(code.range(of: "private func showMedia(of"))
    let end = try XCTUnwrap(code.range(of: " func ", range: start.upperBound..<code.endIndex))
    XCTAssertTrue(code[start.upperBound..<end.lowerBound].contains("displayedSignature = nil"))
  }

  /// A still that lands late must not restart the player (planning#1249), and whoever opens a live view again must end the open
  /// first, or nothing would open.
  func testAShownLiveViewIsKeptAndEveryReopenEndsItFirst() throws {
    let code = try code("ContentExtension/NotificationViewController.swift")
    let display = try XCTUnwrap(code.range(of: "private func display(_ id: String) {"))
    let kept = try XCTUnwrap(code.range(of: "if tile.kind == .live, MediaTileModel.keepsLiveView(of: id, open: openTile, attached: openAttached) { return }"))
    let signature = try XCTUnwrap(code.range(of: "guard signature != displayedSignature else { return }"))
    XCTAssertLessThan(display.lowerBound, kept.lowerBound)
    XCTAssertLessThan(kept.lowerBound, signature.lowerBound)
    XCTAssertTrue(code.contains("if tile.kind == .live, let open = openTile, open != id { abandonOpen() }"), "from one camera to the other")
    let resets = code.components(separatedBy: "displayedSignature = nil").dropLast()
    XCTAssertEqual(resets.count, 4, "a new notification, the retry, the tap on a sleeping camera, the HLS reopen")
    for before in resets { XCTAssertTrue(before.hasSuffix("abandonOpen() ") || before.hasSuffix("self.abandonOpen() self."), String(before.suffix(60))) }
  }

  /// The rules are `KeptControls` and `MediaCache.keep`: neither file writes the folder in another way.
  func testTheContentExtensionKeepsListsAndPicturesOnlyThroughThePurgeCheck() throws {
    let controls = try code("ContentExtension/ControlsCoordinator.swift")
    XCTAssertTrue(controls.contains("self.kept.keep(preview, readWith: credentials, in: self.cache)"))
    XCTAssertFalse(controls.contains(".write("))
    let media = try code("ContentExtension/MediaPrefetcher.swift")
    XCTAssertTrue(media.contains("MediaCache.keep( downloaded.fileURL, as: MediaCache.fileName(for: item), in: directory, of: slot, readAt: credentials.loadedAt)"))
    XCTAssertTrue(try code("ContentExtension/NotificationViewController.swift").contains("MediaPrefetcher( appGroup: config?.appGroup, slot: slot, credentials: hubCredentials,"))
    XCTAssertFalse(media.contains(".moveItem") || media.contains(".copyItem"))
  }
}
