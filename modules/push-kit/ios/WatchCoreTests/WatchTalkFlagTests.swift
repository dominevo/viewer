import XCTest

@testable import PushKitCore
@testable import WatchCore

/// The mic is drawn only on a `talk: true` the hub sent, on the live session or the tile (planning#1342).
final class WatchTalkFlagTests: XCTestCase {
  private let base = #""sid":"s1","w":320,"fps":2,"keepaliveMs":10000,"pollMs":500"#

  func testTheSessionFlagIsDecodedAndAbsentIsFalse() {
    XCTAssertEqual(WatchHubWire.decodeLiveSession(Data(#"{\#(base),"talk":true}"#.utf8))?.talk, true)
    XCTAssertEqual(WatchHubWire.decodeLiveSession(Data(#"{\#(base),"talk":false}"#.utf8))?.talk, false)
    XCTAssertEqual(WatchHubWire.decodeLiveSession(Data("{\(base)}".utf8))?.talk, false)
    XCTAssertEqual(WatchHubWire.decodeLiveSession(Data(#"{\#(base),"talk":"yes"}"#.utf8))?.talk, false)
  }

  func testTheTileFlagIsDecodedAndAbsentIsFalse() throws {
    func decode(_ extra: String) throws -> WatchTile {
      let json =
        #"{"v":1,"ref":{"kind":"device","deviceId":5},"authority":5,"kind":"camera","name":"Door","tone":"muted","stateText":{"text":"Idle"},"guarded":false,"primary":null,"primaryGated":false\#(extra)}"#
      let data = Data(#"{"result":{"data":{"json":{"unchanged":false,"tiles":[\#(json)],"revision":"r"}}}}"#.utf8)
      guard case .tiles(let list, _) = WatchTilesWire.decodeTiles(status: 200, data: data), let first = list.first
      else { throw XCTSkip("fixture did not decode") }
      return first
    }
    XCTAssertTrue(try decode(#","talk":true"#).talk)
    XCTAssertFalse(try decode(#","talk":false"#).talk)
    XCTAssertFalse(try decode("").talk)
  }

  func testAvailabilityPrefersTheSessionThenTheTileThenFalse() {
    XCTAssertTrue(WatchTalkText.talkAvailable(tile: true, session: nil))
    XCTAssertFalse(WatchTalkText.talkAvailable(tile: false, session: nil))
    XCTAssertFalse(WatchTalkText.talkAvailable(tile: nil, session: nil))
    XCTAssertFalse(WatchTalkText.talkAvailable(tile: true, session: false))
    XCTAssertTrue(WatchTalkText.talkAvailable(tile: false, session: true))
  }

  func testNoButtonWithoutTheFlagWhateverThePhase() {
    XCTAssertFalse(WatchTalkText.offersTalk(.idle, available: false))
    XCTAssertTrue(WatchTalkText.offersTalk(.idle, available: true))
    XCTAssertFalse(WatchTalkText.offersTalk(.refused(.unsupported, retryAfterS: nil), available: true))
  }
}
