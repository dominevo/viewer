import XCTest

@testable import PushKitCore

final class LiveProtocolChoiceTests: XCTestCase {
  func testTheHubProtocolOnlyOnceTheAppSaidSo() throws {
    let name = "live-protocol-\(UUID().uuidString)"
    let defaults = try XCTUnwrap(UserDefaults(suiteName: name))
    defer { defaults.removePersistentDomain(forName: name) }
    let choice = LiveProtocolChoice(defaults: defaults)
    XCTAssertFalse(choice.isHub)
    XCTAssertTrue(choice.set("hub"))
    XCTAssertTrue(LiveProtocolChoice(defaults: defaults).isHub)
    XCTAssertFalse(choice.set("moonbeam"))
    XCTAssertTrue(choice.isHub)
    XCTAssertTrue(choice.set("webrtc"))
    XCTAssertFalse(choice.isHub)
  }
}
