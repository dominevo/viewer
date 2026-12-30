import XCTest

@testable import PushKitCore
@testable import WatchCore

/// The area an app describes in its own notification, on the watch (planning#1550).
final class WatchContentTests: XCTestCase {
  private let ios = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()

  private func fixture(_ name: String) throws -> Data {
    try Data(contentsOf: ios.appendingPathComponent("Tests/Fixtures/content/\(name).json"))
  }

  private func source(_ path: String) throws -> String {
    try String(contentsOf: ios.appendingPathComponent(path), encoding: .utf8)
  }

  private func content(_ name: String) throws -> NotificationContent { try NotificationContentWire.decode(fixture(name)).get() }

  // MARK: the credential plane

  func testARefusedContentNeverUnpairsTheWatch() {
    for reason in ["scope", "revoked", "expired", nil] {
      XCTAssertEqual(WatchHubWire.bearerVerdict(status: 401, refusalReason: reason, plane: WatchContent.plane), .rejected)
    }
  }

  /// The loader is not compiled here and the plane has a default that unpairs: a call that leaves it out builds and passes.
  func testTheHubCallOfTheContentNamesThatPlaneAndTheCap() throws {
    let calls = try source("Watch/WatchContentLoader.swift").components(separatedBy: ".authorized(").dropFirst()
    XCTAssertEqual(calls.count, 1)
    for call in calls {
      let arguments = String(call.prefix { $0 != "{" })
      XCTAssertTrue(arguments.contains("plane: WatchContent.plane"), arguments)
      XCTAssertTrue(arguments.contains("maxBody: NotificationContentLimits.maxBytes"), arguments)
      XCTAssertTrue(arguments.contains("hub: hub"), "the notification's own hub")
    }
  }

  // MARK: what an answer is

  func testAWholeAnswerIsTheContentToDraw() throws {
    for name in ["alarm-refused", "alarm-armed", "alarm-armed-many", "alarm-triggered", "calendar-timed"] {
      let expected = try content(name)
      XCTAssertEqual(WatchContent.outcome(of: .response(status: 200, body: try fixture(name))), .success(expected), name)
    }
  }

