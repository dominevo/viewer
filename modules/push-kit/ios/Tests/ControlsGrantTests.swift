import XCTest

@testable import PushKitCore

final class ControlsGrantTests: XCTestCase {
  private let ref = "dlv_AbCdEfGhIjKlMnOpQrStUv"
  private lazy var path = "controls/\(ref)"

  private func parse(_ attachments: [String]) throws -> PushPayload {
    try PushPayload.parse(userInfo: ["att": attachments, "tit": "Door"]) { _ in Data() }
  }

  // MARK: parse

  func testParsesTheReferenceNextToTheLiveOneAndTakesNoMediaSlot() throws {
    let payload = try parse(["IMAGE:artifact:art_still", "LIVE_GRANT:live/dlv_AbCdEfGhIjKlMnOpQrStUv", "CONTROLS_GRANT:\(path)"])
    XCTAssertEqual(payload.controlsGrantPath, path)
    XCTAssertEqual(payload.liveGrantPath, "live/dlv_AbCdEfGhIjKlMnOpQrStUv")
    XCTAssertNil(AttachmentPolicy.byteCap(mediaType: "CONTROLS_GRANT"))
    let parsed = MediaHandOver.parse(for: payload)
    XCTAssertEqual(parsed.items.count, 1)
    XCTAssertTrue(parsed.drops.isEmpty)
    XCTAssertTrue(AttachmentPlan.candidates(from: payload.attachments).allSatisfy { $0.mediaType == "IMAGE" })
  }

  func testOnlyAControlsCameraDeliveryPathIsAReference() throws {
    for bad in [
      "live/\(ref)", "controls", "controls/7", "controls/7/\(ref)", "controls/rule-1:trk-1:tgt-1", "controls/\(ref)/extra",
      "/controls/\(ref)", "controls/../\(ref)", "controls/\(ref)?x=1", "controls/dlv_short", "https://h/x",
    ] {
      XCTAssertNil(try parse(["CONTROLS_GRANT:\(bad)"]).controlsGrantPath, bad)
    }
  }

  func testAControlsReferenceAloneKeepsTheExtensionCategory() throws {
    XCTAssertTrue(ExtensionCategory.neededByPayload(try parse(["CONTROLS_GRANT:\(path)"]), hasButtons: false))
    XCTAssertFalse(ExtensionCategory.neededByPayload(try parse(["CONTROLS_GRANT:controls/7/\(ref)"]), hasButtons: false))
  }

  func testHandOverRoundTrip() throws {
    XCTAssertEqual(ControlsHandOver.userInfoValue(for: try parse(["CONTROLS_GRANT:\(path)"])), path)
    XCTAssertEqual(ControlsHandOver.path(fromUserInfo: [PushKitUserInfo.controlsGrantPath: path]), path)
    XCTAssertNil(ControlsHandOver.path(fromUserInfo: [PushKitUserInfo.controlsGrantPath: "live/dlv_AbCdEfGhIjKlMnOpQrStUv"]))
    XCTAssertNil(ControlsHandOver.path(fromUserInfo: [:]))
  }
}
