import Foundation

/// Why a run did not answer. These words are the whole of what a failure carries to JavaScript: a failure has no
/// field that could hold a prompt, an answer or a framework message.
public enum AppleAiFailureCode: String, Sendable, CaseIterable {
  case cancelled
  /// Another model run is going: the system model takes one at a time.
  case busy
  case refusedGuardrail = "refused-guardrail"
  case refusedModel = "refused-model"
  /// Prompt, instructions and schema do not fit the model's context.
  case tooLong = "too-long"
  /// The system limits runs of an app in the background.
  case limitReached = "limit-reached"
  case languageNotSupported = "language-not-supported"
  /// Supported, and not on the phone. Nothing here downloads it.
  case languageMissing = "language-missing"
  /// This system has no such engine.
  case notSupported = "not-supported"
  case deviceNotEligible = "device-not-eligible"
  case settingOff = "setting-off"
  case preparing
  /// The schema holds something the model cannot be held to.
  case schemaRefused = "schema-refused"
  /// A structured answer that is cut off, over its size, or not decodable.
  case invalidOutput = "invalid-output"
  /// The model's files went away while the app ran: the status must be read again.
  case assetsUnavailable = "assets-unavailable"
  /// The request is not one this module takes.
  case badRequest = "bad-request"
  case error
}

/// What one run answered. A run answers exactly one of these.
public enum AppleAiOutcome: Equatable, Sendable {
  case text(String, truncated: Bool)
  /// A complete JSON document.
  case json(String)
  /// One per input text, in the order of the input.
  case translations([String])
  case failed(AppleAiFailureCode)

  /// The outcome as it crosses the bridge.
  public var wire: [String: Any] {
    switch self {
    case .text(let text, let truncated):
      return ["status": "done", "text": text, "truncated": truncated]
    case .json(let json):
      return ["status": "done", "json": json]
    case .translations(let texts):
      return ["status": "done", "texts": texts]
    case .failed(let code):
      return ["status": "failed", "code": code.rawValue]
    }
  }
}
