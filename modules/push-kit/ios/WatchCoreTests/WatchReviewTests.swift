import XCTest

@testable import PushKitCore
@testable import WatchCore

final class WatchReviewTests: XCTestCase {
  private let reference = "review/dlv_AbCdEfGhIjKlMnOpQrStUv"
  private let italian = ["it-IT"]

  private func box(_ id: String, _ cls: String, label: String? = nil, answered: ReviewAnswered? = nil) -> ReviewBox {
    ReviewBox(
      id: id, className: cls, label: label, score: 0.87, bbox: ReviewBBox(x: 0.1, y: 0.1, w: 0.2, h: 0.3),
      answers: [
        ReviewAnswerOption(id: "correct", text: "Right"), ReviewAnswerOption(id: "wrong", text: "Wrong"),
        ReviewAnswerOption(id: "wrong-as:animal", text: "It is: animal", more: true),
        ReviewAnswerOption(id: "wrong-as:hovercraft", text: "It is: hovercraft", more: true),
        ReviewAnswerOption(id: "box-off", text: "Box off", more: true),
        ReviewAnswerOption(id: "later", text: "Ask me later", more: true),
      ], answered: answered)
  }

  private func ready(_ boxes: [ReviewBox]? = nil, subject: String? = "b1") -> WatchReview {
    opened(boxes, subject: subject).pictureShown()
  }

  /// The set is in, its picture is not.
  private func opened(_ boxes: [ReviewBox]? = nil, subject: String? = "b1") -> WatchReview {
    WatchReview().ready(
      ReviewSet(
        deviceID: 101, frame: ReviewFrame(path: "\(reference)/frame", width: 1600, height: 900), subjectBoxID: subject,
        boxes: boxes ?? [box("b0", "animal"), box("b1", "person")], zones: []))
  }

  private func reply(_ status: Int, _ body: String = "{}") -> WatchReview.Reply { .response(status: status, body: Data(body.utf8)) }

