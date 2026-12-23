import Foundation

/// What a run may take and give, derived from the context size the model reports for this device. Nothing here is
/// a fixed number of characters: a device with a larger context gets larger limits.
///
/// "Characters" are UTF-16 code units everywhere in this module, the unit a JavaScript string's `length` counts:
/// the cap a run is given, the cut and the limits here are all in that unit, on both sides of the bridge.
///
/// There is NO token bound for an answer. A token is not a known number of characters (an emoji takes several
/// tokens for two units), so a token bound derived from a character cap ends some answers early without a sign.
/// The character cap is what cuts (the stream is stopped at the first snapshot past it), and the context window
/// is the only other stop: the system reports that one, and the run answers what it has as truncated.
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
}
