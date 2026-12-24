import Foundation

#if canImport(DominevoAppleAiCore)
import DominevoAppleAiCore
#endif

#if canImport(FoundationModels)
import FoundationModels

/// The system language model behind the core's protocol. Nothing here chooses, downloads or configures a model:
/// the system has one or it does not.
@available(iOS 26.0, macOS 26.0, *)
public struct AppleFoundationModelsBackend: AppleAiModelBackend {
  public init() {}

  public func availability() -> AppleAiModelAvailability {
    let model = SystemLanguageModel.default
    switch model.availability {
    case .available:
      // The context size is the device's own: it differs by model and by system version.
      return .available(contextTokens: model.contextSize, languages: model.supportedLanguages.compactMap(AppleAiLanguageTag.tag))
    case .unavailable(let reason):
      switch reason {
      case .deviceNotEligible: return .notEligible
      case .appleIntelligenceNotEnabled: return .settingOff
      case .modelNotReady: return .preparing
      @unknown default: return .unknown
      }
    @unknown default:
      return .unknown
    }
  }

  public func openSession(instructions: String?, history: [AppleAiChatTurn]) -> AppleAiModelSession {
    AppleFoundationModelsSession(instructions: instructions, history: history)
  }

  public func inputTokens(instructions: String?, history: [AppleAiChatTurn], prompt: String) async -> Int? {
    guard #available(iOS 26.4, macOS 26.4, *) else { return nil }
    let model = SystemLanguageModel.default
    do {
      if !history.isEmpty {
        return try await model.tokenCount(for: AppleChatTranscript.entries(instructions: instructions, history: history, prompt: prompt))
      }
      var total = try await model.tokenCount(for: prompt)
      if let instructions { total += try await model.tokenCount(for: Instructions(instructions)) }
      return total
    } catch {
      return nil
    }
  }

  public func classify(_ error: Error) -> AppleAiFailureCode {
    if error is CancellationError { return .cancelled }
    if error is AppleAiSchemaRefusal || error is GenerationSchema.SchemaError { return .schemaRefused }
    guard let failure = error as? LanguageModelSession.GenerationError else { return .error }
    switch failure {
    case .guardrailViolation: return .refusedGuardrail
    case .refusal: return .refusedModel
    case .exceededContextWindowSize: return .tooLong
    case .unsupportedLanguageOrLocale: return .languageNotSupported
    case .rateLimited: return .limitReached
    case .concurrentRequests: return .busy
    case .assetsUnavailable: return .assetsUnavailable
    case .unsupportedGuide: return .schemaRefused
    case .decodingFailure: return .invalidOutput
    @unknown default: return .error
    }
  }
}

/// A conversation as the framework's own transcript entries.
@available(iOS 26.0, macOS 26.0, *)
enum AppleChatTranscript {
  /// `prompt` only to count the input: a session is given the turn to answer when it is asked, not before.
  static func entries(instructions: String?, history: [AppleAiChatTurn], prompt: String? = nil) -> [Transcript.Entry] {
    let head = instructions.map { Transcript.Entry.instructions(Transcript.Instructions(segments: segments($0), toolDefinitions: [])) }
    let turns = history.map { turn -> Transcript.Entry in
      switch turn.role {
      case .person: return .prompt(Transcript.Prompt(segments: segments(turn.text)))
      case .assistant: return .response(Transcript.Response(assetIDs: [], segments: segments(turn.text)))
      }
    }
    let last = prompt.map { Transcript.Entry.prompt(Transcript.Prompt(segments: segments($0))) }
    return [head].compactMap { $0 } + turns + [last].compactMap { $0 }
  }

  private static func segments(_ text: String) -> [Transcript.Segment] {
    [.text(Transcript.TextSegment(content: text))]
  }
}

@available(iOS 26.0, macOS 26.0, *)
final class AppleFoundationModelsSession: AppleAiModelSession {
  private let session: LanguageModelSession

  init(instructions: String?, history: [AppleAiChatTurn]) {
    let model = SystemLanguageModel.default
    session =
      history.isEmpty
      ? LanguageModelSession(model: model, instructions: instructions)
      : LanguageModelSession(model: model, transcript: Transcript(entries: AppleChatTranscript.entries(instructions: instructions, history: history)))
  }

  var transcript: Transcript { session.transcript }

