import XCTest

@testable import PushKitCore

final class ReviewGrantTests: XCTestCase {
  private let ref = "dlv_AbCdEfGhIjKlMnOpQrStUv"
  private lazy var path = "review/\(ref)"

  private func parse(_ extra: [String: Any]) throws -> PushPayload {
    // A plain (unsealed) push reads the same keys the sealed blob holds.
    try PushPayload.parse(userInfo: ["enc": "x"], language: "en") { _ in
      try JSONSerialization.data(withJSONObject: ["tit": "Driveway"].merging(extra) { $1 })
    }
  }

  // MARK: parsing and hand-over

  func testAWellFormedReferenceIsReadAndHandedOver() throws {
    let payload = try parse(["review": path])
    XCTAssertEqual(payload.reviewPath, path)
    XCTAssertFalse(payload.reviewIsMalformed)
    XCTAssertEqual(ReviewHandOver.userInfoValue(for: payload), path)
    XCTAssertEqual(ReviewHandOver.path(fromUserInfo: [PushKitUserInfo.reviewPath: path]), path)
  }

  /// A count with no box comes under a name of its own, so an app that cannot ask it does not open an empty review.
  func testAQuestionAboutTheCountAloneIsReadUnderItsOwnName() throws {
    let payload = try parse(["reviewCount": path])
    XCTAssertEqual(payload.reviewPath, path)
    XCTAssertEqual(ReviewHandOver.userInfoValue(for: payload), path)
    XCTAssertTrue(try parse(["reviewCount": "review/7"]).reviewIsMalformed)
    XCTAssertEqual(try parse(["more": "push/delivery/\(ref)"]).inheritingHubAccess(from: payload).reviewPath, path)
  }

  func testAMalformedReferenceIsIgnoredAndFlaggedForTheLog() throws {
    for bad in ["review/7", "controls/\(ref)", "review/\(ref)/frame", "review/\(ref)/x", "/review/\(ref)", "review/\(ref)?a=1", "review/../\(ref)"] {
      let payload = try parse(["review": bad])
      XCTAssertNil(payload.reviewPath, bad)
      XCTAssertTrue(payload.reviewIsMalformed, bad)
      XCTAssertNil(ReviewHandOver.userInfoValue(for: payload), bad)
    }
    XCTAssertNil(ReviewHandOver.path(fromUserInfo: [PushKitUserInfo.reviewPath: "controls/\(ref)"]))
    XCTAssertNil(ReviewHandOver.path(fromUserInfo: [PushKitUserInfo.reviewPath: 7]))
  }

  func testTheFullPayloadFetchedForATrimmedPushSuppliesTheReference() throws {
    let trimmed = try parse(["more": "push/delivery/\(ref)"])
    let full = try parse(["review": path])
    XCTAssertEqual(trimmed.inheritingHubAccess(from: full).reviewPath, path)
  }

  func testTheFrameBelongsToTheDeliveryOfTheReference() {
    XCTAssertTrue(ReviewGrant.isFrame("review/\(ref)/frame", of: path))
    XCTAssertFalse(ReviewGrant.isFrame("review/dlv_ZZZZZZZZZZZZZZZZZZZZZZ/frame", of: path))
    XCTAssertFalse(ReviewGrant.isFrame(path, of: path))
    XCTAssertNil(ReviewGrant.frameSegments(of: "review/\(ref)/other"))
  }

  func testOnlyTheTwoReviewShapesAreRequestable() {
    let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com")!, token: "T")
    XCTAssertEqual(HubRoute.unavailableReason(path: path, credentials: credentials), "bad-request")
    XCTAssertEqual(HubRoute.unavailableReason(path: "review/\(ref)/frame", credentials: credentials), "bad-request")
    XCTAssertEqual(HubRoute.unavailableReason(path: "review/\(ref)/other", credentials: credentials), "bad-path")
    XCTAssertEqual(HubRoute.unavailableReason(path: "review/7", credentials: credentials), "bad-path")
    XCTAssertEqual(HubRoute.unavailableReason(path: "review/\(ref)/frame/x", credentials: credentials), "bad-path")
  }

