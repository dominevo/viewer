import Foundation

public enum AppleAiPairState: String, Equatable, Sendable {
  /// Both languages are on the phone.
  case ready
  /// Supported, and not on the phone.
  case missing
  case unsupported
}

public struct AppleAiTranslationItem: Equatable, Sendable {
  /// Set by this module on the way in; the engine hands it back with the translation.
  public let id: String
  public let text: String
  public init(id: String, text: String) {
    self.id = id
    self.text = text
  }
}

public protocol AppleAiTranslationSession: AnyObject {
  /// Whether translating could make the system ask the person to download a language.
  var canRequestDownloads: Bool { get }
  func translate(_ items: [AppleAiTranslationItem]) async throws -> [AppleAiTranslationItem]
  func cancel()
}

public protocol AppleAiTranslationBackend: Sendable {
  func supportedLanguages() async -> [String]
  func pairState(from: String, to: String) async -> AppleAiPairState
  func openSession(from: String, to: String) -> AppleAiTranslationSession
  func classify(_ error: Error) -> AppleAiFailureCode
}

public struct AppleAiTranslateRequest: Equatable, Sendable {
  public let texts: [String]
  public let from: String
  public let to: String

  public init(texts: [String], from: String, to: String) {
    self.texts = texts
    self.from = from
    self.to = to
  }

  public static func parse(_ wire: [String: Any]) -> AppleAiTranslateRequest? {
    guard let texts = wire["texts"] as? [String], let from = wire["from"] as? String, let to = wire["to"] as? String else { return nil }
    guard !from.isEmpty, !to.isEmpty else { return nil }
    return AppleAiTranslateRequest(texts: texts, from: from, to: to)
  }
}

public struct AppleAiTranslatorLanguage: Equatable, Sendable {
  public let tag: String
  public let ready: Bool
  public var wire: [String: Any] { ["tag": tag, "state": ready ? "ready" : "missing"] }
}

/// Translates with the system's translation engine, between languages that are ALREADY on the phone.
///
/// - It never causes a download and never makes the system show anything: the pair is checked first and a pair
///   that is not installed is answered `languageMissing` without a session; a session that could ask for a
///   download is not used at all.
/// - A batch is all or nothing, and the answer has the order of the input whatever order the engine answers in.
public final class AppleAiTranslator: @unchecked Sendable {
  private let backend: AppleAiTranslationBackend

  public init(backend: AppleAiTranslationBackend) {
    self.backend = backend
  }

  /// Every language the engine knows. One is `ready` when it is half of at least one installed pair. Which pair
  /// exactly is asked per run, with `pairState`.
  public func languages() async -> [AppleAiTranslatorLanguage] {
    let tags = Array(Set(await backend.supportedLanguages())).sorted()
    var ready: Set<String> = []
    for source in tags {
      for target in tags where source != target && !(ready.contains(source) && ready.contains(target)) {
        if await backend.pairState(from: source, to: target) == .ready {
          ready.insert(source)
          ready.insert(target)
        }
      }
    }
    return tags.map { AppleAiTranslatorLanguage(tag: $0, ready: ready.contains($0)) }
  }

  public func pairState(from: String, to: String) async -> AppleAiPairState {
    await backend.pairState(from: from, to: to)
  }

  public func translate(_ request: AppleAiTranslateRequest) async -> AppleAiOutcome {
    if Task.isCancelled { return .failed(.cancelled) }
    switch await backend.pairState(from: request.from, to: request.to) {
    case .unsupported: return .failed(.languageNotSupported)
    case .missing: return .failed(.languageMissing)
    case .ready: break
    }
    // A text with nothing in it has nothing to translate; the engine refuses a batch that holds one.
    let items = request.texts.enumerated().compactMap { index, text in
      AppleAiText.isBlank(text) ? nil : AppleAiTranslationItem(id: String(index), text: text)
    }
    if items.isEmpty { return .translations(request.texts) }
    if Task.isCancelled { return .failed(.cancelled) }
    let session = backend.openSession(from: request.from, to: request.to)
    guard !session.canRequestDownloads else { return .failed(.error) }
    do {
      let answered = try await withTaskCancellationHandler {
        try await session.translate(items)
      } onCancel: {
        session.cancel()
      }
      if Task.isCancelled { return .failed(.cancelled) }
      guard let texts = Self.inOrder(request.texts, items, answered) else { return .failed(.error) }
      return .translations(texts)
    } catch {
      if Task.isCancelled || error is CancellationError { return .failed(.cancelled) }
      return .failed(backend.classify(error))
    }
  }

  /// The input with every sent text replaced by its translation, or `nil` unless each sent text came back once.
  private static func inOrder(_ texts: [String], _ sent: [AppleAiTranslationItem], _ answered: [AppleAiTranslationItem]) -> [String]? {
    guard answered.count == sent.count else { return nil }
    var byId: [String: String] = [:]
    for item in answered {
      guard byId[item.id] == nil else { return nil }
      byId[item.id] = item.text
    }
    var result = texts
    for item in sent {
      guard let index = Int(item.id), let translated = byId[item.id] else { return nil }
      result[index] = translated
    }
    return result
  }
}