  private func results(_ status: String, box: String = "b1", more: String = "") -> WatchReview.Reply {
    reply(200, #"{"results":[{"boxId":"\#(box)","status":"\#(status)"\#(more)}]}"#)
  }

  private func sent(_ review: WatchReview? = nil, _ answer: String = "correct") throws -> WatchReview {
    try XCTUnwrap((review ?? ready()).answering(answer)).review
  }

  // MARK: loading

  func testItStartsLoadingAndEachFailureHasItsOwnReason() {
    XCTAssertEqual(WatchReview().screen, .loading)
    func problem(_ reply: WatchReview.Reply) -> WatchReview.Problem? {
      guard case .failure(let found) = WatchReview.readSet(reply, reference: reference) else { return nil }
      return found
    }
    XCTAssertEqual(problem(.unpaired), .unpaired)
    XCTAssertEqual(problem(.unreachable), .unreachable)
    XCTAssertEqual(problem(reply(401, #"{"reason":"scope"}"#)), .credential)
    XCTAssertEqual(problem(reply(404)), .expired)
    XCTAssertEqual(problem(reply(403, #"{"reason":"no-access"}"#)), .noAccess)
    XCTAssertEqual(problem(reply(409, #"{"reason":"camera-gone"}"#)), .cameraGone)
    XCTAssertEqual(problem(reply(409, #"{"reason":"camera-disabled"}"#)), .cameraDisabled)
    XCTAssertEqual(problem(reply(503)), .failed)
    XCTAssertEqual(problem(reply(200, "junk")), .failed)
    XCTAssertEqual(problem(.oversize), .failed)
  }

  func testAMissingPictureIsAProblemOfItsOwnAndLeavesNoAnswers() {
    guard case .failure(let found) = WatchReview.readFrame(reply(503)) else { return XCTFail("no frame") }
    XCTAssertEqual(found, .noPicture)
    guard case .failure(.unreachable) = WatchReview.readFrame(.unreachable) else { return XCTFail("the network is named") }
    let failed = WatchReview().failed(found)
    XCTAssertEqual(failed.screen, .problem(.noPicture))
    XCTAssertNil(failed.answering("correct"))
  }

  /// planning#1634: the picture is a camera's own frame and can take long; the question does not wait for it.
  func testTheQuestionIsThereBeforeItsPictureAndIsAnsweredOnlyWithIt() {
    let waiting = opened()
    XCTAssertEqual(waiting.screen, .question)
    XCTAssertEqual(waiting.picture, .loading)
    XCTAssertEqual(waiting.options, ready().options)
    XCTAssertFalse(waiting.canAnswer)
    XCTAssertNil(waiting.answering("correct"), "no answer about a picture nobody saw")
    XCTAssertEqual(waiting.choosingOther().screen, .question)
    XCTAssertTrue(waiting.pictureShown().canAnswer)
    XCTAssertNotNil(waiting.pictureShown().answering("correct"))
  }

  func testThePictureFailsInItsOwnPlaceAndIsAskedAgainAlone() {
    for problem in [WatchReview.Problem.unreachable, .noPicture, .failed] {
      let failed = opened().pictureFailed(problem)
      XCTAssertEqual(failed.screen, .question, "the question stays")
      XCTAssertEqual(failed.picture, .failed(problem))
      XCTAssertNil(failed.answering("correct"))
      XCTAssertNil(failed.reloading(), "the set is not asked again")
      XCTAssertEqual(failed.reloadingPicture(), opened())
    }
    XCTAssertNil(opened().reloadingPicture(), "it is on its way")
    XCTAssertNil(ready().reloadingPicture())
  }

  /// The hub judges the frame as it judges the set: a review that is over by now is over, with its reason.
  func testAPictureRefusedForGoodEndsTheReviewWithItsReason() {
    for problem in [WatchReview.Problem.expired, .credential, .noAccess, .cameraGone, .cameraDisabled, .unpaired] {
      XCTAssertEqual(opened().pictureFailed(problem).screen, .problem(problem))
    }
  }

  func testAnObjectAlreadyAnsweredIsReadWithoutThePicture() {
    let review = opened([box("b1", "person", answered: ReviewAnswered(answerID: "correct"))])
    XCTAssertEqual(review.screen, .done(saved: false))
  }

  /// The page can go away and come back while something loads: what was cut starts again, and only that.
  func testWhatIsStillToLoad() {
    XCTAssertEqual(WatchReview().missing, .set)
    XCTAssertEqual(opened().missing, .picture)
    XCTAssertNil(ready().missing)
    XCTAssertNil(opened().pictureFailed(.unreachable).missing, "a failure waits for its retry")
    XCTAssertNil(WatchReview().failed(.unreachable).missing)
  }

  func testTheFrameIsAskedAtTheWidthItIsDrawnAt() throws {
    let base = try XCTUnwrap(URL(string: "https://hub.example.test"))
    let credentials = ApiCredentials(endpoint: base, token: "t")
    let watch = try XCTUnwrap(ReviewClient.frameRequest(path: "\(reference)/frame", width: WatchReview.pictureSide, credentials: credentials))
    XCTAssertEqual(watch.url?.absoluteString, "https://hub.example.test/addon/pipeline-analytics/\(reference)/frame?w=1280")
    XCTAssertEqual(watch.value(forHTTPHeaderField: "Authorization"), "Bearer t")
    XCTAssertEqual(watch.httpMethod, "GET")
    // The phone draws the whole frame and asks as before.
    XCTAssertNil(ReviewClient.frameRequest(path: "\(reference)/frame", credentials: credentials)?.url?.query)
    let model = try source("Watch/WatchReviewModel.swift")
    XCTAssertTrue(model.contains("ReviewClient.frameRequest(path: framePath, width: WatchReview.pictureSide, credentials: $0)"))
    XCTAssertTrue(model.contains("ReviewPicture.decode(data, maxSide: WatchReview.pictureSide)"))
  }

  func testTheModelShowsTheSetBeforeItAsksForThePicture() throws {
    let model = try source("Watch/WatchReviewModel.swift")
    let order = try ["review = review.ready(set)", "ReviewClient.frameRequest(", "review = review.pictureShown()"]
      .map { try XCTUnwrap(model.range(of: $0), $0).lowerBound }
    XCTAssertEqual(order, order.sorted())
    XCTAssertTrue(model.contains("guard review.missing != nil, loading == nil"), "a load cut by the page going away starts again")
  }

  private func source(_ path: String) throws -> String {
    try String(
      contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent(path),
      encoding: .utf8)
  }

  func testOnlyAProblemThatMayPassOffersARetry() {
    let retried: [WatchReview.Problem] = [.unreachable, .noPicture, .failed]
    let final: [WatchReview.Problem] = [.expired, .credential, .noAccess, .cameraGone, .cameraDisabled, .unpaired, .nothing]
    for problem in retried { XCTAssertEqual(WatchReview().failed(problem).reloading()?.screen, .loading) }
    for problem in final { XCTAssertNil(WatchReview().failed(problem).reloading()) }
    XCTAssertNil(ready().reloading())
  }

  func testASetWithNoObjectSaysSo() {
    XCTAssertEqual(ready([], subject: nil).screen, .problem(.nothing))
  }

  // MARK: one object at a time

  func testTheNotifiedObjectComesFirst() {
    XCTAssertEqual(ready().box?.id, "b1")
    XCTAssertEqual(ready().position?.index, 1)
    XCTAssertEqual(ready().position?.count, 2)
    XCTAssertNil(ready([box("b1", "person")]).position, "one object needs no count")
  }

  func testTheAnswersAreInTheDrawnOrderWithTheObjectsBehindOneButton() {
    XCTAssertEqual(ready().options, [.answer("correct"), .answer("wrong"), .other, .answer("box-off"), .answer("later")])
    XCTAssertEqual(ready().objects, ["wrong-as:animal", "wrong-as:hovercraft"])
  }

  func testSomethingElseAsksWhichBeforeAnythingIsSent() {
    let asking = ready().choosingOther()
    XCTAssertEqual(asking.screen, .other)
    XCTAssertEqual(asking.leavingOther().screen, .question)
    XCTAssertEqual(asking.answering("wrong-as:animal")?.answers, [ReviewAnswerChoice(boxID: "b1", answerID: "wrong-as:animal")])
  }

  // MARK: labels

  private func labelled() -> ReviewBox {
    let plain = box("b1", "dog")
    return ReviewBox(
      id: "b1", className: "dog", score: 0.64, bbox: plain.bbox, answers: plain.answers,
      labels: [
        ReviewLabel(id: "wrong-as:person", className: "person", text: "Persona"),
        ReviewLabel(id: "correct", className: "dog", text: "Cane", isCurrent: true),
        ReviewLabel(id: "wrong-as:horse", className: "horse", text: "Cavallo", isOtherAnimal: true),
        ReviewLabel(id: "wrong-as:deer", className: "deer", text: "Cervo", isOtherAnimal: true),
        ReviewLabel(id: "wrong", className: "none", text: "Niente"),
      ])
  }

  func testLabelsAreListedInTheirOwnWordsWithTheOtherAnimalsBehindOneButton() {
    let review = ready([labelled()])
    XCTAssertEqual(review.options, [.answer("correct"), .answer("wrong-as:person"), .other, .answer("wrong"), .answer("box-off")])
    XCTAssertEqual(
      review.options.map { WatchReviewText.title(of: $0, box: labelled(), preferredLanguages: italian) },
      ["Cane", "Persona", "Altro animale", "Niente", "Box impreciso"])
    XCTAssertEqual(review.options.map { WatchReviewText.icon(of: $0, box: labelled()) }, ["dog", "user", "ellipsis", "ban", nil])
    XCTAssertEqual(review.objects.map { WatchReviewText.object($0, of: labelled(), preferredLanguages: italian) }, ["Cavallo", "Cervo"])
    XCTAssertEqual(WatchReviewText.objectsTitle(of: labelled(), preferredLanguages: italian), "Altro animale")
    XCTAssertEqual(WatchReviewText.objectsTitle(of: box("b", "person"), preferredLanguages: italian), "Che cos'è?")
  }

  func testATapOnALabelIsOneAnswerWithoutMarksAndIsReadBackInItsWord() throws {
    let other = ReviewBox(id: "b2", className: "dog", bbox: ReviewBBox(x: 0, y: 0, w: 1, h: 1), answers: [], labels: labelled().labels)
    let started = try XCTUnwrap(ready([labelled(), other]).choosingOther().answering("wrong-as:deer"))
    XCTAssertEqual(started.answers, [ReviewAnswerChoice(boxID: "b1", answerID: "wrong-as:deer")], "the other object is not confirmed with it")
    let saved = started.review.finishing(results("saved"))
    XCTAssertEqual(WatchReviewText.doneLine(saved, preferredLanguages: italian), "Cane · È: Cervo")
    XCTAssertEqual(try XCTUnwrap(ready([labelled()]).answering("correct")).answers, [ReviewAnswerChoice(boxID: "b1", answerID: "correct")])
  }

  func testAnAnswerThatAlsoCallsTheBoxImpreciseKeepsTheHubsWords() throws {
    let both = ReviewAnswered(answerID: "wrong-as:person", text: "Persona, riquadro impreciso", boxOff: true)
    let answered = ReviewBox(id: "b1", className: "dog", bbox: ReviewBBox(x: 0, y: 0, w: 1, h: 1), answers: [], labels: labelled().labels, answered: both)
    XCTAssertEqual(WatchReviewText.doneLine(ready([answered]), preferredLanguages: italian), "Cane · Persona, riquadro impreciso")
  }

  // MARK: sending

  func testATapSendsOnceAndNamesTheAnswerOnItsWay() throws {
    let sending = try sent()
    XCTAssertEqual(sending.sendingAnswer, "correct")
    XCTAssertNil(sending.answering("correct"))
    XCTAssertNil(sending.answering("wrong"))
    XCTAssertNil(sending.resending())
    XCTAssertEqual(sending.choosingOther().screen, .question)
  }

  func testSavedIsShownOnlyWhenTheHubSaidSo() throws {
    XCTAssertEqual(try sent().finishing(results("saved")).screen, .done(saved: true))
    for failure in [WatchReview.Reply.unreachable, reply(503), reply(200, "junk"), .oversize] {
      let after = try sent().finishing(failure)
      XCTAssertEqual(after.screen, .question)
      XCTAssertNotNil(after.trouble)
      XCTAssertEqual(after.resending()?.answers, [ReviewAnswerChoice(boxID: "b1", answerID: "correct")])
    }
    XCTAssertEqual(try sent().finishing(.unreachable).trouble, .unreachable)
    XCTAssertEqual(try sent().finishing(reply(503)).trouble, .notSent)
  }

  func testAFailedChoiceOfObjectComesBackToTheQuestionWithItsRetry() throws {
    let after = try sent(ready().choosingOther(), "wrong-as:animal").finishing(.unreachable)
    XCTAssertEqual(after.screen, .question)
    XCTAssertEqual(after.resending()?.answers.first?.answerID, "wrong-as:animal")
  }

  func testARefusedAnswerSaysWhyAndIsNotSaved() throws {
    let after = try sent().finishing(results("refused", more: #","text":"Too late for this one""#))
    XCTAssertEqual(after.screen, .question)
    XCTAssertEqual(after.trouble, .refused("Too late for this one"))
    XCTAssertEqual(try sent().finishing(reply(400)).trouble, .refused(nil))
    XCTAssertEqual(try sent().finishing(results("saved", box: "b0")).trouble, .refused(nil), "the hub said nothing of this object")
  }

  func testATroubleGoesWithTheNextTap() throws {
    let again = try XCTUnwrap(try sent().finishing(.unreachable).answering("wrong"))
    XCTAssertNil(again.review.trouble)
    XCTAssertEqual(again.answers, [ReviewAnswerChoice(boxID: "b1", answerID: "wrong")])
  }

  func testASendTheHubWillNeverTakeEndsTheReviewWithItsReason() throws {
    XCTAssertEqual(try sent().finishing(reply(404)).screen, .problem(.expired))
    XCTAssertEqual(try sent().finishing(reply(401, #"{"reason":"scope"}"#)).screen, .problem(.credential))
    XCTAssertEqual(try sent().finishing(reply(409, #"{"reason":"camera-gone"}"#)).screen, .problem(.cameraGone))
    XCTAssertEqual(try sent().finishing(.unpaired).screen, .problem(.unpaired))
  }

  func testSomebodyElsesAnswerIsShownAndNotAsSaved() throws {
    let after = try sent().finishing(results("already", more: #","answered":{"answerId":"wrong"}"#))
    XCTAssertEqual(after.screen, .done(saved: false))
    XCTAssertEqual(WatchReviewText.doneLine(after, preferredLanguages: italian), "Persona · Non c'è niente")
  }

  func testAnAnswerThatStandsButCannotBeReadIsStillSaidAndNotAskedAgain() throws {
    for more in ["", #","answered":null"#, #","answered":{"by":101}"#] {
      let after = try sent().finishing(results("already", more: more))
      XCTAssertEqual(after.screen, .done(saved: false), more)
      XCTAssertNil(after.trouble)
      XCTAssertEqual(WatchReviewText.doneLine(after, preferredLanguages: italian), "Persona", "the object alone")
      XCTAssertNil(after.answering("wrong"))
      XCTAssertEqual(after.nextBox?.id, "b0")
      let second = try sent(after.next()).finishing(results("saved", box: "b0"))
      XCTAssertNil(second.nextBox, "the first object is not offered again")
    }
  }

  // MARK: the credential plane

  func testARefusedReviewNeverUnpairsTheWatch() {
    for reason in ["scope", "revoked", "expired", nil] {
      XCTAssertEqual(WatchHubWire.bearerVerdict(status: 401, refusalReason: reason, plane: WatchReview.plane), .rejected)
    }
  }

  /// The model is not compiled here and the plane has a default that unpairs: a call that leaves it out builds and passes.
  func testEveryHubCallOfTheReviewNamesThatPlane() throws {
    let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
      .appendingPathComponent("Watch/WatchReviewModel.swift")
    let calls = try String(contentsOf: url, encoding: .utf8).components(separatedBy: ".authorized(").dropFirst()
    XCTAssertFalse(calls.isEmpty)
    for call in calls {
      XCTAssertTrue(call.prefix { $0 != "{" }.contains("plane: WatchReview.plane"), String(call.prefix(80)))
    }
  }

  // MARK: the next object

  func testTheNextObjectIsOfferedUntilNoneIsLeft() throws {
    let first = try sent().finishing(results("saved"))
    XCTAssertEqual(first.nextBox?.id, "b0")
    let second = first.next()
    XCTAssertEqual(second.screen, .question)
    XCTAssertEqual(second.position?.index, 2)
    let done = try sent(second, "wrong").finishing(results("saved", box: "b0"))
    XCTAssertEqual(done.screen, .done(saved: true))
    XCTAssertNil(done.nextBox)
  }

  func testASavedObjectGivesWayToTheNextAndAnyOtherAnswerStays() throws {
    let first = try sent().finishing(results("saved")).goingOn()
    XCTAssertEqual(first.screen, .question)
    XCTAssertEqual(first.box?.id, "b0")
    let last = try sent(first, "wrong").finishing(results("saved", box: "b0"))
    XCTAssertEqual(last.goingOn(), last)
    XCTAssertTrue(last.goingOn().isComplete)
    for stays in [results("already", more: #","answered":{"by":101}"#), results("refused"), .unreachable] {
      let after = try sent().finishing(stays)
      XCTAssertEqual(after.goingOn(), after, "there is something to read first")
    }
    let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
      .appendingPathComponent("Watch/WatchReviewModel.swift")
    let model = try String(contentsOf: url, encoding: .utf8)
    XCTAssertTrue(model.contains("saved = finished.screen == .done(saved: true)"), "the tap on the wrist is about this answer")
    XCTAssertTrue(model.contains("review = finished.goingOn()"))
  }

  func testTheReviewIsCompleteWhenTheLastAnswerIsSavedAndNothingIsLeftToAsk() throws {
    let one = [box("b1", "person")]
    XCTAssertTrue(try sent(ready(one)).finishing(results("saved")).isComplete)
    func already(_ answer: String) throws -> WatchReview {
      try sent(ready(one)).finishing(results("already", more: #","answered":{"answerId":"\#(answer)"}"#))
    }
    XCTAssertTrue(try already("correct").isComplete, "the same answer, sent again after a lost reply")
    XCTAssertFalse(try already("wrong").isComplete, "somebody else's answer stands: it is there to be read")
    XCTAssertEqual(try already("wrong").screen, .done(saved: false))
    XCTAssertFalse(try sent(ready(one)).finishing(results("already")).isComplete, "the hub did not say which")
    XCTAssertFalse(try sent(ready(one)).isComplete, "still on its way")
    for failed in [WatchReview.Reply.unreachable, reply(500), reply(404), results("refused")] {
      XCTAssertFalse(try sent(ready(one)).finishing(failed).isComplete)
    }
    let first = try sent().finishing(results("saved"))
    XCTAssertFalse(first.isComplete, "another object still waits for its answer")
    XCTAssertFalse(first.next().isComplete)
    XCTAssertTrue(try sent(first.next(), "wrong").finishing(results("saved", box: "b0")).isComplete)
    XCTAssertFalse(ready([box("b1", "person", answered: ReviewAnswered(answerID: "correct"))]).isComplete, "opened answered: it is read, not sent")
  }

  func testAnObjectAlreadyAnsweredWhenItOpensShowsItsAnswerAndTheNextOne() {
    let review = ready([box("b1", "person", answered: ReviewAnswered(answerID: "correct")), box("b2", "animal")])
    XCTAssertEqual(review.screen, .done(saved: false))
    XCTAssertEqual(review.nextBox?.id, "b2")
    XCTAssertNil(review.answering("wrong"))
  }

  // MARK: words

  func testTheWordsAreInTheReadersLanguage() throws {
    XCTAssertEqual(WatchReviewText.name(of: box("b", "person"), preferredLanguages: italian), "Persona")
    XCTAssertEqual(WatchReviewText.name(of: box("b", "person"), preferredLanguages: ["en"]), "Person")
    XCTAssertEqual(WatchReviewText.name(of: box("b", "person", label: "Alice"), preferredLanguages: italian), "Alice")
    XCTAssertEqual(WatchReviewText.name(of: box("b", "animal", label: "dog"), preferredLanguages: italian), "Cane", "as on the phone")
    XCTAssertEqual(WatchReviewText.name(of: box("b", "hovercraft"), preferredLanguages: italian), "hovercraft")
    let subject = box("b", "person")
    func answer(_ id: String) -> String { WatchReviewText.answer(id, of: subject, preferredLanguages: italian) }
    XCTAssertEqual(answer("correct"), "Corretto")
    XCTAssertEqual(answer("wrong"), "Non c'è niente")
    XCTAssertEqual(answer("box-off"), "Box impreciso")
    XCTAssertEqual(answer("later"), "Ask me later", "an answer this build does not know keeps the hub's words")
    XCTAssertEqual(answer("wrong-as:animal"), "È: Animale")
    XCTAssertEqual(WatchReviewText.object("wrong-as:animal", preferredLanguages: italian), "Animale")
    XCTAssertEqual(WatchReviewText.position(1, of: 2, preferredLanguages: italian), "1 di 2")
    XCTAssertEqual(WatchReviewText.next(box("b", "animal"), preferredLanguages: italian), "Prossimo: Animale")
  }

  func testThePictureThatIsAwaitedIsSaidInBothLanguages() {
    XCTAssertEqual(WatchReviewText.text(.pictureFirst, preferredLanguages: ["en"]), "You can answer once the picture is here")
    XCTAssertEqual(WatchReviewText.text(.pictureFirst, preferredLanguages: italian), "Puoi rispondere quando arriva l'immagine")
  }

  func testEveryProblemAndTroubleHasWordsInBothLanguages() {
    for language in ["en", "it"] {
      for problem in WatchReview.Problem.allCases {
        XCTAssertFalse(WatchReviewText.problem(problem, preferredLanguages: [language]).contains("watch."), "\(problem)")
      }
      for trouble in [WatchReview.Trouble.unreachable, .notSent, .refused(nil)] {
        let words = WatchReviewText.trouble(trouble, preferredLanguages: [language])
        XCTAssertFalse(words.contains("watch.") || words.contains("review."), words)
      }
    }
    XCTAssertEqual(WatchReviewText.trouble(.refused("Too late")), "Too late")
  }
}
