import XCTest

@testable import PushKitCore

final class MediaAudioSessionTests: XCTestCase {
  // MARK: a platform player in the live pane (planning#1359)

  func testAMutedPlayerMixesSoItsStartInterruptsNobody() {
    XCTAssertEqual(MediaAudioSession.plan(kind: .live, audible: false, player: true), .mixing)
    XCTAssertTrue(MediaAudioSession.needsApply(plan: .mixing, applied: .none, maybeActive: false))
    XCTAssertFalse(MediaAudioSession.needsApply(plan: .mixing, applied: .mixing, maybeActive: true))
  }

  func testAnUnmutedPlayerTakesThePlaybackSessionAndMutingGoesBackToMixingNotToARelease() {
    XCTAssertEqual(MediaAudioSession.plan(kind: .live, audible: true, player: true), .playback)
    XCTAssertNotEqual(MediaAudioSession.plan(kind: .live, audible: false, player: true), .release)
    XCTAssertTrue(MediaAudioSession.needsApply(plan: .mixing, applied: .playback, maybeActive: true))
  }

  func testAnOrdinarySessionLineIsInfoAndOnlyARefusedPlanWarns() {
    XCTAssertFalse(MediaAudioSession.appliedLine(plan: .mixing).warning)
    XCTAssertFalse(MediaAudioSession.appliedLine(plan: .release).warning)
    XCTAssertFalse(MediaAudioSession.unchangedLine(plan: .release, applied: .none, maybeActive: false).warning)
    XCTAssertTrue(MediaAudioSession.failedLine(plan: .playback, code: 561_017_449).warning)
    XCTAssertEqual(MediaAudioSession.failedLine(plan: .playback, code: 7).message, "audio session plan playback failed: 7")
  }

  func testThePageKeepsItsOwnSessionOrderTalkBackIncluded() {
    XCTAssertEqual(MediaAudioSession.plan(kind: .live, audible: false), .release)
    XCTAssertEqual(MediaAudioSession.plan(kind: .live, audible: true), .playback)
    XCTAssertEqual(MediaAudioSession.plan(kind: .live, audible: false, talking: true), .playAndRecord)
    XCTAssertEqual(MediaAudioSession.plan(kind: .live, audible: true, talking: true), .playAndRecord)
    // Only a live pane has a player: an audio file is never moved to mixing.
    XCTAssertEqual(MediaAudioSession.plan(kind: .audio, audible: false, player: true), .release)
  }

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
    XCTAssertNil(LiveAudioMessage.parse(["deviceId": true, "muted": false]))
    XCTAssertNil(LiveAudioMessage.parse(["deviceId": 7.5, "muted": false]))
    XCTAssertNil(LiveAudioMessage.parse(["deviceId": Double.nan, "muted": false]))
    // The page's number can arrive as a double: 12 is 12.
    XCTAssertEqual(LiveAudioMessage.parse(["deviceId": NSNumber(value: 12.0), "muted": false])?.deviceId, 12)
    XCTAssertNil(LiveAudioMessage.parse(["deviceId": -1, "muted": false]))
    XCTAssertNil(LiveAudioMessage.parse(["deviceId": 7, "muted": 1]))
    XCTAssertNil(LiveAudioMessage.parse(["deviceId": 7, "muted": "true"]))
    XCTAssertEqual(LiveAudioMessage.parse(["deviceId": 0, "muted": true])?.deviceId, 0)
  }

  func testUnmutingPushesOnlyThisCameraIntoTheAudioSet() {
    XCTAssertEqual(
      LiveAudioMessage.setAudioOnScript(deviceId: 7, muted: false),
      "window.__dominevoGrid && window.__dominevoGrid.setAudioOn([7])")
    XCTAssertTrue(LiveAudioMessage.setAudioOnScript(deviceId: 7, muted: true).hasSuffix("setAudioOn([])"))
  }

  // MARK: talk-back (planning#1298)

  func testTalkingTakesTheRecordingSessionWhateverTheSpeakerSays() {
    XCTAssertEqual(MediaAudioSession.plan(kind: .live, audible: false, talking: true), .playAndRecord)
    XCTAssertEqual(MediaAudioSession.plan(kind: .live, audible: true, talking: true), .playAndRecord)
  }

  func testWhenTheTalkEndsTheSessionGoesBackToPlaybackOrIsReleased() {
    XCTAssertEqual(MediaAudioSession.plan(kind: .live, audible: true, talking: false), .playback)
    XCTAssertEqual(MediaAudioSession.plan(kind: .live, audible: false, talking: false), .release)
  }

  func testOnlyALiveViewTalks() {
    for kind in [AttachmentPolicy.MediaKind.audio, .video, .image, .gif] {
      XCTAssertNotEqual(MediaAudioSession.plan(kind: kind, audible: true, talking: true), .playAndRecord)
    }
  }

  func testTheTalkMessageIsParsedStrictly() {
    let ok = LiveTalkMessage.parse(["deviceId": 7, "talking": true])
    XCTAssertEqual(ok?.deviceId, 7)
    XCTAssertEqual(ok?.talking, true)
    XCTAssertNil(LiveTalkMessage.parse(["deviceId": 7]))
    XCTAssertNil(LiveTalkMessage.parse(["deviceId": 7, "talking": 1]))
    XCTAssertNil(LiveTalkMessage.parse(["deviceId": true, "talking": true]))
    XCTAssertNil(LiveTalkMessage.parse(["deviceId": -1, "talking": true]))
    XCTAssertNil(LiveTalkMessage.parse(["deviceId": 7.5, "talking": true]))
    XCTAssertNil(LiveTalkMessage.parse("talking"))
  }

  func testOnlyTheMicrophoneOfTheLiveOriginIsGranted() {
    XCTAssertEqual(MediaCapturePolicy.decide(kind: .microphone, fromLiveOrigin: true), .grant)
    XCTAssertEqual(MediaCapturePolicy.decide(kind: .microphone, fromLiveOrigin: false), .deny)
    XCTAssertEqual(MediaCapturePolicy.decide(kind: .camera, fromLiveOrigin: true), .deny)
    XCTAssertEqual(MediaCapturePolicy.decide(kind: .cameraAndMicrophone, fromLiveOrigin: true), .deny)
  }

  func testAReleaseStillDeactivatesAfterAFailedActivation() {
    // The activation threw: nothing "applied", but the session may be on. The release that follows must run.
    XCTAssertTrue(MediaAudioSession.needsApply(plan: .release, applied: .none, maybeActive: true))
    // Never activated: a release has nothing to undo.
    XCTAssertFalse(MediaAudioSession.needsApply(plan: .release, applied: .none, maybeActive: false))
    // Released and confirmed: a second release is a no-op.
    XCTAssertFalse(MediaAudioSession.needsApply(plan: .release, applied: .release, maybeActive: false))
  }

  func testAnActivePlanIsReappliedOnlyWhenItChanged() {
    XCTAssertTrue(MediaAudioSession.needsApply(plan: .playback, applied: .none, maybeActive: true), "a failed activation is retried")
    XCTAssertFalse(MediaAudioSession.needsApply(plan: .playback, applied: .playback, maybeActive: true))
    XCTAssertTrue(MediaAudioSession.needsApply(plan: .playAndRecord, applied: .playback, maybeActive: true))
    XCTAssertFalse(MediaAudioSession.needsApply(plan: .none, applied: .playback, maybeActive: true))
  }
}