  func text(prompt: String, onSnapshot: (String) -> AppleAiStreamStep) async throws {
    // No `maximumResponseTokens`: that bound ends an answer without throwing, so a text stopped by it cannot be
    // told from a finished one. The listener stops the stream at the character cap; the context window throws.
    let stream = session.streamResponse(to: prompt)
    // Leaving the loop ends the generation; the check makes a cancel count at the next snapshot.
    for try await snapshot in stream {
      try Task.checkCancellation()
      if onSnapshot(snapshot.content) == .stop { break }
    }
    try Task.checkCancellation()
  }

  func structured(
    prompt: String, schema: AppleAiSchema, onSnapshot: (AppleAiStructuredSnapshot) -> AppleAiStreamStep
  ) async throws {
    let guided = try GenerationSchema(root: AppleGuidedSchema.map(schema, name: "answer"), dependencies: [])
    let stream = session.streamResponse(to: prompt, schema: guided)
    for try await snapshot in stream {
      try Task.checkCancellation()
      let content = snapshot.rawContent
      if onSnapshot(AppleAiStructuredSnapshot(json: content.jsonString, isComplete: content.isComplete)) == .stop { break }
    }
    try Task.checkCancellation()
  }
}

/// `AppleAiSchema` to the model's guided generation. Total: every case has its construct, so nothing the parser
/// accepted is lost here.
@available(iOS 26.0, macOS 26.0, *)
enum AppleGuidedSchema {
  /// `name` is the path of the node: the framework refuses two schemas of one name.
  static func map(_ schema: AppleAiSchema, name: String) -> DynamicGenerationSchema {
    switch schema {
    case .object(let description, let properties):
      let mapped = properties.map { property in
        DynamicGenerationSchema.Property(
          name: property.name,
          description: describe(property.schema),
          schema: map(property.schema, name: "\(name).\(property.name)"),
          isOptional: property.isOptional
        )
      }
      return DynamicGenerationSchema(name: name, description: description, properties: mapped)
    case .string(_, let constant, _):
      // A longest length has no construct here, so nothing ENFORCES it while the model writes. A bounded-repeat
      // `.pattern` guide was tried on the 26.2 system model: one spelling is refused as an unsupported guide and
      // the other never finishes. The bound is only TOLD to the model, in the description of the nearest property
      // (`describe`: the property itself, or the array whose items carry it), and the finished answer is checked
      // in Core: an answer past the bound is `invalid-output`, never retried here.
      guard let constant else { return DynamicGenerationSchema(type: String.self) }
      return DynamicGenerationSchema(type: String.self, guides: [.constant(constant)])
    case .choice(let description, let values):
      return DynamicGenerationSchema(name: name, description: description, anyOf: values)
    case .integer(_, let minimum, let maximum):
      var guides: [GenerationGuide<Int>] = []
      if let minimum { guides.append(.minimum(minimum)) }
      if let maximum { guides.append(.maximum(maximum)) }
      return DynamicGenerationSchema(type: Int.self, guides: guides)
    case .number(_, let minimum, let maximum):
      var guides: [GenerationGuide<Double>] = []
      if let minimum { guides.append(.minimum(minimum)) }
      if let maximum { guides.append(.maximum(maximum)) }
      return DynamicGenerationSchema(type: Double.self, guides: guides)
    case .boolean:
      return DynamicGenerationSchema(type: Bool.self)
    case .array(_, let items, let minItems, let maxItems):
      return DynamicGenerationSchema(arrayOf: map(items, name: "\(name)[]"), minimumElements: minItems, maximumElements: maxItems)
    }
  }

  /// A field's description travels on the property: the typed constructs have no place for one. An array's items
  /// are not properties, so what must be said about an item (its own description, its longest length) is said on
  /// the array.
  static func describe(_ schema: AppleAiSchema) -> String? {
    switch schema {
    case .string(let description, _, let maxLength):
      return joined(description, maxLength.map { "At most \($0) characters." })
    case .array(let description, let items, _, _):
      return joined(description, describeItem(items))
    case .object(let description, _), .choice(let description, _), .integer(let description, _, _),
      .number(let description, _, _), .boolean(let description):
      return description
    }
  }

  private static func describeItem(_ items: AppleAiSchema) -> String? {
    switch items {
    case .string(let description, _, let maxLength):
      return joined(description.map { "Each item: \($0)" }, maxLength.map { "Each item is at most \($0) characters." })
    case .array(_, let inner, _, _):
      return describeItem(inner)
    case .object, .choice, .integer, .number, .boolean:
      // An object carries its own description and its properties theirs; the rest have no bound to tell.
      return nil
    }
  }

  private static func joined(_ first: String?, _ second: String?) -> String? {
    let parts = [first, second].compactMap { $0 }
    return parts.isEmpty ? nil : parts.joined(separator: " ")
  }
}
#endif
