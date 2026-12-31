import XCTest

@testable import DominevoMediaDeviceCore

final class BrightnessHoldTests: XCTestCase {
  func testTheLevelBeforeTheFirstSetIsTheOneGivenBack() {
    var hold = BrightnessHold()
    XCTAssertEqual(hold.set(0.8, current: 0.3, active: true), .apply(0.8))
    // A second player: the screen is at the first one's level now.
    XCTAssertEqual(hold.set(0.1, current: 0.8, active: true), .apply(0.1))
    XCTAssertEqual(hold.restore(), 0.3)
  }

  func testRestoreHappensOnce() {
    var hold = BrightnessHold()
    XCTAssertNil(hold.restore())
    _ = hold.set(0.8, current: 0.3, active: true)
    XCTAssertEqual(hold.restore(), 0.3)
    XCTAssertNil(hold.restore())
  }

  func testAfterARestoreTheNextSetRemembersAfresh() {
    var hold = BrightnessHold()
    _ = hold.set(0.8, current: 0.3, active: true)
    _ = hold.restore()
    _ = hold.set(0.9, current: 0.5, active: true)
    XCTAssertEqual(hold.restore(), 0.5)
  }

  func testASetWhileNotActiveIsIgnoredAndRemembersNothing() {
    var hold = BrightnessHold()
    XCTAssertEqual(hold.set(0.8, current: 0.3, active: false), .ignore)
    XCTAssertNil(hold.restore())
  }

  func testTheValueIsClampedAndNotANumberIsRefused() {
    var hold = BrightnessHold()
    XCTAssertEqual(hold.set(.nan, current: 0.3, active: true), .refuse)
    XCTAssertNil(hold.restore())
    XCTAssertEqual(hold.set(1.7, current: 0.3, active: true), .apply(1))
    XCTAssertEqual(hold.set(-2, current: 1, active: true), .apply(0))
    XCTAssertEqual(hold.set(.infinity, current: 0, active: true), .apply(1))
  }
}

final class OutputRulesTests: XCTestCase {
  private let speaker = AudioOutput(port: .builtInSpeaker, uid: "Speaker")
  private let receiver = AudioOutput(port: .builtInReceiver, uid: "Built-In Receiver")
  private let jack = AudioOutput(port: .headphones, uid: "Wired Headphones")
  private let music = AudioOutput(port: .bluetoothA2DP, uid: "00:11:22:33:44:55-tacl")
  private let call = AudioOutput(port: .bluetoothHFP, uid: "00:11:22:33:44:55-tsco")

  func testKinds() {
    XCTAssertEqual(OutputPort.headphones.kind, .wired)
    XCTAssertEqual(OutputPort.lineOut.kind, .wired)
    XCTAssertEqual(OutputPort.usbAudio.kind, .wired)
    XCTAssertEqual(OutputPort.bluetoothA2DP.kind, .bluetooth)
    XCTAssertEqual(OutputPort.bluetoothHFP.kind, .bluetooth)
    XCTAssertEqual(OutputPort.bluetoothLE.kind, .bluetooth)
    XCTAssertEqual(OutputPort.other.kind, .other)
    XCTAssertNil(OutputPort.builtInSpeaker.kind)
    XCTAssertNil(OutputPort.builtInReceiver.kind)
  }

  func testANewOutputAppears() {
    XCTAssertEqual(
      outputChanges(reason: .newDevice, previous: [speaker], current: [jack]), [OutputChange(connected: true, kind: .wired)])
  }

  func testOneHeadsetUnderTwoProfilesIsOneOutput() {
    XCTAssertEqual(outputChanges(reason: .newDevice, previous: [music], current: [call]), [])
    XCTAssertEqual(outputChanges(reason: .oldDeviceGone, previous: [music], current: [call]), [])
    XCTAssertEqual(
      outputChanges(reason: .newDevice, previous: [speaker], current: [music, call]),
      [OutputChange(connected: true, kind: .bluetooth)])
  }

  func testTheSameOutputAnnouncedAgainIsNotRepeated() {
    XCTAssertEqual(outputChanges(reason: .newDevice, previous: [jack], current: [jack]), [])
  }

  func testTheReceiverAndTheSpeakerAreNeverAnOutputThatAppearedOrLeft() {
    XCTAssertEqual(outputChanges(reason: .newDevice, previous: [receiver], current: [speaker]), [])
    XCTAssertEqual(outputChanges(reason: .oldDeviceGone, previous: [speaker], current: [receiver]), [])
  }

  func testTheOneInUseGoingAwayIsSaidOnceWithItsKind() {
    XCTAssertEqual(
      outputChanges(reason: .oldDeviceGone, previous: [music], current: [speaker]),
      [OutputChange(connected: false, kind: .bluetooth)])
  }

  func testARouteChangeForAnyOtherReasonSaysNothing() {
    XCTAssertEqual(outputChanges(reason: .other, previous: [speaker], current: [jack]), [])
    XCTAssertEqual(outputChanges(reason: .other, previous: [music], current: [speaker]), [])
  }
}
