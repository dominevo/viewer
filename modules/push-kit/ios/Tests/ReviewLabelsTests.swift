import XCTest

@testable import PushKitCore

/// The labels of a review box (planning#1499): what the hub lists, what the panel shows and what goes back.
enum LabelFixtures {
  static let person = ReviewLabel(id: "wrong-as:person", className: "person", text: "Persona")
  static let vehicle = ReviewLabel(id: "wrong-as:vehicle", className: "vehicle", text: "Veicolo")
  static let dog = ReviewLabel(id: "correct", className: "dog", text: "Cane", isCurrent: true)
  static let cat = ReviewLabel(id: "wrong-as:cat", className: "cat", text: "Gatto")
  static let horse = ReviewLabel(id: "wrong-as:horse", className: "horse", text: "Cavallo", isOtherAnimal: true)
  static let deer = ReviewLabel(id: "wrong-as:deer", className: "deer", text: "Cervo", isOtherAnimal: true)
  static let nothing = ReviewLabel(id: "wrong", className: "none", text: "Niente")
  static let all = [person, vehicle, dog, cat, horse, deer, nothing]

  static func box(_ id: String, labels: [ReviewLabel] = all, answered: ReviewAnswered? = nil) -> ReviewBox {
    ReviewBox(
      id: id, className: "dog", score: 0.64, bbox: ReviewBBox(x: 0.1, y: 0.1, w: 0.2, h: 0.3),
      answers: [ReviewAnswerOption(id: "correct", text: "Corretto"), ReviewAnswerOption(id: "wrong", text: "Sbagliato"), ReviewAnswerOption(id: "box-off", text: "Box impreciso")],
      labels: labels, answered: answered)
  }

  static func state(_ boxes: [ReviewBox] = [box("b1"), box("b2")]) -> ReviewState {
    ReviewState(review: ReviewFixtures.set(boxes, subject: boxes[0].id))
  }
}

