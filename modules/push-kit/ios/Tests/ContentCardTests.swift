import XCTest

@testable import PushKitCore

/// The opened notification's card (planning#1818): the optional `summary` of a content, which trees get the host's inset,
/// and the height of a header that shares its card with the question.
final class ContentCardTests: XCTestCase {
  private func content(_ name: String, adding extra: [String: Any] = [:]) throws -> NotificationContent {
    var document = try XCTUnwrap(JSONSerialization.jsonObject(with: Fixtures.data("content/\(name).json")) as? [String: Any])
    for (key, value) in extra { document[key] = value }
    return try NotificationContentWire.decode(JSONSerialization.data(withJSONObject: document)).get()
  }

  // MARK: summary

  func testSummaryIsReadBesideTreeAndAsk() throws {
    let asked = try content("ask-word", adding: ["summary": "German · 12 words to review"])
    XCTAssertEqual(asked.summary, "German · 12 words to review")
    XCTAssertNotNil(asked.ask)
  }

  func testAbsentOrNotAStringIsNoSummaryAndRefusesNothing() throws {
    XCTAssertNil(try content("ask-word").summary)
    for odd: Any in [12, true, ["a"], ["t": "text"], NSNull(), "", "  \n "] {
      let read = try content("ask-word", adding: ["summary": odd])
      XCTAssertNil(read.summary, "\(odd)")
      XCTAssertNotNil(read.ask, "the rest of the content is read as before")
    }
  }

  func testTheOpenedHeaderSaysTheSummaryInPlaceOfTheBody() {
    XCTAssertEqual(ContentHandOver.openedText(body: "12 words. Do you remember «das Fenster»?", summary: "German · 12 words", leftOut: false), "German · 12 words")
    XCTAssertEqual(ContentHandOver.openedText(body: "the body", summary: nil, leftOut: false), "the body")
    XCTAssertEqual(ContentHandOver.openedText(body: "the body", summary: nil, leftOut: true), "", "a text the area repeats still leaves")
    XCTAssertEqual(ContentHandOver.openedText(body: "the body", summary: "the summary", leftOut: true), "the summary", "a summary is the hub's own header line")
  }

  // MARK: the inset of a tree

  func testATreeWithoutPaddingOfItsOwnGetsTheInsetOfTheQuestion() throws {
    XCTAssertEqual(try content("ask-word").cardInset, PanelMargins.side, "a bare column of texts")
    XCTAssertEqual(NotificationContent.hostInset, 14)
  }

  func testATreeThatPadsItselfIsNotPaddedTwice() throws {
    for padded in ["alarm-armed", "calendar-digest", "paged-two-lists"] {
      XCTAssertEqual(try content(padded).cardInset, 0, "\(padded): the root pads")
    }
    for flush in ["calendar-timed", "calendar-all-day", "calendar-timed-rtl"] {
      XCTAssertEqual(try content(flush).cardInset, 0, "\(flush): its colour bar touches the card's edge, its text column pads")
    }
  }

  // MARK: the joined card

  func testAJoinedHeaderAndQuestionHaveNoGapBetweenThem() {
    XCTAssertEqual(ContentSizing.totalHeight(parts: [60, nil, 300], joins: 1), 360 + 8)
    XCTAssertEqual(ContentSizing.totalHeight(parts: [60, nil, 300, 40], joins: 1), 400 + 8 + 8)
    XCTAssertEqual(ContentSizing.totalHeight(parts: [60, nil, 300]), 360 + 8 + 8, "apart, as before")
    XCTAssertEqual(ContentSizing.totalHeight(parts: [60], joins: 1), 60 + 8, "nothing to join: never under the parts")
    XCTAssertEqual(ContentSizing.totalHeight(parts: [60, nil, 300], joins: 1, flushEnd: true), 360, "the card ends the notification")
  }

  func testTheCardIsJoinedOnlyWhenNothingStandsBetweenHeaderAndQuestion() {
    XCTAssertTrue(ContentSizing.joinsHeader(ask: 240, between: [nil, nil, 0]))
    XCTAssertFalse(ContentSizing.joinsHeader(ask: 240, between: [200, nil]), "a picture between them")
    XCTAssertFalse(ContentSizing.joinsHeader(ask: 240, between: [nil, 64]), "an area between them")
    XCTAssertFalse(ContentSizing.joinsHeader(ask: 0, between: []), "no question")
  }
}

extension ContentCardTests {
  func testAnInsetAloneIsNeverACard() {
    XCTAssertEqual(NotificationContentLimits.inset(natural: 0, by: 14), 0, "a tree that draws nothing stays nothing")
    XCTAssertEqual(NotificationContentLimits.inset(natural: 40, by: 14), 68)
    XCTAssertEqual(NotificationContentLimits.inset(natural: 40, by: 0), 40)
    XCTAssertEqual(NotificationContentLimits.inset(natural: .infinity, by: 14), .infinity)
  }
}