  func testAReviewReferenceAloneJustifiesTheExtensionCategory() throws {
    XCTAssertTrue(ExtensionCategory.neededByPayload(try parse(["review": path]), hasButtons: false))
    XCTAssertFalse(ExtensionCategory.neededByPayload(try parse([:]), hasButtons: false))
  }

  // MARK: the verdict marker

  func testVerdictIsReadOnAnActionAndDefaultsToFalse() {
    let typed = ActionModel(raw: ["t": "RULE", "c": "correct", "title": "Correct", "verdict": true], notificationId: nil)
    XCTAssertEqual(typed?.verdict, true)
    let plain = ActionModel(raw: ["t": "RULE", "c": "other", "title": "Mute"], notificationId: nil)
    XCTAssertEqual(plain?.verdict, false)
    let nav = ActionModel(raw: ["type": "NAVIGATE", "value": "app://x", "title": "Open", "verdict": true], notificationId: nil)
    XCTAssertEqual(nav?.verdict, true)
    XCTAssertEqual(ActionModel(raw: ["type": "NAVIGATE", "value": "app://x", "title": "Open", "verdict": "yes"], notificationId: nil)?.verdict, false)
  }

  func testTheMarkerSurvivesTheHandOverToTheContentExtension() throws {
    let verdict = ActionModel(type: .rule, value: nil, title: "Correct", ruleCode: "c", verdict: true)
    let other = ActionModel(type: .rule, value: nil, title: "Mute", ruleCode: "m")
    let built = ActionCategoryBuilder.build(categoryId: "c", actions: [verdict, other], hasToken: false)
    let stored = ActionCategoryBuilder.userInfoValue(for: built.buttons)
    XCTAssertNil(stored[1]["verdict"], "a button that is not a verdict carries no field")
    let records = ButtonRecord.decode(userInfo: [PushKitUserInfo.buttons: stored])
    XCTAssertEqual(records.map(\.action.verdict), [true, false])
  }

  func testVerdictButtonsAreHiddenOnlyOnRequest() {
    let records = [
      ButtonRecord(identifier: "pk.0", action: ActionModel(type: .rule, value: nil, title: "Correct", ruleCode: "c", verdict: true)),
      ButtonRecord(identifier: "pk.1", action: ActionModel(type: .rule, value: nil, title: "Mute", ruleCode: "m")),
    ]
    XCTAssertEqual(ActionCategoryBuilder.notificationActions(for: records).map(\.identifier), ["pk.0", "pk.1"])
    XCTAssertEqual(
      ActionCategoryBuilder.notificationActions(for: records, hidingVerdicts: false).map(\.identifier), ["pk.0", "pk.1"])
    XCTAssertEqual(ActionCategoryBuilder.notificationActions(for: records, hidingVerdicts: true).map(\.identifier), ["pk.1"])
  }

  // MARK: no review reference = today

  func testAPushWithoutAReviewReferenceBehavesAsBefore() throws {
    let payload = try parse(["att": ["IMAGE:artifact:art_a", "VIDEO:artifact:art_b"]])
    XCTAssertNil(payload.reviewPath)
    XCTAssertFalse(payload.reviewIsMalformed)
    XCTAssertNil(ReviewHandOver.userInfoValue(for: payload))
    let model = MediaTileModel.build(items: MediaHandOver.items(for: payload), hasLive: true)
    XCTAssertFalse(model.tiles.contains { $0.kind == .review })
    XCTAssertEqual(model.defaultID, "m0", "the still, never the review tile")
    XCTAssertEqual(model.tiles.map(\.id), ["live", "m0", "m1"])
    let records = [ButtonRecord(identifier: "pk.0", action: ActionModel(type: .rule, value: nil, title: "Correct", ruleCode: "c", verdict: true))]
    XCTAssertEqual(ActionCategoryBuilder.notificationActions(for: records).count, 1, "the buttons stay unless the review hides them")
  }

  // MARK: the review tile

  func testTheReviewTileIsFirstAndPreselectedAndTheOthersKeepTheirOrder() {
    let items = [MediaItem(kind: .image, path: "artifact:a"), MediaItem(kind: .video, path: "artifact:b")]
    let base = MediaTileModel.build(items: items, hasLive: true)
    let with = base.addingReview()
    XCTAssertEqual(with.tiles.map(\.id), ["review", "live", "m0", "m1"])
    XCTAssertEqual(with.defaultID, "review")
    XCTAssertEqual(with.fetchedAtOpen.map(\.id), ["m0"], "the review tile fetches nothing through the media session")
    XCTAssertEqual(with.addingReview(), with)
  }

