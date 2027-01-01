import AVFoundation
import Foundation

/// Hears from the system that something else has the phone's sound (a call, an alarm, an assistant), and when that is
/// over. It only listens: the session is the app's, and nothing of it is read, asked for or changed here. `heard` comes
/// on any thread.
final class SoundHold {
  private var token: NSObjectProtocol?

  init(_ heard: @escaping (_ isOn: Bool) -> Void) {
    #if os(iOS) || os(tvOS)
      token = NotificationCenter.default.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: nil) { note in
        if let isOn = Self.isOn(note.userInfo) { heard(isOn) }
      }
    #endif
  }

  deinit { token.map(NotificationCenter.default.removeObserver) }

  #if os(iOS) || os(tvOS)
    /// `nil`: no word of a beginning or an end. The system also says "began" to an app it had suspended, with no end
    /// to follow: that is nobody having the sound.
    static func isOn(_ said: [AnyHashable: Any]?) -> Bool? {
      guard let raw = said?[AVAudioSessionInterruptionTypeKey] as? UInt, let type = AVAudioSession.InterruptionType(rawValue: raw) else { return nil }
      guard type == .began else { return false }
      // The reason "the app was suspended", by its number: its name is withdrawn in the newer SDKs. Older systems say it with a key of its own.
      if said?[AVAudioSessionInterruptionReasonKey] as? UInt == 1 || said?[AVAudioSessionInterruptionWasSuspendedKey] as? Bool == true { return nil }
      return true
    }
  #endif
}
