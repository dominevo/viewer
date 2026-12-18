import AVFoundation
import Foundation
import os

/// The one audio session of a live view. Listening (speaker) and push-to-talk (microphone) share a single
/// `.playAndRecord` session that stays active from the first holder to the last: a category switch plus `setActive` per
/// press was the talk delay. A holder is a name ("listen-<id>", "talk-<id>"). The bookkeeping is `WatchAudioSessionCore`;
/// this wrapper owns the real session and the interruption observer, so a call or an alarm that deactivates the session
/// is undone for every holder (at the interruption's end, and at the next `acquire`).
enum LiveAudioSession {
  private static let log = Logger(subsystem: "watchprobe", category: "audiosession")
  private static let core = WatchAudioSessionCore(driver: SessionDriver())
  private static let observer: NSObjectProtocol = {
    NotificationCenter.default.addObserver(
      forName: AVAudioSession.interruptionNotification, object: nil, queue: nil
    ) { note in
      let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
      switch raw.flatMap(AVAudioSession.InterruptionType.init(rawValue:)) {
      case .began:
        core.interruptionBegan()
        log.notice("audio session interrupted, holders \(core.holderCount, privacy: .public)")
      case .ended:
        let back = core.interruptionEnded()
        log.notice("audio session interruption ended, reactivated \(back, privacy: .public)")
      default: break
      }
    }
  }()

  static func acquire(_ holder: String) throws {
    _ = observer
    try core.acquire(holder)
  }

  /// For a holder that configured and activated the session itself (the audio debug page).
  @discardableResult
  static func adopt(_ holder: String) -> Bool {
    _ = observer
    return core.adopt(holder)
  }

  static func canAdopt(_ holder: String) -> Bool { core.canAdopt(holder) }

  static func token(_ kind: String, deviceId: Int) -> String { WatchAudioSessionCore.token(kind, deviceId: deviceId) }

  static func release(_ holder: String) { core.release(holder) }

  private final class SessionDriver: WatchAudioSessionDriver {
    func activate() throws { try MicrophoneAccess.activateRecordingSession() }

    func deactivate() {
      try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
  }
}