  func testTheStillStandsInForTheReviewOnlyUntilItsOwnFrameIsThere() {
    let items = [MediaItem(kind: .image, path: "artifact:a"), MediaItem(kind: .video, path: "artifact:b")]
    let model = MediaTileModel.build(items: items, hasLive: true).addingReview()
    XCTAssertEqual(model.tile(id: "review")?.posterID, "m0")
    XCTAssertEqual(model.borrowers(of: "m0", reviewReady: false).map(\.id), ["review", "live", "m1"])
    XCTAssertEqual(model.borrowers(of: "m0", reviewReady: true).map(\.id), ["live", "m1"], "a still landing later never covers the frame")
    XCTAssertEqual(model.borrowers(of: "m1", reviewReady: false), [])
  }

  func testAReviewThatCouldNotBeReadGivesThePaneBackToTheUsualFirstPicture() {
    let items = [MediaItem(kind: .video, path: "artifact:b"), MediaItem(kind: .image, path: "artifact:a")]
    let usual = MediaTileModel.build(items: items, hasLive: true)
    let model = usual.addingReview()
    for phase in [ReviewPhase.failed, .gone, .denied] {
      XCTAssertEqual(model.paneChange(on: phase, selected: "review"), .select("m1"))
      XCTAssertEqual(model.paneChange(on: phase, selected: "m0"), .stay, "a picture the viewer picked stays")
      XCTAssertEqual(MediaTileModel(tiles: []).addingReview().paneChange(on: phase, selected: "review"), .select("picture"))
    }
    XCTAssertEqual(usual.defaultID, "m1")
    let live = MediaTileModel.build(items: [], hasLive: true).addingReview()
    XCTAssertEqual(live.paneChange(on: .failed, selected: "review"), .select("live"), "as a push whose only media is live opens today")
  }

  func testAReviewThatArrivesNeverTakesThePaneFromAPictureTheViewerPicked() {
    let items = [MediaItem(kind: .image, path: "artifact:a"), MediaItem(kind: .video, path: "artifact:b")]
    let model = MediaTileModel.build(items: items, hasLive: true).addingReview()
    for other in ["m0", "m1", "live"] { XCTAssertEqual(model.paneChange(on: .ready, selected: other), .stay, other) }
    XCTAssertEqual(model.paneChange(on: .ready, selected: "review"), .redraw, "its own frame takes the place of the still")
  }

  func testARetryTakesThePaneAndLosesItAgainToATapMadeWhileItRuns() {
    let model = MediaTileModel(tiles: []).addingReview(attachment: .still)
    XCTAssertEqual(model.paneChange(on: .loading, selected: "attachment"), .select("review"), "only a tap reads again")
    XCTAssertEqual(model.paneChange(on: .ready, selected: "attachment"), .stay)
    XCTAssertEqual(model.paneChange(on: .absent, selected: "attachment"), .stay)
  }

  // MARK: a review with nothing beside it

  func testAReviewAloneHasTheNotificationsPictureBesideItSoTheGeneralPanelCanBeReached() {
    let model = MediaTileModel.build(items: [], hasLive: false).addingReview()
    XCTAssertEqual(model.tiles.map(\.id), ["review", MediaTileModel.pictureTileID])
    XCTAssertTrue(model.showsStrip)
    XCTAssertEqual(model.defaultID, "review")
    XCTAssertEqual(NotificationPanel.shown(selected: MediaTileModel.pictureTileID), .general)
    XCTAssertNil(model.tile(id: "review")?.posterID, "there is no picture to borrow yet")
    XCTAssertEqual(model.fetchedAtOpen, [])
    XCTAssertEqual(model.paneChange(on: .ready, selected: "picture"), .redraw, "the clean picture takes the placeholder's place")
    XCTAssertEqual(model.addingReview(), model)
  }