  func testEveryOtherAnswerIsARefusalAndNeverAPartialArea() throws {
    let cases: [(WatchReview.Reply, ContentRefusal)] = [
      (.unpaired, .noCredentials), (.unreachable, .unavailable), (.oversize, .tooLarge),
      (.response(status: 401, body: Data()), .unauthorized), (.response(status: 403, body: Data()), .noAccess),
      (.response(status: 404, body: Data()), .gone), (.response(status: 503, body: Data()), .unavailable),
      (.response(status: 200, body: Data("[]".utf8)), .badShape),
      (.response(status: 200, body: Data(#"{"v":1,"minRenderer":99,"tree":{},"data":{}}"#.utf8)), .newerRenderer),
    ]
    for (reply, refusal) in cases { XCTAssertEqual(WatchContent.outcome(of: reply), .failure(refusal), "\(reply)") }
  }

  /// A question is answered on the phone: the watch keeps the notification's own text, which carries the word.
  func testAContentThatAsksIsLeftToThePhone() throws {
    for name in ["ask-word", "ask-preposition", "ask-word-and-preposition"] {
      XCTAssertEqual(WatchContent.outcome(of: .response(status: 200, body: try fixture(name))), .failure(.askOnPhone), name)
    }
  }

  // MARK: asking again

  func testOnlyABusyHubIsAskedAgainAndOnlyTwice() {
    let busy = WatchReview.Reply.response(status: 503, body: Data())
    XCTAssertEqual(WatchContent.retryDelay(after: busy, attempt: 1), 1)
    XCTAssertEqual(WatchContent.retryDelay(after: busy, attempt: 2), 3)
    XCTAssertNil(WatchContent.retryDelay(after: busy, attempt: 3))
    for status in [200, 401, 403, 404, 405, 410, 500, 502] {
      XCTAssertNil(WatchContent.retryDelay(after: .response(status: status, body: Data()), attempt: 1), "\(status)")
    }
    for reply in [WatchReview.Reply.unpaired, .unreachable, .oversize] {
      XCTAssertNil(WatchContent.retryDelay(after: reply, attempt: 1))
    }
  }

  // MARK: the notification's text

  private func text(_ whole: String, asBefore: String = "", _ phase: NotificationContentLoad.Phase, page: Bool = true, opened: Bool = false)
    -> WatchContent.BodyText
  { WatchContent.text(whole: whole, asBefore: asBefore, phase: phase, offersRest: page, opened: opened) }

  /// The long look with media shows no text today: a read that runs, fails or is a question puts none above the picture.
  func testUntilAContentIsDrawnTheTextIsWhatItIsWithoutOne() {
    let phases: [NotificationContentLoad.Phase] = [
      .none, .loading, .refused(.gone), .refused(.unavailable), .refused(.newerRenderer), .refused(.askOnPhone),
    ]
    for phase in phases {
      for page in [true, false] {
        XCTAssertEqual(text("one\ntwo", asBefore: "", phase, page: page), WatchContent.BodyText(text: ""), "\(phase)")
        XCTAssertEqual(text("one\ntwo", asBefore: "one\ntwo", phase, page: page), WatchContent.BodyText(text: "one\ntwo"), "\(phase)")
      }
    }
  }

  /// planning#1607: a text that only says the drawn content again is not shown over it, and is there without it.
  func testATextThatRepeatsTheContentIsNotShownOverIt() throws {
    let shown = NotificationContentLoad.Phase.shown(try content("alarm-armed"))
    func text(_ phase: NotificationContentLoad.Phase, page: Bool) -> WatchContent.BodyText {
      WatchContent.text(whole: "one\ntwo", asBefore: "one\ntwo", phase: phase, offersRest: page, repeats: true)
    }
    for page in [true, false] {
      XCTAssertEqual(text(shown, page: page), WatchContent.BodyText(text: "", isSummary: true))
      for phase in [.none, .loading, .refused(.gone), .refused(.askOnPhone)] as [NotificationContentLoad.Phase] {
        XCTAssertEqual(text(phase, page: page), WatchContent.BodyText(text: "one\ntwo"), "\(phase)")
      }
    }
    XCTAssertTrue(try source("Watch/LongLookView.swift").contains("repeats: model.bodyRepeats"))
    XCTAssertTrue(try source("Watch/LongLookView.swift").contains("pages: content.pages, repeats: model.bodyRepeats)"), "and no row is cut")
    XCTAssertNil(WatchContent.textLines(repeats: true))
    XCTAssertEqual(WatchContent.textLines(repeats: false), 2)
    XCTAssertTrue(try source("Watch/LongLookModel.swift").contains("bodyRepeats = ContentHandOver.bodyRepeats(fromUserInfo: snapshot.userInfo)"))
  }

  func testOneLongParagraphIsShownWholeOverAContent() throws {
    let phase = NotificationContentLoad.Phase.shown(try content("alarm-armed"))
    let paragraph = String(repeating: "Water the plants on the balcony. ", count: 12).trimmingCharacters(in: .whitespaces)
    for page in [true, false] {
      XCTAssertEqual(text(paragraph + "\n\n", phase, page: page), WatchContent.BodyText(text: paragraph, isSummary: true))
    }
  }

  /// The tree need not repeat the text, so what the first line leaves out can be read on the page.
  func testTheRestOfSeveralLinesOpensOnThePageOnly() throws {
    let phase = NotificationContentLoad.Phase.shown(try content("alarm-armed"))
    let whole = "9 armed, 3 skipped\nand their names"
    XCTAssertEqual(text(whole, phase), WatchContent.BodyText(text: "9 armed, 3 skipped", isSummary: true, opens: true))
    XCTAssertEqual(text(whole, phase, opened: true), WatchContent.BodyText(text: whole, isSummary: true))
    XCTAssertEqual(text(whole, phase, page: false), WatchContent.BodyText(text: "9 armed, 3 skipped", isSummary: true))
  }

  func testABlankFirstLineIsPassedOver() throws {
    let phase = NotificationContentLoad.Phase.shown(try content("alarm-armed"))
    XCTAssertEqual(text("\n  \n one \n", phase), WatchContent.BodyText(text: "one", isSummary: true))
    XCTAssertEqual(text("\r\n\t\none\ntwo", phase).text, "one")
    XCTAssertEqual(text(" \n", phase).text, "")
  }

  // MARK: how it is drawn

  /// The root's padding is the inner margin of the phone's card; the watch has no card.
  func testTheRootPaddingIsDroppedAndNothingElse() throws {
    let draw = try content("alarm-armed").draw(locale: Locale(identifier: "it"), languages: ["it"])
    guard case .stack(let axis, let space, let align, let box, let children) = draw,
      case .stack(let axis2, let space2, let align2, let box2, let children2) = WatchContent.edgeToEdge(draw)
    else { return XCTFail("the root is a column") }
    XCTAssertEqual(box.pad, .l)
    XCTAssertEqual(box2.pad, .none)
    XCTAssertNil(box2.padX)
    XCTAssertEqual(children, children2)
    XCTAssertEqual([axis, axis2], [axis, axis])
    XCTAssertEqual(space, space2)
    XCTAssertEqual(align, align2)
    let text = WidgetDraw.spacer
    XCTAssertEqual(WatchContent.edgeToEdge(text), text)
  }

  func testTheScaleFollowsTheTextSizeWithinItsBounds() {
    XCTAssertEqual(WatchContent.scale(bodyPoints: 16), WatchContent.baseScale, accuracy: 0.001)
    XCTAssertGreaterThan(WatchContent.scale(bodyPoints: 19), WatchContent.scale(bodyPoints: 17))
    XCTAssertEqual(WatchContent.scale(bodyPoints: 27), WatchContent.maxScale)
    XCTAssertEqual(WatchContent.scale(bodyPoints: 10), WatchContent.baseScale, "small text sizes do not go below the drawing's")
    XCTAssertEqual(WatchContent.scale(bodyPoints: .nan), WatchContent.baseScale)
  }

  // MARK: what the views and the model do with it (not compiled here)

  func testTheContentComesAfterTheMediaAndBeforeTheButtons() throws {
    let view = try source("Watch/LongLookView.swift")
    let body = try XCTUnwrap(view.range(of: "struct NotificationBody"))
    let after = view[body.upperBound...]
    let pane = try XCTUnwrap(after.range(of: "LongLookStrip(model: model)"))
    let area = try XCTUnwrap(after.range(of: "WatchContentView("))
    XCTAssertLessThan(pane.lowerBound, area.lowerBound)
    for path in ["Watch/LongLookView.swift", "Watch/NotificationPage.swift"] {
      let host = try source(path)
      let drawn = try XCTUnwrap(host.range(of: "NotificationBody(model: model"))
      let buttons = try XCTUnwrap(host.range(of: "WatchActionsSection(actions: actions"))
      XCTAssertLessThan(drawn.lowerBound, buttons.lowerBound, path)
    }
  }

  /// The page alone offers the rest of the text, and the tap opens it.
  func testThePageOpensTheRestOfTheText() throws {
    let view = try source("Watch/LongLookView.swift")
    XCTAssertTrue(view.contains("offersRest: showsFullText, opened: textOpened"))
    XCTAssertTrue(view.contains("WatchBodyText(text: text, muted: WatchPalette.muted) { textOpened = true }"))
    XCTAssertTrue(try source("Watch/NotificationPage.swift").contains("NotificationBody(model: model, alarm: alarm, showsFullText: true)"))
    XCTAssertEqual(WatchText.text(.showFullText, preferredLanguages: ["it"]), "Mostra tutto il testo")
  }

  /// The read starts with the notification, from its own payload and hub, and again when a scene that cut it is back.
  func testTheReadStartsWithTheNotificationAndAgainWithTheScene() throws {
    let model = try source("Watch/LongLookModel.swift")
    let received = try XCTUnwrap(model.range(of: "func received(")).upperBound
    let end = try XCTUnwrap(model.range(of: "\n  }\n", range: received..<model.endIndex)).lowerBound
    let hub = try XCTUnwrap(model.range(of: "    hub = WatchHub.shared.resolvedTarget(", range: received..<end))
    XCTAssertNotNil(
      model.range(of: "\n    content.start(userInfo: snapshot.userInfo, hub: hub)\n", range: hub.upperBound..<end), "after the hub is known")
    XCTAssertTrue(model.contains("func sceneActive() {\n    content.sceneActive()\n    waitForPending()\n  }"))
    let loader = try source("Watch/WatchContentLoader.swift")
    XCTAssertTrue(loader.contains("func sceneActive() { read?.sceneActive() }"))
    XCTAssertTrue(loader.contains("func sceneEnded() { read?.sceneEnded() }"))
    XCTAssertTrue(loader.contains("read.start(path: ContentHandOver.path(fromUserInfo: userInfo))"))
    XCTAssertTrue(loader.contains("read.onChange = { [weak self] in self?.show($0) }"))
    for path in ["Watch/LongLookView.swift", "Watch/NotificationPage.swift", "Watch/LongLookController.swift"] {
      XCTAssertTrue(try source(path).contains("model.sceneActive()"), path)
    }
  }

  /// The read ends with the scene like every other; a page covered by its own review keeps it, and its pages.
  func testTheReadEndsWithTheSceneAndNotUnderAReview() throws {
    let model = try source("Watch/LongLookModel.swift")
    func function(_ head: String) throws -> Substring {
      let start = try XCTUnwrap(model.range(of: head)).upperBound
      let end = try XCTUnwrap(model.range(of: "\n  }\n", range: start..<model.endIndex)).lowerBound
      return model[start..<end]
    }
    XCTAssertTrue(try function("func sceneEnded() {").contains("content.sceneEnded()"))
    XCTAssertFalse(try function("func covered() {").contains("content"))
  }
}