final class ReviewLabelDecodeTests: XCTestCase {
  private func box(_ labels: String?, answers: String = #"[{"id":"correct","text":"Corretto"}]"#, more: String = "") throws -> ReviewBox? {
    let member = labels.map { #","labels":\#($0)"# } ?? ""
    let json =
      #"{"v":1,"frame":{"path":"\#(ReviewFixtures.path)/frame","width":10,"height":10},"boxes":[{"id":"a","class":"dog","#
      + #""bbox":{"x":0,"y":0,"w":0.1,"h":0.1},"answers":\#(answers)\#(member)\#(more)}]}"#
    return try XCTUnwrap(ReviewSetDecoder.decode(Data(json.utf8), reference: ReviewFixtures.path)).boxes.first
  }

  private let contract = #"""
    [{"id":"wrong-as:person","class":"person","text":"Persona"},{"id":"correct","class":"dog","text":"Cane","current":true},
     {"id":"wrong-as:horse","class":"horse","text":"Cavallo","group":"animal"},
     {"id":"wrong-as:animal","class":"animal","text":"Un altro","group":"animal"},{"id":"wrong","class":"none","text":"Niente"}]
    """#

  func testTheContractsListIsReadInTheHubsOrder() throws {
    let box = try XCTUnwrap(try box(contract))
    XCTAssertEqual(box.labels.map(\.id), ["wrong-as:person", "correct", "wrong-as:horse", "wrong-as:animal", "wrong"])
    XCTAssertEqual(box.currentLabel, LabelFixtures.dog)
    XCTAssertEqual(box.otherAnimals.map(\.text), ["Cavallo", "Un altro"])
    XCTAssertEqual(box.answers.map(\.id), ["correct"], "the answers stay as they are")
  }

  func testAnOlderHubSendsNone() throws {
    XCTAssertEqual(try box(nil)?.labels, [])
    XCTAssertEqual(try box(nil)?.hasLabels, false)
  }

  func testAListThatNamesNoCurrentLabelOrTwoIsNotUsedAndTheAnswersStay() throws {
    for labels in [
      #"[{"id":"wrong-as:cat","class":"cat","text":"Gatto"}]"#,
      #"[{"id":"correct","class":"dog","text":"Cane","current":true},{"id":"x","class":"cat","text":"Gatto","current":true}]"#,
      #"[{"id":"wrong-as:cat","class":"cat","text":"Gatto","current":true}]"#, "7", "{}", "[]",
    ] {
      let box = try XCTUnwrap(try box(labels), labels)
      XCTAssertEqual(box.labels, [], labels)
      XCTAssertEqual(box.answers.count, 1, labels)
    }
  }

  func testABadEntryIsDroppedAloneAndARepeatedIDCountsOnce() throws {
    let labels = #"["junk",{"id":"x"},{"id":"correct","text":"Cane","current":true},{"id":"wrong","class":"none","text":"Niente"},{"id":"wrong","class":"cat","text":"Due"}]"#
    XCTAssertEqual(try box(labels)?.labels.map(\.text), ["Cane", "Niente"])
  }

  func testTheCurrentLabelIsNeverBehindTheOtherAnimals() throws {
    let box = try box(#"[{"id":"correct","class":"horse","text":"Cavallo","current":true,"group":"animal"}]"#)
    XCTAssertEqual(box?.otherAnimals, [])
    XCTAssertEqual(box?.firstLabels.count, 1)
  }

  func testLabelsAloneMakeABox() throws {
    XCTAssertNotNil(try box(contract, answers: "[]"))
    XCTAssertNil(try box(nil, answers: "[]"))
  }

  func testAnAnswerSaysThatTheBoxWasImprecise() throws {
    let answered = #","answered":{"answerId":"wrong-as:cat","text":"Gatto, riquadro impreciso","boxOff":true}"#
    XCTAssertEqual(
      try box(contract, more: answered)?.answered, ReviewAnswered(answerID: "wrong-as:cat", text: "Gatto, riquadro impreciso", boxOff: true))
    let results = ReviewClient.parseResults(Data(#"{"results":[{"boxId":"a","status":"already","answered":{"answerId":"correct","boxOff":true}}]}"#.utf8))
    XCTAssertEqual(results?.first?.result, .already(ReviewAnswered(answerID: "correct", boxOff: true)))
  }
}

final class ReviewLabelGridTests: XCTestCase {
  private func grid(_ state: ReviewState) throws -> ReviewLabelGrid { try XCTUnwrap(state.labelGrid(preferredLanguages: ["it"])) }

  func testTheCurrentLabelIsChosenFromTheStartAndTheAnimalsAreBehindOneEntryInTheirPlace() throws {
    let grid = try grid(LabelFixtures.state())
    XCTAssertEqual(grid.heading, "Che cos'è?")
    XCTAssertEqual(grid.tiles.map(\.text), ["Persona", "Veicolo", "Cane", "Gatto", "Altro animale", "Niente"])
    XCTAssertEqual(grid.tiles.map(\.icon), ["user", "car", "dog", "cat", "ellipsis", "ban"])
    XCTAssertEqual(grid.tiles.map(\.isSelected), [false, false, true, false, false, false])
    XCTAssertFalse(grid.showsOtherAnimals)
    XCTAssertEqual(grid.boxOff, false)
  }

  func testAnotherAnimalOpensItsNamesAndGoesBackWithTheChoiceStillMarked() throws {
    let open = LabelFixtures.state().revealingMore()
    XCTAssertEqual(try grid(open).heading, "Altro animale")
    XCTAssertEqual(try grid(open).tiles.map(\.text), ["Cavallo", "Cervo"])
    XCTAssertEqual(try grid(open).tiles.map(\.icon), [nil, nil], "words alone")
    XCTAssertEqual(try grid(open).tiles.map(\.isSelected), [false, false])
    XCTAssertTrue(try grid(open).showsOtherAnimals)
    let deer = open.choosing("wrong-as:deer")
    XCTAssertEqual(try grid(deer).tiles.map(\.isSelected), [false, true])
    XCTAssertEqual(try grid(deer.hidingMore()).tiles.filter(\.isSelected).map(\.text), ["Altro animale"])
  }

  func testEveryIconIsInTheCatalogAndAnUnknownClassGetsTheNeutralOne() {
    for name in ["person", "vehicle", "car", "truck", "bus", "motorcycle", "airplane", "boat", "train", "package", "animal", "dog", "cat", "bird", "horse", "squirrel", "none"] {
      let key = ReviewLabelIcon.key(forClass: name)
      XCTAssertNotNil(CatalogIcons.path(for: key), name)
      XCTAssertNotEqual(key, ControlIcon.neutralKey, name)
    }
    for key in [ReviewLabelIcon.otherAnimal, ReviewLabelIcon.boxOff, ReviewLabelIcon.back] { XCTAssertNotNil(CatalogIcons.path(for: key), key) }
    XCTAssertEqual(ReviewLabelIcon.key(forClass: "hovercraft"), ControlIcon.neutralKey)
  }

  func testAnAnsweredBoxAndOneWithoutLabelsHaveNoGrid() {
    XCTAssertNil(LabelFixtures.state([LabelFixtures.box("b1", answered: ReviewAnswered(answerID: "correct"))]).labelGrid())
    XCTAssertNil(LabelFixtures.state([ReviewFixtures.box("b1")]).labelGrid())
  }

  // MARK: the objects

  func testAnObjectSaysWhatItIsAndAfterAChangeWhatItWas() {
    let state = LabelFixtures.state().choosing("wrong-as:cat")
    let cells = state.cells(preferredLanguages: ["it"])
    XCTAssertEqual(cells.map(\.title), ["Gatto", "Cane"])
    XCTAssertEqual(cells.map(\.icon), ["cat", "dog"])
    XCTAssertEqual(cells[0].detail, ReviewCell.Detail(text: "era Cane", tone: .corrected))
    XCTAssertEqual(cells[1].detail, ReviewCell.Detail(text: "64%", tone: .settled))
    XCTAssertEqual(state.choosing("correct").cells(preferredLanguages: ["it"])[0].detail, cells[1].detail, "back to what it was")
    XCTAssertEqual(LabelFixtures.state().choosing("wrong-as:deer").cells()[0].icon, "ellipsis")
  }

  func testAnImpreciseBoxIsReadOnItsObject() {
    let state = LabelFixtures.state().markingBoxOff(true)
    XCTAssertEqual(state.cells(preferredLanguages: ["it"])[0].detail, ReviewCell.Detail(text: "Riquadro impreciso", tone: .corrected))
    XCTAssertEqual(state.choosing("wrong-as:cat").cells(preferredLanguages: ["it"])[0].detail?.text, "era Cane")
  }

  func testAnAnsweredObjectAndOneWithoutLabelsStayAsTheyWere() {
    let boxes = [LabelFixtures.box("b1", answered: ReviewAnswered(answerID: "correct")), ReviewFixtures.box("b2")]
    let cells = LabelFixtures.state(boxes).cells(preferredLanguages: ["it"])
    XCTAssertEqual(cells.map(\.title), ["Cane 64%", "Persona 87%"])
    XCTAssertEqual(cells.map(\.icon), [nil, nil])
    XCTAssertEqual(cells.map(\.detail), [ReviewCell.Detail(text: "Risposto: Corretto", tone: .settled), nil])
  }

  // MARK: Send

  func testSendSaysHowManyAreConfirmedAndCorrected() {
    XCTAssertEqual(LabelFixtures.state().sendAction, .confirm(corrections: 0, confirmed: 2))
    XCTAssertEqual(LabelFixtures.state().choosing("wrong-as:cat").sendAction, .confirm(corrections: 1, confirmed: 1))
    XCTAssertEqual(LabelFixtures.state().markingBoxOff(true).sendAction, .confirm(corrections: 1, confirmed: 1))
    let mixed = LabelFixtures.state([LabelFixtures.box("b1"), ReviewFixtures.box("b2")]).selecting("b2").choosing("wrong")
    XCTAssertEqual(mixed.sendAction, .send(count: 2), "an answer without labels among them")
  }

  func testTheWordsOfSendAreRightInSingularAndPlural() {
    func words(_ corrections: Int, _ confirmed: Int, _ language: String) -> String {
      ReviewText.confirmTitle(corrections: corrections, confirmed: confirmed, preferredLanguages: [language])
    }
    XCTAssertEqual(words(0, 1, "it"), "Conferma 1 oggetto")
    XCTAssertEqual(words(0, 2, "it"), "Conferma 2 oggetti")
    XCTAssertEqual(words(1, 0, "it"), "Salva 1 correzione")
    XCTAssertEqual(words(3, 0, "it"), "Salva 3 correzioni")
    XCTAssertEqual(words(1, 1, "it"), "Salva 1 correzione e conferma 1")
    XCTAssertEqual(words(2, 3, "it"), "Salva 2 correzioni e conferma 3")
    XCTAssertEqual(words(0, 1, "en"), "Confirm 1 object")
    XCTAssertEqual(words(0, 2, "en"), "Confirm 2 objects")
    XCTAssertEqual(words(1, 1, "en"), "Save 1 correction and confirm 1")
    XCTAssertEqual(words(2, 0, "en"), "Save 2 corrections")
  }
}

final class ReviewLabelSendTests: XCTestCase {
  private func body(_ answers: [ReviewAnswerChoice]) throws -> String {
    let credentials = ApiCredentials(endpoint: try XCTUnwrap(URL(string: "https://hub.example.com")), token: "T")
    let post = try XCTUnwrap(ReviewClient.submitRequest(path: ReviewFixtures.path, answers: answers, credentials: credentials))
    return String(decoding: post.httpBody ?? Data(), as: UTF8.self)
  }

  func testEveryObjectGoesAndTheOnesNobodyTouchedSaySo() throws {
    let state = LabelFixtures.state().choosing("wrong-as:cat")
    XCTAssertEqual(
      try body(state.sendable),
      #"{"answers":[{"answerId":"wrong-as:cat","boxId":"b1"},{"answerId":"correct","boxId":"b2","untouched":true}]}"#)
  }

  func testTappingTheCurrentLabelOnPurposeIsAnAnswer() {
    XCTAssertEqual(LabelFixtures.state().choosing("correct").sendable[0], ReviewAnswerChoice(boxID: "b1", answerID: "correct"))
    let there = LabelFixtures.state().choosing("wrong-as:cat").choosing("correct")
    XCTAssertFalse(there.sendable[0].untouched, "tapped and put back")
    XCTAssertEqual(LabelFixtures.state().choosing("correct").choosing("correct").sendable[0].untouched, false, "a second tap takes nothing back")
  }

  func testLookingAtTheOtherAnimalsOrAtAnObjectTouchesNothing() {
    XCTAssertEqual(LabelFixtures.state().revealingMore().hidingMore().selecting("b2").sendable.map(\.untouched), [true, true])
  }

  func testAnImpreciseBoxGoesBesideTheLabelAndIsNotUntouched() throws {
    let off = LabelFixtures.state([LabelFixtures.box("b1")]).markingBoxOff(true)
    XCTAssertEqual(try body(off.sendable), #"{"answers":[{"answerId":"correct","boxId":"b1","boxOff":true}]}"#)
    XCTAssertEqual(off.choosing("wrong-as:deer").sendable, [ReviewAnswerChoice(boxID: "b1", answerID: "wrong-as:deer", boxOff: true)])
    XCTAssertEqual(off.markingBoxOff(false).sendable, [ReviewAnswerChoice(boxID: "b1", answerID: "correct", untouched: true)])
  }

  func testNothingHasNoBoxToCallImprecise() throws {
    let nothing = LabelFixtures.state().markingBoxOff(true).choosing("wrong")
    XCTAssertEqual(nothing.sendable[0], ReviewAnswerChoice(boxID: "b1", answerID: "wrong"))
    XCTAssertNil(try XCTUnwrap(nothing.labelGrid()).boxOff)
    XCTAssertEqual(nothing.markingBoxOff(true), nothing)
  }

  func testABoxWithoutLabelsIsAnsweredAsBefore() throws {
    let state = LabelFixtures.state([ReviewFixtures.box("b1"), ReviewFixtures.box("b2")])
    XCTAssertEqual(state.sendable, [])
    XCTAssertEqual(state.markingBoxOff(true), state)
    XCTAssertEqual(try body(state.choosing("correct").sendable), #"{"answers":[{"answerId":"correct","boxId":"b1"}]}"#)
    XCTAssertEqual(state.choosing("correct").choosing("correct").sendable, [], "tapping it again takes it back")
  }

  func testWhileSendingNothingChanges() throws {
    let sending = try XCTUnwrap(LabelFixtures.state().beginningSend()).state
    XCTAssertEqual(sending.choosing("wrong-as:cat"), sending)
    XCTAssertEqual(sending.markingBoxOff(true), sending)
  }

  func testAFullSaveIsCompleteAlsoWhenTheHubNamesAnImpreciseBoxItsOwnWay() throws {
    let started = try XCTUnwrap(LabelFixtures.state([LabelFixtures.box("b1")]).markingBoxOff(true).beginningSend()).state
    func after(_ found: ReviewAnswered) -> Bool {
      started.finishing(.results([ReviewResultEntry(boxID: "b1", result: .already(found))])).fullySaved
    }
    XCTAssertTrue(after(ReviewAnswered(answerID: "correct", boxOff: true)))
    XCTAssertTrue(after(ReviewAnswered(answerID: "box-off")))
    XCTAssertFalse(after(ReviewAnswered(answerID: "correct")), "somebody else said the box is right")
  }

  func testARefusedLabelKeepsItsChoiceForTheRetryAndANewOneClearsTheRefusal() throws {
    let started = try XCTUnwrap(LabelFixtures.state().choosing("wrong-as:cat").beginningSend()).state
    let after = started.finishing(
      .results([ReviewResultEntry(boxID: "b1", result: .refused(text: "No")), ReviewResultEntry(boxID: "b2", result: .saved)]))
    XCTAssertEqual(after.sendAction, .retry)
    XCTAssertEqual(after.sendable.map(\.answerID), ["wrong-as:cat"])
    XCTAssertNil(after.markingBoxOff(true).results["b1"])
  }

  func testASavedImpreciseBoxIsReadAsOneWhileAnotherObjectWasRefused() throws {
    func saved(_ change: (ReviewState) -> ReviewState) throws -> ReviewState {
      try XCTUnwrap(change(LabelFixtures.state()).beginningSend()).state.finishing(
        .results([ReviewResultEntry(boxID: "b1", result: .saved), ReviewResultEntry(boxID: "b2", result: .refused(text: "No"))]))
    }
    let confirmed = try saved { $0.markingBoxOff(true) }
    XCTAssertEqual(confirmed.answered("b1", preferredLanguages: ["it"]), ReviewAnswered(answerID: "correct", text: "Box impreciso", boxOff: true))
    let corrected = try saved { $0.choosing("wrong-as:cat").markingBoxOff(true) }
    XCTAssertEqual(
      corrected.answered("b1", preferredLanguages: ["it"]), ReviewAnswered(answerID: "wrong-as:cat", text: "Gatto, Box impreciso", boxOff: true))
    XCTAssertEqual(try saved { $0 }.answered("b1")?.boxOff, false)
  }

  // MARK: one tap (the watch)

  func testOneTapSendsThatBoxAloneWithNoMarks() throws {
    XCTAssertEqual(LabelFixtures.state().answering("correct")?.answers, [ReviewAnswerChoice(boxID: "b1", answerID: "correct")])
    XCTAssertEqual(LabelFixtures.state().answering("wrong-as:deer")?.answers, [ReviewAnswerChoice(boxID: "b1", answerID: "wrong-as:deer")])
    XCTAssertEqual(LabelFixtures.state().answering("box-off")?.answers, [ReviewAnswerChoice(boxID: "b1", answerID: "box-off")])
    XCTAssertNil(LabelFixtures.state().answering("not-listed"))
  }
}

final class ReviewLabelLayoutTests: XCTestCase {
  func testTheTilesFillTheMarginsInEqualCellsCloseToTheirHeading() {
    let placed = ReviewPanelLayout.place([.heading(height: 16), .tiles(heights: [50, 70, 50, 50, 50], minimum: 60, columns: 4)], width: 361).frames
    let (heading, tiles) = (placed[0][0], placed[1])
    XCTAssertEqual(tiles[0].x, PanelMargins.side)
    XCTAssertEqual(tiles[3].x + tiles[3].width, 361 - PanelMargins.side, accuracy: 0.001)
    XCTAssertTrue(tiles.allSatisfy { $0.height == 70 && abs($0.width - tiles[0].width) < 0.001 })
    XCTAssertEqual(tiles[4].x, tiles[0].x)
    XCTAssertEqual(tiles[4].y - tiles[0].y, 70 + ReviewPanelLayout.tileGap)
    XCTAssertEqual(tiles[0].y - heading.y - heading.height, ReviewPanelLayout.tileGap)
  }

  func testLargerWordsTakeFewerTilesInARow() {
    let four = ReviewPanelLayout.tileWidth(columns: 4, width: 361) - 2 * ReviewPanelLayout.tileInset
    XCTAssertEqual(ReviewPanelLayout.tileColumns(widestWord: four, width: 361), 4)
    XCTAssertEqual(ReviewPanelLayout.tileColumns(widestWord: four + 1, width: 361), 3)
    XCTAssertEqual(ReviewPanelLayout.tileColumns(widestWord: 140, width: 361), 2)
    XCTAssertEqual(ReviewPanelLayout.tileColumns(widestWord: 400, width: 361), 1)
  }
}
