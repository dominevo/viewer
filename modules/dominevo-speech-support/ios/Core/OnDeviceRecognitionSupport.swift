import Foundation
import Speech

/// Whether the system can recognise a language without sending audio away. Read-only: creating a recognizer neither
/// asks for authorisation nor touches the audio session, so this is safe to call at any time.
public enum OnDeviceRecognitionSupport {
  /// `languageTag` is a BCP 47 tag ("en-US"). No recognizer for the locale means the language is not supported at all.
  public static func isSupported(languageTag: String) -> Bool {
    guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: languageTag)) else { return false }
    return recognizer.supportsOnDeviceRecognition
  }
}
