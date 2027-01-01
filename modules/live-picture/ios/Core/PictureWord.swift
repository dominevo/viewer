import Foundation

#if canImport(LiveCallCore)
  import LiveCallCore
#elseif canImport(DominevoLiveCall)
  import DominevoLiveCall
#endif

/// What is on the wire now: the quality menu and its notices are drawn from it.
public struct ServedPicture: Equatable, Sendable {
  /// `high`, `mid`, `low`, or `nil` for a file that has no quality of its own.
  public var served: String?
  /// `as-is`, `lower-stream`, `converted`.
  public var codecPath: String
  /// Why it is smaller than asked, when it is.
  public var reduced: String?
  /// The qualities this camera has.
  public var profiles: [String]
  /// Where "Automatic" stands, for a stream opened with it.
  public var autoStep: String?

  public init(served: String?, codecPath: String, reduced: String?, profiles: [String], autoStep: String?) {
    self.served = served
    self.codecPath = codecPath
    self.reduced = reduced
    self.profiles = profiles
    self.autoStep = autoStep
  }
}

/// What the hub says as text, as far as a picture listens.
public enum PictureWord: Equatable, Sendable {
  case welcome
  case bye(reason: String)
  case opened(stream: Int, served: ServedPicture, hasSound: Bool, unaskedCodec: String?)
  case refused(stream: Int, command: String, reason: String, codec: String?)
  case state(stream: Int, word: String)
  case run(stream: Int, run: Int, atMs: Int, rate: Double, ptsBase: Int)
  case profile(stream: Int, served: ServedPicture, unaskedCodec: String?)
  case drop(stream: Int, pictures: Int)
  case ended(stream: Int, reason: String, fallback: Bool)
  case audio(stream: Int, isOn: Bool, reason: String?)

  /// `nil`: not for a picture, from a later version, or not what the protocol says. Size, depth and JSON are checked
  /// by the reader the call uses, before anything is read here.
  public static func read(_ text: String) -> PictureWord? {
    switch HubMessage.read(text) {
    case .failure(.tooLarge), .failure(.notJson), .failure(.invalid): return nil
    case .success, .failure(.unknownMessage): break
    }
    guard let fields = (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any], let name = fields["t"] as? String
    else { return nil }
    let stream = whole(fields["stream"], 1...0xffff)
    switch name {
    case "welcome": return .welcome
    case "bye": return word(fields["reason"]).map { .bye(reason: $0) }
    case "opened":
      guard let stream, let served = served(fields), let audio = fields["audio"] as? Bool else { return nil }
      return .opened(stream: stream, served: served, hasSound: audio, unaskedCodec: unaskedCodec(fields))
    case "profile":
      guard let stream, let served = served(fields) else { return nil }
      return .profile(stream: stream, served: served, unaskedCodec: unaskedCodec(fields))
    case "refused":
      guard let stream, let command = word(fields["command"], extra: "."), let reason = word(fields["reason"]) else { return nil }
      return .refused(stream: stream, command: command, reason: reason, codec: codec(fields["codec"]))
    case "state":
      guard let stream, let state = word(fields["state"]) else { return nil }
      return .state(stream: stream, word: state)
    case "run":
      guard let stream, let run = whole(fields["run"], 0...0xffff), let atMs = whole(fields["atMs"], 0...positionMax),
        let rate = fields["rate"] as? Double, rate > 0, rate <= 64, let ptsBase = whole(fields["ptsBase"], 0...0xffff_ffff)
      else { return nil }
      return .run(stream: stream, run: run, atMs: atMs, rate: rate, ptsBase: ptsBase)
    case "drop":
      guard let stream, let pictures = whole(fields["pictures"], 1...countMax) else { return nil }
      return .drop(stream: stream, pictures: pictures)
    case "ended":
      guard let stream, let reason = word(fields["reason"]) else { return nil }
      return .ended(stream: stream, reason: reason, fallback: fields["fallback"] as? Bool ?? true)
    case "audio":
      guard let stream, let isOn = fields["on"] as? Bool else { return nil }
      return .audio(stream: stream, isOn: isOn, reason: word(fields["reason"]))
    default: return nil
    }
  }

  /// The largest position the hub writes, and the largest whole number a text carries exactly.
  private static let positionMax = 8_640_000_000_000_000
  private static let countMax = 9_007_199_254_740_991
  /// The qualities a camera can have. Each is named once, in this order, and one of a later hub is left out: as the hub's own reader has it.
  private static let cameraQualities = PictureQuality.allCases.filter { $0 != .auto }.map(\.rawValue)

  private static func served(_ fields: [String: Any]) -> ServedPicture? {
    guard let path = word(fields["codecPath"]) else { return nil }
    let named = (fields["profiles"] as? [Any] ?? []).prefix(32).compactMap { word($0) }
    let profiles = cameraQualities.filter(named.contains)
    let auto = fields["auto"] as? [String: Any]
    return ServedPicture(
      served: word(fields["served"]), codecPath: path, reduced: word(fields["reduced"]), profiles: profiles, autoStep: word(auto?["step"]))
  }

  /// "Automatic" would go up, but the device was never asked about this codec.
  private static func unaskedCodec(_ fields: [String: Any]) -> String? {
    guard let auto = fields["auto"] as? [String: Any], word(auto["why"]) == "codec-unasked" else { return nil }
    return codec(auto["codec"])
  }

  /// A word of the protocol: short, and of letters, digits and hyphens only, so that it can be shown and logged.
  private static func word(_ value: Any?, extra: Character? = nil) -> String? {
    guard let text = value as? String, (1...64).contains(text.count) else { return nil }
    return text.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-" || $0 == extra) }) ? text : nil
  }

  private static func codec(_ value: Any?) -> String? {
    guard let text = value as? String, (1...64).contains(text.utf8.count), text.utf8.allSatisfy({ (0x21...0x7e).contains($0) }) else {
      return nil
    }
    return text
  }

  private static func whole(_ value: Any?, _ range: ClosedRange<Int>) -> Int? {
    guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
    let double = number.doubleValue
    guard double == double.rounded(), double >= Double(range.lowerBound), double <= Double(range.upperBound) else { return nil }
    return Int(double)
  }
}
