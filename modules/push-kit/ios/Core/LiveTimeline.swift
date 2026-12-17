import Foundation

/// One live open, timed from the tap (planning#1314). Pure: the clock is passed in, so a spec drives it.
///
/// The extension marks its own steps (the grant exchange, the web view's navigation) and merges what the live page
/// posts to `dominevoLiveTiming` (offer, answer, ICE, first picture). Each mark is one `step` line; the open ends in
/// ONE `summary` line, with the first time of every step and the longest gap between two of them, so the operator
/// reads where the time went. Lines carry step names, millisecond counts and candidate types: never a URL or a token.
public final class LiveTimeline {
  public static let handlerName = "dominevoLiveTiming"
  /// The log scope the lines are written under (`[nce:live-timing]`).
  public static let category = "live-timing"

  /// What one mark or the summary asks the logger to write.
  public struct Line: Equatable {
    public let message: String
    public let metadata: [String: String]
    /// The summary, or a failure: the extension flushes its log file right after, since the process may be suspended.
    public let urgent: Bool
  }

  /// A step the page posted, parsed.
  public struct PageStep: Equatable {
    public let step: String
    public let at: Date
    public let deviceId: Int?
    public let detail: [String: String]
  }

  static let pageSteps: Set<String> = [
    "embed-boot", "offer-sent", "answer-received", "ice-connected", "first-frame", "retry", "failure",
  ]
  /// Detail keys a page step may carry: everything else is dropped, so a stray field never reaches a log.
  static let detailKeys: Set<String> = [
    "target", "width", "height", "pair", "localType", "remoteType", "protocol", "step", "reason", "attempt", "state",
    "ms", "pageMs",
  ]
  static let maxValue = 60

  public private(set) var deviceId: Int?
  private let tapAt: Date
  private var firsts: [(step: String, t: Int)] = []
  private var firstDetail: [String: String] = [:]
  private var counts: [String: Int] = [:]
  private var lastT = 0
  private var lastFailure: String?
  private var finished = false

  public init(tapAt: Date, deviceId: Int? = nil) {
    self.tapAt = tapAt
    self.deviceId = deviceId
  }

  public var isFinished: Bool { finished }

  /// Milliseconds since the tap.
  func ms(_ date: Date) -> Int { Int((date.timeIntervalSince(tapAt) * 1000).rounded()) }

  /// Records a step. A first picture ends the open with its summary, so the result is one line, or two.
  /// After the summary nothing is recorded: a late ICE change belongs to a view that already played.
  public func mark(_ step: String, at: Date, deviceId: Int? = nil, detail: [String: String] = [:]) -> [Line] {
    guard !finished else { return [] }
    if let deviceId { self.deviceId = deviceId }
    let t = ms(at)
    let seen = counts[step, default: 0]
    counts[step] = seen + 1
    if seen == 0 {
      firsts.append((step, t))
      firstDetail.merge(detail.mapKeys { "\(step.replacingOccurrences(of: "-", with: "_"))_\($0)" }) { _, new in new }
    }
    if step == "failure" { lastFailure = detail["step"] ?? "unknown" }
    var metadata = detail
    metadata["step"] = step
    metadata["t"] = String(t)
    metadata["since"] = String(t - lastT)
    if let id = self.deviceId { metadata["deviceId"] = String(id) }
    lastT = t
    var lines = [Line(message: "live step", metadata: metadata, urgent: step == "failure")]
    if step == "first-frame" { lines.append(summarise(outcome: "playing", at: t)) }
    return lines
  }

  /// The open ended without a picture (the pane went away, or the load failed for good): says how far it got.
  public func abandon(at: Date) -> Line? {
    guard !finished else { return nil }
    return summarise(outcome: lastFailure == nil ? "abandoned" : "failed", at: ms(at))
  }

  private func summarise(outcome: String, at total: Int) -> Line {
    finished = true
    var metadata = firstDetail
    metadata["outcome"] = outcome
    metadata["total"] = String(total)
    for (step, t) in firsts { metadata["t_" + step.replacingOccurrences(of: "-", with: "_")] = String(t) }
    metadata["failures"] = String(counts["failure", default: 0])
    metadata["retries"] = String(counts["retry", default: 0])
    metadata["redirects"] = String(counts["nav-redirect", default: 0])
    if let lastFailure { metadata["lastFailure"] = lastFailure }
    if let gap = longestGap(total: total) {
      metadata["slowest"] = gap.label
      metadata["slowestMs"] = String(gap.ms)
    }
    if let id = deviceId { metadata["deviceId"] = String(id) }
    return Line(message: "live open summary", metadata: metadata, urgent: true)
  }

  /// The longest wait between two consecutive first-times, the tap and the end included.
  private func longestGap(total: Int) -> (label: String, ms: Int)? {
    var previous = ("tap", 0)
    var best: (label: String, ms: Int)?
    for point in firsts.sorted(by: { $0.t < $1.t }) + [("end", total)] {
      let gap = point.1 - previous.1
      if best == nil || gap > best!.ms { best = ("\(previous.0)>\(point.0)", gap) }
      previous = point
    }
    return best
  }

  /// `nil` for anything that is not `{ step, at, deviceId?, detail? }` of a known step with an epoch-ms `at`.
  public static func parse(_ body: Any) -> PageStep? {
    guard let dict = body as? [String: Any], let step = dict["step"] as? String, pageSteps.contains(step),
      let at = dict["at"] as? NSNumber, CFGetTypeID(at) != CFBooleanGetTypeID(), at.doubleValue.isFinite,
      at.doubleValue > 0
    else { return nil }
    var deviceId: Int?
    if let id = dict["deviceId"] as? NSNumber, CFGetTypeID(id) != CFBooleanGetTypeID(), id.intValue >= 0 {
      deviceId = id.intValue
    }
    var detail: [String: String] = [:]
    for (key, value) in (dict["detail"] as? [String: Any]) ?? [:] where detailKeys.contains(key) {
      if let text = value as? String {
        detail[key] = String(text.prefix(maxValue))
      } else if let number = value as? NSNumber {
        detail[key] = CFGetTypeID(number) == CFBooleanGetTypeID() ? String(number.boolValue) : "\(number)"
      }
    }
    return PageStep(step: step, at: Date(timeIntervalSince1970: at.doubleValue / 1000), deviceId: deviceId, detail: detail)
  }

  /// The camera of a grant path `live/<cameraId>/<deliveryId>`, so lines before the page speaks are still tagged.
  public static func deviceId(fromGrantPath path: String) -> Int? {
    let parts = path.split(separator: "/")
    guard parts.count == 3, parts[0] == "live", let id = Int(parts[1]), id >= 0 else { return nil }
    return id
  }
}

extension Dictionary {
  fileprivate func mapKeys<T: Hashable>(_ transform: (Key) -> T) -> [T: Value] {
    Dictionary<T, Value>(uniqueKeysWithValues: map { (transform($0.key), $0.value) })
  }
}
