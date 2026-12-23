import Foundation

#if canImport(DominevoAppleAiCore)
import DominevoAppleAiCore
#endif

@available(iOS 16.0, macOS 13.0, *)
public enum AppleAiLanguageTag {
  /// The BCP 47 tag of a system language: language, then script and region when the system names them
  /// (`zh-Hans-CN`). The script is kept because two written forms of one language are different to a reader.
  public static func tag(_ language: Locale.Language) -> String? {
    guard let code = language.languageCode?.identifier, !code.isEmpty else { return nil }
    return [code, language.script?.identifier, language.region?.identifier].compactMap { $0 }.joined(separator: "-")
  }

  public static func language(_ tag: String) -> Locale.Language {
    Locale.Language(identifier: tag)
  }
}
