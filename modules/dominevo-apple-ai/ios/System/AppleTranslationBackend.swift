import Foundation

#if canImport(DominevoAppleAiCore)
import DominevoAppleAiCore
#endif

#if canImport(Translation)
import Translation

/// The system translation engine behind the core's protocol, through the one initializer that works with no view
/// and cannot ask for a download (`init(installedSource:target:)`). Older systems hand out a session only from a
/// SwiftUI view, which this module does not host.
@available(iOS 26.0, macOS 26.0, *)
public struct AppleTranslationBackend: AppleAiTranslationBackend {
  public init() {}

  public func supportedLanguages() async -> [String] {
    await LanguageAvailability().supportedLanguages.compactMap(AppleAiLanguageTag.tag)
  }

  public func pairState(from: String, to: String) async -> AppleAiPairState {
    switch await LanguageAvailability().status(from: AppleAiLanguageTag.language(from), to: AppleAiLanguageTag.language(to)) {
    case .installed: return .ready
    case .supported: return .missing
    case .unsupported: return .unsupported
    @unknown default: return .unsupported
    }
  }

  public func openSession(from: String, to: String) -> AppleAiTranslationSession {
    AppleTranslationSession(from: from, to: to)
  }

  public func classify(_ error: Error) -> AppleAiFailureCode {
    if error is CancellationError { return .cancelled }
    if TranslationError.notInstalled ~= error { return .languageMissing }
    if TranslationError.alreadyCancelled ~= error { return .cancelled }
    if TranslationError.unsupportedSourceLanguage ~= error || TranslationError.unsupportedTargetLanguage ~= error
      || TranslationError.unsupportedLanguagePairing ~= error
    {
      return .languageNotSupported
    }
    return .error
  }
}

@available(iOS 26.0, macOS 26.0, *)
final class AppleTranslationSession: AppleAiTranslationSession {
  private let session: TranslationSession

  init(from: String, to: String) {
    session = TranslationSession(installedSource: AppleAiLanguageTag.language(from), target: AppleAiLanguageTag.language(to))
  }

  var canRequestDownloads: Bool { session.canRequestDownloads }

  func translate(_ items: [AppleAiTranslationItem]) async throws -> [AppleAiTranslationItem] {
    let requests = items.map { TranslationSession.Request(sourceText: $0.text, clientIdentifier: $0.id) }
    return try await session.translations(from: requests).map { AppleAiTranslationItem(id: $0.clientIdentifier ?? "", text: $0.targetText) }
  }

  func cancel() {
    session.cancel()
  }
}
#endif