  func testNoStandInPictureWhereTheNotificationHasATileOrNoReview() {
    let still = MediaTileModel.build(items: [MediaItem(kind: .image, path: "artifact:a")], hasLive: false)
    XCTAssertEqual(still.addingReview().tiles.map(\.id), ["review", "m0"])
    XCTAssertEqual(MediaTileModel(tiles: []).addingReview(attachment: .still).tiles.map(\.id), ["review", "attachment"])
    XCTAssertEqual(MediaTileModel.build(items: [], hasLive: false).tiles, [])
  }

  func testTheReviewTileHasNoPosterWithoutAStill() {
    let live = MediaTileModel.build(items: [], hasLive: true).addingReview()
    XCTAssertEqual(live.tiles.map(\.id), ["review", "live"])
    XCTAssertNil(live.tile(id: "review")?.posterID)
    XCTAssertEqual(live.defaultID, "review", "review wins over live, which never starts on its own")
  }

  // MARK: what the review frame must not take away

  func testAPushWhoseOnlyMediaIsLiveKeepsLiveOneTapAwayInAStripThatIsNowShown() {
    let before = MediaTileModel.build(items: [], hasLive: true)
    XCTAssertFalse(before.showsStrip, "live alone is the pane itself")
    XCTAssertEqual(before.defaultID, "live")
    let after = before.addingReview()
    XCTAssertTrue(after.showsStrip)
    XCTAssertEqual(after.tile(id: "live")?.kind, .live)
  }

  func testAnAnswerOfTheLiveExchangeIsShownOnlyWhileLiveHasThePane() {
    XCTAssertTrue(MediaTileModel.liveAnswerIsShown(selected: "live"))
    XCTAssertFalse(MediaTileModel.liveAnswerIsShown(selected: "review"), "the frame took the pane while the pass was asked for")
    XCTAssertFalse(MediaTileModel.liveAnswerIsShown(selected: "m0"))
    XCTAssertFalse(MediaTileModel.liveAnswerIsShown(selected: nil))
  }

  func testTheNotificationsOwnAttachmentBecomesATileWhenTheFrameTakesThePane() {
    let alone = MediaTileModel.build(items: [], hasLive: false)
    XCTAssertEqual(alone.tiles, [], "a push with no media list: the pane shows the attachment, no tile")
    let after = alone.addingReview(attachment: .still)
    XCTAssertEqual(after.tiles.map(\.id), ["review", "attachment"])
    XCTAssertTrue(after.showsStrip, "or the original picture could not be reached again")
    XCTAssertEqual(after.tile(id: "attachment")?.kind, .still)
    XCTAssertNil(after.tile(id: "attachment")?.item, "it is on disk already: nothing is fetched for it")
    XCTAssertEqual(after.fetchedAtOpen, [])
    XCTAssertEqual(after.tile(id: "review")?.posterID, "attachment", "the picture already on the phone stands in while the set loads")
    XCTAssertEqual(after.addingReview(attachment: .still), after)

    let withLive = MediaTileModel.build(items: [], hasLive: true).addingReview(attachment: .clip)
    XCTAssertEqual(withLive.tiles.map(\.id), ["review", "live", "attachment"])
    XCTAssertEqual(withLive.tile(id: "attachment")?.kind, .clip)
    XCTAssertNil(withLive.tile(id: "review")?.posterID)
  }

  func testAPushWithAMediaListTakesNoAttachmentTile() {
    let listed = MediaTileModel.build(items: [MediaItem(kind: .image, path: "artifact:a")], hasLive: true)
    XCTAssertEqual(listed.addingReview(attachment: .still).tiles.map(\.id), ["review", "live", "m0"], "the attachment is the still's own file")
    XCTAssertEqual(MediaTileModel(tiles: []).addingReview(attachment: nil).tiles.map(\.id), ["review", "picture"])
    XCTAssertEqual(MediaTileModel(tiles: []).addingReview(attachment: .live).tiles.map(\.id), ["review", "picture"])
  }

  func testEveryFileKindOfAnAttachmentHasItsTile() {
    XCTAssertEqual(MediaTileModel.attachmentTileKind(.image), .still)
    XCTAssertEqual(MediaTileModel.attachmentTileKind(.gif), .gif)
    XCTAssertEqual(MediaTileModel.attachmentTileKind(.video), .clip)
    XCTAssertEqual(MediaTileModel.attachmentTileKind(.audio), .audio)
    XCTAssertNil(MediaTileModel.attachmentTileKind(.live))
  }
}
