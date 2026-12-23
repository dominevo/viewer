import Foundation

/// What the system says about its model. `unknown` is a reason this build does not know: it is never read as
/// "not available".
public enum AppleAiModelAvailability: Equatable, Sendable {
  case available(contextTokens: Int, languages: [String])
  case notEligible
  case settingOff
  /// The system is downloading or preparing the model; it ends without the app doing anything.
  case preparing
  /// This system is older than the model.
  case unsupportedOS
  case unknown

  /// The status as it crosses the bridge. It describes the engine and nothing else: no run writes to it.
  public var wire: [String: Any] {
    switch self {
    case .available(let contextTokens, let languages):
      let limits = AppleAiLimits.forContext(tokens: contextTokens)
      return [
        "state": "available",
        "contextTokens": limits.contextTokens,
        "maxInputChars": limits.maxInputChars,
        "maxOutputChars": limits.maxOutputChars,
        "languages": Array(Set(languages)).sorted(),
      ]
    case .notEligible: return ["state": "not-eligible"]
    case .settingOff: return ["state": "setting-off"]
    case .preparing: return ["state": "preparing"]
    case .unsupportedOS: return ["state": "unsupported-os"]
    case .unknown: return ["state": "unknown"]
    }
  }
}

public enum AppleAiModelVerb: Equatable, Sendable {
  case generate
  case stream
  case structured(AppleAiSchema)
}

public struct AppleAiModelRequest: Equatable, Sendable {
  public let verb: AppleAiModelVerb
  public let instructions: String?
  public let prompt: String
  /// In UTF-16 code units, as JavaScript counts.
  public let maxOutputChars: Int

  public init(verb: AppleAiModelVerb, instructions: String?, prompt: String, maxOutputChars: Int) {
    self.verb = verb
    self.instructions = instructions
    self.prompt = prompt
    self.maxOutputChars = maxOutputChars
  }

  /// Reads what JavaScript sent. Anything that is not exactly a request is refused with a code.
  public static func parse(_ wire: [String: Any]) -> Result<AppleAiModelRequest, AppleAiRequestRefusal> {
    guard let prompt = wire["prompt"] as? String else { return .failure(.init(.badRequest)) }
    var instructions: String?
    if let raw = wire["instructions"], !(raw is NSNull) {
      guard let text = raw as? String else { return .failure(.init(.badRequest)) }
      instructions = text.isEmpty ? nil : text
    }
    guard let rawMax = wire["maxOutputChars"] as? NSNumber, CFGetTypeID(rawMax) != CFBooleanGetTypeID() else { return .failure(.init(.badRequest)) }
    let asked = rawMax.doubleValue
    guard asked.isFinite, asked >= 1, asked <= 9_007_199_254_740_991.0 else { return .failure(.init(.badRequest)) }
    let verb: AppleAiModelVerb
    switch wire["verb"] as? String {
    case "generate": verb = .generate
    case "stream": verb = .stream
    case "structured":
      guard let json = wire["schemaJson"] as? String else { return .failure(.init(.badRequest)) }
      guard let schema = try? AppleAiSchemaParser.parse(json: json) else { return .failure(.init(.schemaRefused)) }
      verb = .structured(schema)
    default: return .failure(.init(.badRequest))
    }
    return .success(AppleAiModelRequest(verb: verb, instructions: instructions, prompt: prompt, maxOutputChars: Int(asked)))
  }
}

public struct AppleAiRequestRefusal: Error, Equatable {
  public let code: AppleAiFailureCode
  public init(_ code: AppleAiFailureCode) { self.code = code }
}

public enum AppleAiStreamStep: Sendable {
  case more
  /// Enough: the session ends the generation.
  case stop
}

public struct AppleAiStructuredSnapshot: Equatable, Sendable {
  public let json: String
  /// The document is whole. A stream that ends before this is a cut answer.
  public let isComplete: Bool
  public init(json: String, isComplete: Bool) {
    self.json = json
    self.isComplete = isComplete
  }
}

/// One conversation with the model. Both methods deliver SNAPSHOTS (the whole answer so far), stop when the
/// listener says so, and throw `CancellationError` promptly when their task is cancelled.
public protocol AppleAiModelSession: AnyObject {
  func text(prompt: String, onSnapshot: (String) -> AppleAiStreamStep) async throws
  func structured(
    prompt: String, schema: AppleAiSchema, onSnapshot: (AppleAiStructuredSnapshot) -> AppleAiStreamStep
  ) async throws
}

