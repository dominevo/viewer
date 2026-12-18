import AVFoundation
import Foundation

/// The one audio session of a live view. Listening (speaker) and push-to-talk (microphone) share a single
/// `.playAndRecord` session that stays active from the first holder to the last: a category switch plus `setActive` per
/// press was the talk delay. A holder is a name ("listen-<id>", "talk-<id>"); the session opens with the first and
/// closes with the last release.
enum LiveAudioSession {
  private static let lock = NSLock()
  nonisolated(unsafe) private static var holders = Set<String>()

  static func acquire(_ holder: String) throws {
    lock.lock()
    defer { lock.unlock() }
    if holders.isEmpty { try MicrophoneAccess.activateRecordingSession() }
    holders.insert(holder)
  }

  static func release(_ holder: String) {
    lock.lock()
    defer { lock.unlock() }
    guard holders.remove(holder) != nil, holders.isEmpty else { return }
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }
}
