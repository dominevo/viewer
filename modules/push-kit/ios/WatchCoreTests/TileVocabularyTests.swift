import XCTest

@testable import PushKitCore
@testable import WatchCore

/// The closed lists of the hub tile wire are generated (planning#1414): the confirmation words a command and a tile carry, and
/// the glyph of the stop button, all come from `TileVocabulary` / `LevelActionIcons`, never from a spelling of their own.
final class TileVocabularyTests: XCTestCase {
  func testEveryConfirmationTheHubNamesHasACaseAndTheOtherWayRound() {
    let words = WatchTileConfirm.allCases.compactMap(\.word)
    XCTAssertEqual(Set(words), Set(TileVocabulary.confirms), "a word the hub adds needs a case, and a case needs a word")
    XCTAssertEqual(words.count, TileVocabulary.confirms.count)
    XCTAssertNil(WatchTileConfirm.other.word, "a confirmation this build does not know has no word")
  }

  func testEachWordDecodesToItsCaseAndAnUnknownOneStillAsks() {
    for word in TileVocabulary.confirms {
      let decoded = WatchTileConfirm.decode(word)
      XCTAssertNotNil(decoded)
      XCTAssertNotEqual(decoded, .other, word)
      XCTAssertEqual(decoded?.word, word)
    }
    XCTAssertEqual(WatchTileConfirm.decode("future-word"), .other)
    XCTAssertNil(WatchTileConfirm.decode(nil))
  }

  func testTheDeepLinkAsksOnExactlyTheHubsWords() {
    XCTAssertEqual(WidgetDeepLink.confirmWords, ["unlock", "disarm", "garage-open", "garage-close", "siren"])
    XCTAssertEqual(WidgetDeepLink.confirmWords, Set(TileVocabulary.confirms))
  }

  func testTheToggleActionsAreOnesTheHubKnows() {
    XCTAssertTrue(TileVocabulary.actionIds.contains("turnOn"))
    XCTAssertTrue(TileVocabulary.actionIds.contains("turnOff"))
    XCTAssertTrue(TileVocabulary.actionIds.contains("stop"))
  }

  func testTheStopButtonWearsTheHubsStopGlyph() {
    XCTAssertEqual(LevelActionIcons.key("stop"), "square")
  }
}
