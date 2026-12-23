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

  public func openSession(instructions: String?) -> AppleAiModelSession {
    AppleFoundationModelsSession(instructions: instructions)
  }

  public func inputTokens(instructions: String?, prompt: String) async -> Int? {
    guard #available(iOS 26.4, macOS 26.4, *) else { return nil }
    let model = SystemLanguageModel.default
    do {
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

@available(iOS 26.0, macOS 26.0, *)
final class AppleFoundationModelsSession: AppleAiModelSession {
  private let session: LanguageModelSession

  init(instructions: String?) {
    session = LanguageModelSession(model: SystemLanguageModel.default, instructions: instructions)
  }

  func text(prompt: String, maxResponseTokens: Int, onSnapshot: (String) -> AppleAiStreamStep) async throws {
    let stream = session.streamResponse(to: prompt, options: GenerationOptions(maximumResponseTokens: maxResponseTokens))
    // Leaving the loop ends the generation; the check makes a cancel count at the next snapshot.
    for try await snapshot in stream {
      try Task.checkCancellation()
      if onSnapshot(snapshot.content) == .stop { break }
    }
    try Task.checkCancellation()
  }

  func structured(
    prompt: String, schema: AppleAiSchema, maxResponseTokens: Int, onSnapshot: (AppleAiStructuredSnapshot) -> AppleAiStreamStep
  ) async throws {
    let guided = try GenerationSchema(root: AppleGuidedSchema.map(schema, name: "answer"), dependencies: [])
    let stream = session.streamResponse(to: prompt, schema: guided, options: GenerationOptions(maximumResponseTokens: maxResponseTokens))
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
      // A longest length has no construct here. A bounded-repeat `.pattern` guide was tried on the 26.2 system
      // model: one spelling is refused as an unsupported guide and the other never finishes. The bound is told to
      // the model on the property (`describe`) and checked on the finished answer in Core.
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

  /// A field's description travels on the property: the typed constructs have no place for one.
  private static func describe(_ schema: AppleAiSchema) -> String? {
    switch schema {
    case .string(let description, _, let maxLength):
      // The model is told the bound; the finished answer is checked against it.
      guard let maxLength else { return description }
      let bound = "At most \(maxLength) characters."
      return description.map { "\($0) \(bound)" } ?? bound
    case .object(let description, _), .choice(let description, _), .integer(let description, _, _),
      .number(let description, _, _), .boolean(let description), .array(let description, _, _, _):
      return description
    }
  }
}
#endif
