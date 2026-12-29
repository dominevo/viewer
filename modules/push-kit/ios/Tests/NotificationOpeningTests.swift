import XCTest

@testable import PushKitCore

/// "Opens on" (planning#1715): what an opened notification shows first, and what it does when that is missing or fails.
final class NotificationOpeningTests: XCTestCase {
  private func parse(_ opensOn: Any?) throws -> PushPayload {
    var info: [String: Any] = ["tit": "Door", "att": ["IMAGE:artifact:a"]]
    if let opensOn { info["opensOn"] = opensOn }
    return try PushPayload.parse(userInfo: info) { _ in Data() }
  }

  private let still = MediaItem(kind: .image, path: "artifact:a")
  private let clip = MediaItem(kind: .video, path: "artifact:v")
  private let gif = MediaItem(kind: .gif, path: "artifact:g")

  private func model(_ items: [MediaItem], live: [String?] = [], review: Bool = false) -> MediaTileModel {
    let model = MediaTileModel.build(items: items, liveNames: live)
    return review ? model.addingReview() : model
  }

  // MARK: the push

  func testTheThreeValuesAreReadAndAnythingElseIsNoChoice() throws {
    XCTAssertEqual(try parse("live").opensOn, .live)
    XCTAssertEqual(try parse("clip").opensOn, .clip)
    XCTAssertEqual(try parse("debug").opensOn, .debug)
    let others: [Any?] = [nil, "", "LIVE", "first", "map", 1, ["live"]]
    for other in others { XCTAssertNil(try parse(other).opensOn, "\(String(describing: other))") }
  }

  func testTheChoiceIsHandedOverAndAnUnknownOneIsNot() throws {
    XCTAssertEqual(OpensOn.userInfoValue(for: try parse("clip")), "clip")
    XCTAssertNil(OpensOn.userInfoValue(for: try parse("map")))
    XCTAssertEqual(OpensOn(userInfo: [PushKitUserInfo.opensOn: "debug"]), .debug)
    XCTAssertNil(OpensOn(userInfo: [PushKitUserInfo.opensOn: "map"]))
    XCTAssertNil(OpensOn(userInfo: [:]))
  }

  func testATrimmedPushLendsItsChoiceToTheFullOne() throws {
    XCTAssertEqual(try parse(nil).inheritingHubAccess(from: parse("live")).opensOn, .live)
    XCTAssertEqual(try parse("clip").inheritingHubAccess(from: parse("live")).opensOn, .clip)
  }

  // MARK: the first tile

  func testNoChoiceOpensAsToday() {
    for model in [model([still, clip], live: [nil]), model([still], live: [nil], review: true), model([], live: [nil]), model([])] {
      let opening = NotificationOpening(nil, in: model)
      XCTAssertEqual(opening.first, model.defaultID)
      XCTAssertNil(opening.onTrial)
    }
  }

  func testLiveOpensThePrimary() {
    XCTAssertEqual(NotificationOpening(.live, in: model([still], live: [nil])).first, "live")
    XCTAssertEqual(NotificationOpening(.live, in: model([still], live: ["Porch", "Drive"], review: true)).first, "live")
  }

  func testClipOpensTheClipThenTheGif() {
    XCTAssertEqual(NotificationOpening(.clip, in: model([still, gif, clip], live: [nil])).first, "m2")
    XCTAssertEqual(NotificationOpening(.clip, in: model([still, gif], review: true)).first, "m1")
    // The notification's own attachment, a tile only beside the review.
    let own = MediaTileModel.build(items: [], hasLive: false).addingReview(attachment: .clip)
    XCTAssertEqual(NotificationOpening(.clip, in: own).first, MediaTileModel.attachmentTileID)
  }

  func testDebugOpensTheReview() {
    XCTAssertEqual(NotificationOpening(.debug, in: model([still], live: [nil], review: true)).first, MediaTileModel.reviewTileID)
  }

  func testAChoiceThatIsNotInThePushOpensAsToday() {
    let bare = model([still])
    for choice in [OpensOn.live, .clip, .debug] {
      let opening = NotificationOpening(choice, in: bare)
      XCTAssertEqual(opening.first, "m0", choice.rawValue)
      XCTAssertNil(opening.onTrial, choice.rawValue)
    }
    XCTAssertEqual(NotificationOpening(.clip, in: model([still], live: [nil], review: true)).first, MediaTileModel.reviewTileID)
    XCTAssertNil(NotificationOpening(.live, in: model([])).first)
  }

  // MARK: a choice that fails

  func testAChoiceThatFailsGoesBackToTodaysTileOnce() {
    let model = model([still, clip], live: ["Porch", "Drive"])
    var opening = NotificationOpening(.live, in: model)
    XCTAssertNil(opening.failed("live2", in: model, review: .absent), "not the tile that was opened")
    XCTAssertEqual(opening.failed("live", in: model, review: .absent), "m0")
    XCTAssertNil(opening.failed("live", in: model, review: .absent), "only once")
  }

  func testTheReviewIsTodaysTileWhileItCanBeShown() {
    let model = model([still, clip], review: true)
    for (phase, target) in [(ReviewPhase.loading, "review"), (.ready, "review"), (.failed, "m0"), (.gone, "m0"), (.denied, "m0")] {
      var opening = NotificationOpening(.clip, in: model)
      XCTAssertEqual(opening.failed("m1", in: model, review: phase), target, "\(phase)")
    }
  }

  func testATapWinsOverTheChoice() {
    let model = model([still], live: [nil])
    var opening = NotificationOpening(.live, in: model)
    opening.tapped()
    XCTAssertNil(opening.onTrial)
    XCTAssertNil(opening.failed("live", in: model, review: .absent))
  }

  func testWithNothingElseToShowTheFailureStaysWhereItIs() {
    let alone = model([], live: [nil])
    var opening = NotificationOpening(.live, in: alone)
    XCTAssertNil(opening.failed("live", in: alone, review: .absent))
    // Today's tile is the chosen one: its own failure is shown as today.
    let clipOnly = model([clip])
    var clipOpening = NotificationOpening(.clip, in: clipOnly)
    XCTAssertNil(clipOpening.failed("m0", in: clipOnly, review: .absent))
  }

  func testALiveViewOpenedByChoiceMayWakeTheCamera() {
    // "A battery camera wakes up only at that moment": the choice is the person's, made in the rule.
    var cameras = LiveCameras([LiveCamera(path: "live/dlv_AbCdEfGhIjKlMnOpQrStUv", name: nil)])
    XCTAssertEqual(cameras.use(of: "live").intent, .glance)
    _ = cameras.withUse(of: "live") { $0.tapped() }
    XCTAssertEqual(cameras.use(of: "live").intent, .play)
  }
}
