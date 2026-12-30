import XCTest

@testable import PushKitCore

private let making = Data(#"{"state":"making","readyAtMs":1000000008000,"giveUpAtMs":1000000030000}"#.utf8)
private let hubDate = "Sun, 09 Sep 2001 01:46:40 GMT"  // 1 000 000 000 s
private let hubNow = Date(timeIntervalSince1970: 1_000_000_000)

/// A media item the hub is still making (planning#1754): how it travels, what each answer means, when it is asked for again.
final class PendingMediaHandOverTests: XCTestCase {
  private func parse(_ att: [String], media: [[String: Any]] = []) throws -> PushPayload {
    try PushPayload.parse(userInfo: ["enc": "x"]) { _ in
      try JSONSerialization.data(withJSONObject: ["tit": "Door", "att": att, "media": media])
    }
  }

  func testAPendingItemKeepsItsPlaceAndNeverTakesTheSizeOfAnother() throws {
    // `media` has no entry for the pending item: the clip's size is the second entry, not the third.
    let payload = try parse(
      ["IMAGE:artifact:still", "GIF_PENDING:artifact:gif", "VIDEO:artifact:clip", "IMAGE_PENDING:artifact:late"],
      media: [["t": "IMAGE", "bytes": 10], ["t": "VIDEO", "bytes": 20]])
    let parsed = MediaHandOver.parse(for: payload)
    XCTAssertEqual(parsed.drops, [])
    XCTAssertEqual(
      parsed.items,
      [
        MediaItem(kind: .image, path: "artifact:still", bytes: 10), MediaItem(kind: .gif, path: "artifact:gif", pending: true),
        MediaItem(kind: .video, path: "artifact:clip", bytes: 20), MediaItem(kind: .image, path: "artifact:late", pending: true),
      ])
    let value = try XCTUnwrap(MediaHandOver.userInfoValue(for: payload))
    XCTAssertEqual(value.map { $0["kind"] }, ["IMAGE", "GIF_PENDING", "VIDEO", "IMAGE_PENDING"], "a reader that does not know the kind drops it")
    XCTAssertEqual(MediaHandOver.items(fromUserInfo: [PushKitUserInfo.media: value]), parsed.items)
  }

  func testOnlyAPictureOrAGifCanBePendingAndItsPathIsStillChecked() throws {
    let parsed = MediaHandOver.parse(for: try parse(["VIDEO_PENDING:artifact:clip", "GIF_PENDING:https://h.example.com/a.gif", "_PENDING:artifact:a"]))
    XCTAssertEqual(parsed.items, [])
    XCTAssertEqual(parsed.drops.map(\.reason), [.unknownKind, .badPath, .unknownKind])
  }

  func testTheServiceExtensionDownloadsNoPendingItem() throws {
    let payload = try parse(["IMAGE_PENDING:artifact:late", "GIF_PENDING:artifact:gif", "IMAGE:artifact:still"])
    XCTAssertEqual(AttachmentPlan.candidates(from: payload.attachments).map(\.path), ["artifact:still"])
  }

  func testAPendingItemAloneStillGetsTheExpandedView() throws {
    XCTAssertTrue(ExtensionCategory.neededByPayload(try parse(["GIF_PENDING:artifact:gif"]), hasButtons: false))
    XCTAssertTrue(ExtensionCategory.neededByPayload(try parse(["IMAGE_PENDING:artifact:late"]), hasButtons: false))
    XCTAssertFalse(ExtensionCategory.neededByPayload(try parse(["VIDEO_PENDING:artifact:clip"]), hasButtons: false))
  }
}

final class PendingMediaAnswerTests: XCTestCase {
  func testTheAnswerStillBeingMadeIsReadWithItsClock() {
    let read = MediaMaking(body: making, retryAfter: "3", date: hubDate)
    XCTAssertEqual(read.giveUpAt, Date(timeIntervalSince1970: 1_000_000_030))
    XCTAssertEqual(read.hubNow, hubNow)
    XCTAssertEqual(read.retryAfter, 3)
  }

  func testAnUnreadableAnswerIsStillBeingMadeAskedAgainInASecond() {
    for body in ["", "<html>", "[]", #"{"giveUpAtMs":"soon"}"#, #"{"giveUpAtMs":true}"#, #"{"giveUpAtMs":0}"#] {
      let read = MediaMaking(body: Data(body.utf8), retryAfter: nil, date: "yesterday")
      XCTAssertNil(read.giveUpAt, body)
      XCTAssertNil(read.hubNow)
      XCTAssertEqual(read.retryAfter, 1)
    }
    for header in ["0", "-4", "nan", "inf", "Sun, 09 Sep 2001 01:46:40 GMT"] {
      XCTAssertEqual(MediaMaking(body: making, retryAfter: header, date: nil).retryAfter, 1, header)
    }
  }

  private func error(_ status: Int, _ body: Data = Data()) -> DownloadError {
    .of(response: HTTPURLResponse(url: URL(string: "https://h.example.com/a")!, statusCode: status, httpVersion: nil, headerFields: ["Retry-After": "2"]), body: body)
  }

  func testADownloadAnswered425IsNeitherBytesNorARefusal() {
    guard case .making(let read) = error(425, making) else { return XCTFail("425 has its own meaning") }
    XCTAssertEqual(read.retryAfter, 2)
    XCTAssertEqual(read.giveUpAt, Date(timeIntervalSince1970: 1_000_000_030))
    XCTAssertEqual(error(410), .refused(.gone))
    XCTAssertEqual(error(503), .refused(.failed(503, nil)))
    XCTAssertEqual(error(425).reason, "making")
  }

  func testWhatEachAnswerMeansForAPendingItem() {
    XCTAssertEqual(PendingMediaAnswer(error: error(425, making)), .making(MediaMaking(body: making, retryAfter: "2", date: nil)))
    XCTAssertEqual(PendingMediaAnswer(error: error(410)), .gone)
    XCTAssertEqual(PendingMediaAnswer(error: error(404)), .gone)
    XCTAssertEqual(PendingMediaAnswer(error: error(401)), .refused)
    XCTAssertEqual(PendingMediaAnswer(error: error(400)), .failed(final: true))
    XCTAssertEqual(PendingMediaAnswer(error: error(403)), .failed(final: true))
    XCTAssertEqual(PendingMediaAnswer(error: DownloadError.tooLarge), .failed(final: true))
    XCTAssertEqual(PendingMediaAnswer(error: CocoaError(.fileNoSuchFile)), .failed(final: true))
    for passing in [error(429), error(408), error(503), DownloadError.timeout, .network(-1005)] {
      XCTAssertEqual(PendingMediaAnswer(error: passing), .failed(final: false), "\(passing)")
    }
  }
}

final class PendingMediaWaitTests: XCTestCase {
  private func answer(retry: String? = "1", date: String? = hubDate, body: Data = making) -> PendingMediaAnswer {
    .making(MediaMaking(body: body, retryAfter: retry, date: date))
  }

  func testFinalAnswersEndIt() {
    let cases: [(PendingMediaAnswer, PendingMediaOutcome)] = [
      (.ready, .ready), (.gone, .gone), (.refused, .refused), (.failed(final: true), .failed),
    ]
    for (answer, outcome) in cases {
      var wait = PendingMediaWait()
      XCTAssertEqual(wait.next(after: answer, elapsed: 0, now: hubNow), .end(outcome))
    }
  }

  func testItIsAskedAgainWhenTheHubSaidAndOnceMoreAtTheEnd() {
    var wait = PendingMediaWait()
    XCTAssertEqual(wait.next(after: answer(retry: "4"), elapsed: 0, now: hubNow), .ask(after: 4))
    // 30 s are left by the hub's clock: a longer pause is cut there, so what was ready in the last moment is not missed.
    XCTAssertEqual(wait.next(after: answer(retry: "90"), elapsed: 2, now: hubNow), .ask(after: 30))
  }

  func testADatePastTheHubsOwnTimeIsAWrongClockAndLeavesThePlainBound() {
    // 01:47:10 is `giveUpAtMs` itself; the other is an hour later. The hub never says "still being made" then.
    for ahead in ["Sun, 09 Sep 2001 01:47:10 GMT", "Sun, 09 Sep 2001 02:47:10 GMT"] {
      var wait = PendingMediaWait()
      XCTAssertEqual(wait.next(after: answer(date: ahead), elapsed: 0, now: hubNow), .ask(after: 1), ahead)
      XCTAssertEqual(wait.next(after: answer(date: ahead), elapsed: 30, now: hubNow), .ask(after: 1), ahead)
      XCTAssertEqual(wait.next(after: answer(date: ahead), elapsed: PendingMediaWait.blindLimit, now: hubNow), .end(.gaveUp), ahead)
    }
  }

  func testAWrongPhoneClockNeitherEndsItEarlyNorKeepsItForever() {
    // The hub's own date wins over the phone's clock.
    for wrong in [hubNow.addingTimeInterval(-86_400), hubNow.addingTimeInterval(86_400)] {
      var dated = PendingMediaWait()
      XCTAssertEqual(dated.next(after: answer(retry: "90"), elapsed: 0, now: wrong), .ask(after: 30))
      // Without it, a clock that cannot be right leaves the plain bound.
      var blind = PendingMediaWait()
      XCTAssertEqual(blind.next(after: answer(date: nil), elapsed: 0, now: wrong), .ask(after: 1))
      XCTAssertEqual(blind.next(after: answer(date: nil), elapsed: PendingMediaWait.blindLimit - 0.5, now: wrong), .ask(after: 0.5))
      XCTAssertEqual(blind.next(after: answer(date: nil), elapsed: PendingMediaWait.blindLimit, now: wrong), .end(.gaveUp))
    }
  }

  func testAnAnswerThatCannotBeReadIsBoundedToo() {
    var wait = PendingMediaWait()
    let unreadable = answer(body: Data("?".utf8))
    XCTAssertEqual(wait.next(after: unreadable, elapsed: 5, now: hubNow), .ask(after: 1))
    XCTAssertEqual(wait.next(after: unreadable, elapsed: PendingMediaWait.blindLimit, now: hubNow), .end(.gaveUp))
  }

  func testAPromiseOfDaysIsCut() {
    var wait = PendingMediaWait()
    let far = answer(body: Data(#"{"giveUpAtMs":2000000000000}"#.utf8))
    XCTAssertEqual(wait.next(after: far, elapsed: PendingMediaWait.longestWait, now: hubNow), .end(.gaveUp))
  }

  func testAHubThatNeverAnsweredIsAFailureAfterThreeTries() {
    var wait = PendingMediaWait()
    XCTAssertEqual(wait.next(after: .failed(final: false), elapsed: 0, now: hubNow), .ask(after: PendingMediaWait.failurePause))
    XCTAssertEqual(wait.next(after: .failed(final: false), elapsed: 2, now: hubNow), .ask(after: PendingMediaWait.failurePause))
    XCTAssertEqual(wait.next(after: .failed(final: false), elapsed: 4, now: hubNow), .end(.failed))
  }

  func testAfterAPromiseTheHubMayBeAwayUntilItsTimeIsOver() {
    var wait = PendingMediaWait()
    _ = wait.next(after: answer(), elapsed: 0, now: hubNow)
    for second in stride(from: 1.0, to: 28, by: 2) {
      XCTAssertEqual(wait.next(after: .failed(final: false), elapsed: second, now: hubNow), .ask(after: 2), "\(second)")
    }
    // Nobody said that it will never come: a failure the person can try again, not a tile that disappears.
    XCTAssertEqual(wait.next(after: .failed(final: false), elapsed: 30, now: hubNow), .end(.failed))
  }
}

@MainActor
final class PendingMediaRunTests: XCTestCase {
  private final class Hub {
    var answers: [PendingMediaAnswer]
    var asked = 0
    var pauses: [TimeInterval] = []
    var uptime: TimeInterval = 100
    var lines: [(String, [String: Any])] = []
    init(_ answers: [PendingMediaAnswer]) { self.answers = answers }
  }

  private func run(_ hub: Hub, during: (() -> Void)? = nil) -> PendingMediaRun<Int> {
    PendingMediaRun(
      kind: .gif,
      ports: .init(
        ask: {
          hub.asked += 1
          during?()
          return PendingMediaReply(answer: hub.answers.isEmpty ? .gone : hub.answers.removeFirst(), value: hub.asked, reason: "why")
        },
        pause: { seconds in
          hub.pauses.append(seconds)
          hub.uptime += seconds
          await Task.yield()
        },
        uptime: { hub.uptime }, now: { hubNow }, log: { hub.lines.append(($0, $1)) }))
  }

  private let wait = PendingMediaAnswer.making(MediaMaking(body: making, retryAfter: "2", date: hubDate))

  func testItAsksUntilTheItemIsThereAndSaysSoInTwoLines() async {
    let hub = Hub([wait, wait, .ready])
    let run = run(hub)
    let ended = expectation(description: "ended")
    var end: (PendingMediaOutcome, Int)?
    run.start { outcome, value in
      end = (outcome, value)
      ended.fulfill()
    }
    await fulfillment(of: [ended], timeout: 2)
    XCTAssertEqual(end?.0, .ready)
    XCTAssertEqual(end?.1, 3, "the answer that ended it")
    XCTAssertEqual(hub.pauses, [2, 2])
    XCTAssertEqual(hub.lines.map(\.0), ["pending media started", "pending media ended"])
    let last = hub.lines.last?.1
    XCTAssertEqual(last?["outcome"] as? String, "ready")
    XCTAssertEqual(last?["tries"] as? Int, 3)
    XCTAssertEqual(last?["ms"] as? Int, 4000)
    XCTAssertEqual(last?["kind"] as? String, "GIF")
    XCTAssertNil(last?["reason"], "only a failure has one")
  }

  func testClosingEndsItAtOnceWithItsLineAndNothingIsAskedOrToldAfter() async {
    let hub = Hub([wait, wait, wait])
    var run: PendingMediaRun<Int>?
    run = self.run(hub) { if hub.asked == 2 { run?.close() } }
    run?.start { _, _ in XCTFail("the view is gone") }
    for _ in 0..<50 { await Task.yield() }
    XCTAssertEqual(hub.asked, 2)
    XCTAssertEqual(hub.lines.last?.1["outcome"] as? String, "closed")
    XCTAssertEqual(hub.lines.last?.1["tries"] as? Int, 2)
    run?.close()
    XCTAssertEqual(hub.lines.count, 2, "one line, however often it is closed")
  }

  func testARunNobodyHoldsAnyMoreStopsAsking() async {
    let hub = Hub(Array(repeating: wait, count: 500))
    var run: PendingMediaRun<Int>? = self.run(hub)
    run?.start { _, _ in XCTFail("nobody listens") }
    for _ in 0..<5 { await Task.yield() }
    XCTAssertGreaterThan(hub.asked, 0)
    run = nil
    for _ in 0..<5 { await Task.yield() }
    let asked = hub.asked
    XCTAssertLessThan(asked, 50)
    for _ in 0..<50 { await Task.yield() }
    XCTAssertEqual(hub.asked, asked)
    XCTAssertNil(run)
  }
}

/// The strip and the pane around an item that is not there yet.
final class PendingMediaTilesTests: XCTestCase {
  private func item(_ kind: MediaItem.Kind, _ name: String, pending: Bool = false) -> MediaItem {
    MediaItem(kind: kind, path: "artifact:\(name)", pending: pending)
  }
  private lazy var doorbell = MediaTileModel.build(items: [item(.image, "s"), item(.gif, "g", pending: true)], hasLive: true)

  func testTheStillIsShownAndTheGifHasItsUsualTile() {
    XCTAssertEqual(doorbell.tiles.map(\.kind), [.live, .still, .gif])
    XCTAssertEqual(doorbell.defaultID, "m0")
    XCTAssertEqual(doorbell.tile(id: "m1")?.posterID, "m0")
    XCTAssertEqual(doorbell.pendingTiles.map(\.id), ["m1"])
  }

  func testAPendingPictureIsNotFetchedWithTheOthers() {
    let model = MediaTileModel.build(items: [item(.image, "late", pending: true), item(.image, "other")], hasLive: false)
    XCTAssertEqual(model.fetchedAtOpen.map(\.id), ["m1"])
  }

  func testAnArrivedGifIsTheTileItAlwaysWas() {
    let ready = MediaTileModel.build(items: [item(.image, "s"), item(.gif, "g")], hasLive: true)
    XCTAssertEqual(doorbell.arrived("m1"), ready)
  }

  func testTheGifTakesThePaneFromAPictureNobodyPicked() {
    let model = doorbell.arrived("m1")
    XCTAssertTrue(model.arrivalTakesPane("m1", selected: "m0", picked: false))
    XCTAssertFalse(model.arrivalTakesPane("m1", selected: "m0", picked: true), "they chose the picture")
    XCTAssertFalse(model.arrivalTakesPane("m1", selected: "live", picked: false), "the rule opens on the live view")
    let review = model.addingReview()
    XCTAssertFalse(review.arrivalTakesPane("m1", selected: MediaTileModel.reviewTileID, picked: false), "a question is being answered")
    XCTAssertFalse(model.arrivalTakesPane("m1", selected: "m1", picked: true), "it has the pane already")
  }

  func testAPictureThatArrivesTakesThePlaceOfTheStill() {
    let model = MediaTileModel.build(
      items: [item(.image, "quick"), item(.gif, "g"), item(.image, "late", pending: true)], hasLive: true)
    XCTAssertEqual(model.defaultID, "m0", "the picture that is there is shown meanwhile")
    let after = model.arrived("m2")
    XCTAssertEqual(after.tiles.map(\.id), model.tiles.map(\.id), "no tile moves under a finger")
    XCTAssertEqual(after.tile(id: "m2")?.kind, .still)
    XCTAssertEqual(after.tile(id: "m0")?.kind, .otherStill)
    XCTAssertEqual(after.tile(id: "m1")?.posterID, "m2")
    XCTAssertEqual(after.tile(id: "live")?.posterID, "m2")
    XCTAssertTrue(after.arrivalTakesPane("m2", selected: "m0", picked: false))
    XCTAssertFalse(after.arrivalTakesPane("m2", selected: "m1", picked: false), "a GIF that plays is not covered by a picture")
  }

  func testAPendingPictureAloneHoldsThePlaceOfTheStill() {
    let model = MediaTileModel.build(items: [item(.image, "late", pending: true), item(.gif, "g", pending: true)], hasLive: false)
    XCTAssertEqual(model.defaultID, "m0")
    XCTAssertEqual(model.tile(id: "m0")?.kind, .still)
    XCTAssertEqual(model.tile(id: "m1")?.posterID, "m0")
  }

  func testAnItemThatNeverCameLeavesTheRestAsIfItWasNeverSent() {
    let without = MediaTileModel.build(items: [item(.image, "s")], hasLive: true)
    XCTAssertEqual(doorbell.losing("m1"), without)
    let pictures = MediaTileModel.build(items: [item(.image, "late", pending: true), item(.gif, "g")], hasLive: false).losing("m0")
    XCTAssertEqual(pictures?.tiles.map(\.id), ["m1"])
    XCTAssertNil(pictures?.tile(id: "m1")?.posterID, "a picture that is not there stands in for nothing")
    XCTAssertEqual(pictures?.usualFirstID, "m1")
  }

  func testWithNothingElseTheTileStaysToSayThatItIsGone() {
    let alone = item(.gif, "g", pending: true)
    XCTAssertNil(MediaTileModel.build(items: [alone], hasLive: false).losing("m0"))
    // A live view is never started on its own, and the review is never the only tile.
    XCTAssertNil(MediaTileModel.build(items: [alone], hasLive: true).losing("m0"))
    XCTAssertNil(MediaTileModel.build(items: [alone], hasLive: false).addingReview().losing("m0"))
  }

  func testDroppingTheLiveTileKeepsWhatCameMeanwhile() {
    XCTAssertEqual(doorbell.withoutLive(), MediaTileModel.build(items: [item(.image, "s"), item(.gif, "g", pending: true)], hasLive: false))
    XCTAssertEqual(doorbell.arrived("m1").withoutLive().pendingTiles, [])
    XCTAssertEqual(doorbell.losing("m1")?.withoutLive().tiles.map(\.id), ["m0"])
  }

  func testAPictureThatComesLateDoesNotRestartWhatPlays() {
    let (quick, late) = (URL(fileURLWithPath: "/c/quick.jpg"), URL(fileURLWithPath: "/c/late.jpg"))
    func signature(_ state: MediaTileState?, _ poster: URL?) -> String { MediaTileModel.paneSignature(of: "m1", state: state, poster: poster) }
    let clip = MediaTileState.ready(URL(fileURLWithPath: "/c/clip.mp4"))
    XCTAssertEqual(signature(clip, quick), signature(clip, late))
    XCTAssertEqual(signature(clip, nil), signature(clip, late))
    // With no file of its own the tile shows the poster, so the new one is drawn.
    for waiting in [nil, MediaTileState.loading, .failed, .gone] {
      XCTAssertNotEqual(signature(waiting, quick), signature(waiting, late), "\(String(describing: waiting))")
    }
    XCTAssertNotEqual(signature(.loading, quick), signature(clip, quick))
    XCTAssertNotEqual(signature(clip, quick), signature(.ready(quick), quick))
    XCTAssertNotEqual(signature(clip, quick), MediaTileModel.paneSignature(of: "m2", state: clip, poster: quick))
  }

  func testWhatTheEndOfAWaitDoesToTheStrip() throws {
    XCTAssertEqual(doorbell.ending("m1", .ready), .arrived(doorbell.arrived("m1")))
    let rest = try XCTUnwrap(doorbell.losing("m1"))
    XCTAssertEqual(doorbell.ending("m1", .gone), .dropped(rest))
    XCTAssertEqual(doorbell.ending("m1", .gaveUp), .dropped(rest))
    XCTAssertEqual(doorbell.ending("m1", .failed), .failed)
    XCTAssertEqual(doorbell.ending("m1", .refused), .failed)
    XCTAssertEqual(doorbell.ending("m1", .closed), .closed)
    let alone = MediaTileModel.build(items: [item(.gif, "g", pending: true)], hasLive: false)
    XCTAssertEqual(alone.ending("m0", .gone), .gone)
  }

  func testATapIsRememberedAsThePersonsChoice() {
    var opening = NotificationOpening(nil, in: doorbell)
    XCTAssertFalse(opening.picked)
    opening.tapped()
    XCTAssertTrue(opening.picked)
  }
}