public protocol AppleAiModelBackend: Sendable {
  func availability() -> AppleAiModelAvailability
  /// A session nobody else has used.
  func openSession(instructions: String?) -> AppleAiModelSession
  /// Tokens the input takes, or `nil` where the system cannot count them.
  func inputTokens(instructions: String?, prompt: String) async -> Int?
  /// The code of whatever a session threw. Never the error's own text.
  func classify(_ error: Error) -> AppleAiFailureCode
}

/// Runs the model, one run at a time.
///
/// - A run is one `async` call that returns one outcome: it cannot answer twice, and it answers after a cancel too.
/// - Every run opens its own session. A session keeps its transcript, so a shared one would put one app's text in
///   front of the next app's prompt.
/// - Every verb streams, also the ones that deliver only the final text: a streamed generation stops at the next
///   snapshot after a cancel, a whole-answer call stops when the answer is complete.
/// - The engine is held until the run has really ended, which a cancel alone is not.
public final class AppleAiModelRunner: @unchecked Sendable {
  private let backend: AppleAiModelBackend
  private let lock = NSLock()
  private var running = false

  public init(backend: AppleAiModelBackend) {
    self.backend = backend
  }

  public var status: AppleAiModelAvailability { backend.availability() }

  public func run(_ request: AppleAiModelRequest, onText: (String) -> Void) async -> AppleAiOutcome {
    guard take() else { return .failed(.busy) }
    defer { release() }
    return await answer(request, onText)
  }

  private func take() -> Bool {
    lock.lock()
    defer { lock.unlock() }
    if running { return false }
    running = true
    return true
  }

  private func release() {
    lock.lock()
    running = false
    lock.unlock()
  }

  private func answer(_ request: AppleAiModelRequest, _ onText: (String) -> Void) async -> AppleAiOutcome {
    if Task.isCancelled { return .failed(.cancelled) }
    let limits: AppleAiLimits
    switch backend.availability() {
    case .available(let contextTokens, _): limits = AppleAiLimits.forContext(tokens: contextTokens)
    case .notEligible: return .failed(.deviceNotEligible)
    case .settingOff: return .failed(.settingOff)
    case .preparing: return .failed(.preparing)
    case .unsupportedOS: return .failed(.notSupported)
    case .unknown: return .failed(.error)
    }
    // Where the system counts tokens, an input that fills the context is answered before the model is asked.
    if let used = await backend.inputTokens(instructions: request.instructions, prompt: request.prompt), used >= limits.contextTokens {
      return .failed(.tooLong)
    }
    if Task.isCancelled { return .failed(.cancelled) }
    let session = backend.openSession(instructions: request.instructions)
    let maxUnits = request.maxOutputChars
    // Kept outside the `do`: a session that fails after it has written is answered from what it wrote.
    var text = ""
    var truncated = false
    var wrote = false
    do {
      switch request.verb {
      case .generate, .stream:
        let streams = request.verb == .stream
        try await session.text(prompt: request.prompt) { snapshot in
          let cut = AppleAiText.cut(snapshot, maxUnits: maxUnits)
          text = cut.text
          truncated = cut.truncated
          if streams { onText(text) }
          return truncated ? .stop : .more
        }
        if Task.isCancelled { return .failed(.cancelled) }
        return .text(text, truncated: truncated)
      case .structured(let schema):
        var json = ""
        var complete = false
        var oversized = false
        try await session.structured(prompt: request.prompt, schema: schema) { snapshot in
          wrote = true
          json = snapshot.json
          complete = snapshot.isComplete
          oversized = json.utf16.count > maxUnits
          return oversized ? .stop : .more
        }
        if Task.isCancelled { return .failed(.cancelled) }
        // Half a document is not a shorter answer: it is no answer.
        guard complete, !oversized else { return .failed(.invalidOutput) }
        // A bound the model is only told about is checked here: an answer past it is not an answer.
        if AppleAiSchemaCheck.needed(schema), !AppleAiSchemaCheck.holds(schema, json: json) { return .failed(.invalidOutput) }
        return .json(json)
      }
    } catch {
      if Task.isCancelled || error is CancellationError { return .failed(.cancelled) }
      let code = backend.classify(error)
      // The context window filled while the model was WRITING: the input fitted, the answer did not. A text is
      // what was written, marked as cut; half a document is no answer. With nothing written the input is too long.
      if code == .tooLong, !text.isEmpty { return .text(text, truncated: true) }
      if code == .tooLong, wrote { return .failed(.invalidOutput) }
      return .failed(code)
    }
  }
}
