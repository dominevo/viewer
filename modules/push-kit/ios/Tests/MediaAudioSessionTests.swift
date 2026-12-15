import XCTest

@testable import PushKitCore

final class MediaAudioSessionTests: XCTestCase {
  func testAnUnmutedLiveViewTakesThePlaybackSession() {
    XCTAssertEqual(MediaAudioSession.plan(kind: .live, audible: true), .playback)
  }

  func testAMutedLiveViewReleasesIt() {
    XCTAssertEqual(MediaAudioSession.plan(kind: .live, audible: false), .release)
  }

  func testAnAudioFileKeepsItsExistingBehaviour() {
    XCTAssertEqual(MediaAudioSession.plan(kind: .audio, audible: true), .playback)
    XCTAssertEqual(MediaAudioSession.plan(kind: .audio, audible: false), .release)
  }

  func testStillsClipsAndAnEmptyPaneNeverTouchTheSession() {
    for kind in [AttachmentPolicy.MediaKind.image, .gif, .video] {
      XCTAssertEqual(MediaAudioSession.plan(kind: kind, audible: true), .none)
    }
    XCTAssertEqual(MediaAudioSession.plan(kind: nil, audible: true), .none)
  }

  func testTheSpeakerMessageIsParsedStrictly() {
    let ok = LiveAudioMessage.parse(["deviceId": 7, "muted": false])
    XCTAssertEqual(ok?.deviceId, 7)
    XCTAssertEqual(ok?.muted, false)
    XCTAssertNil(LiveAudioMessage.parse(["deviceId": 7]))
    XCTAssertNil(LiveAudioMessage.parse("muted"))
  }

  func testUnmutingPushesOnlyThisCameraIntoTheAudioSet() {
    XCTAssertEqual(
      LiveAudioMessage.setAudioOnScript(deviceId: 7, muted: false),
      "window.__dominevoGrid && window.__dominevoGrid.setAudioOn([7])")
    XCTAssertTrue(LiveAudioMessage.setAudioOnScript(deviceId: 7, muted: true).hasSuffix("setAudioOn([])"))
  }
}
