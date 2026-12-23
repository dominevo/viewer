import Foundation

/// What a run may take and give, derived from the context size the model reports for this device. Nothing here is
/// a fixed number of characters: a device with a larger context gets larger limits.
public struct AppleAiLimits: Equatable, Sendable {
  public let contextTokens: Int
  public let maxInputChars: Int
  public let maxOutputChars: Int

  /// The fewest characters one token stands for in a language written in the Latin alphabet (the system's own
  /// documentation says three to four). It is a lower bound on purpose: a text in a script with one token per
  /// character can still overflow, and the model then answers that itself (`tooLong`).
  public static let charsPerToken = 3

  /// Half of the context is for the instructions and the prompt, the rest for the answer.
  public static func forContext(tokens: Int) -> AppleAiLimits {
    let context = max(0, tokens)
    let input = context / 2
    return AppleAiLimits(
      contextTokens: context,
      maxInputChars: input * charsPerToken,
      maxOutputChars: (context - input) * charsPerToken
    )
  }

  /// The token bound handed to the model for an answer of at most `chars` characters. One more than the
  /// characters: a token is at least one character, so a text that stops at this bound is longer than `chars` and
  /// the cut that follows reports `truncated`. A lower bound would end the answer early without saying so.
  public func responseTokens(forChars chars: Int) -> Int {
    max(1, min(max(0, chars) + 1, max(1, contextTokens)))
  }
}
