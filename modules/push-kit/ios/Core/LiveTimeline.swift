import Foundation

/// One live open, timed from the notification expand, or from the tap when live starts on a tap (planning#1314). Pure: the clock is passed in, so a spec drives it.
///
/// The extension marks its own steps (the grant exchange, the web view's navigation) and merges what the live page
/// posts to `dominevoLiveTiming` (offer, answer, ICE, first picture). An HLS open (planning#1359) marks its own on the
/// same line: `hls-session-start`, `hls-session-end`, `hls-playlist`, `hls-first-part`, then the same `first-frame`,
/// and `hls-fallback` with its reason when it gave way to the page. Each mark is one `step` line; the open ends in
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
    "embed-boot", "offer-sent", "answer-received", "ice-connected", "dtls-connected", "first-frame", "retry",
    "failure",
  ]
  /// Detail keys a page step may carry: everything else is dropped, so a stray field never reaches a log.
  static let detailKeys: Set<String> = [
    "target", "width", "height", "pair", "localType", "remoteType", "protocol", "step", "reason", "attempt", "state",
    "ms", "pageMs",
  ]
  static let maxValue = 60

  public private(set) var deviceId: Int?
  /// When the notification was expanded: the origin until the viewer taps, and always the origin when the live view
  /// starts without a tap (the only thing the push has).
  private let expandAt: Date
  private var tapAt: Date?
  private var firsts: [(step: String, at: Date)] = []
  private var firstDetail: [String: String] = [:]
  private var counts: [String: Int] = [:]
  private var lastT = 0
  private var lastStep: String?
  private var lastFailure: String?
  private var finished = false
  /// `wifi`, `cellular`, `wired`, `other` or `offline`; set by the extension when its path monitor has answered.
  public var network: String?
  /// `hls` or `webrtc`, set only for an open the hub offered HLS for (planning#1359): what played, or was last tried.
  /// An open that was never offered HLS names none, as before.
  public var transport: String?
  /// Why an open the hub offered HLS for went to the page without trying it (`fell-back`, `bad-offer`, …); such an
  /// open names `webrtc` as its transport, so the two are told apart from one that was never offered HLS.
  public var hlsSkipped: String?

  /// An open timed from the tap alone (the expand moment is unknown).
  public init(tapAt: Date, deviceId: Int? = nil) {
    self.expandAt = tapAt
    self.tapAt = tapAt
    self.expandKnown = false
    self.deviceId = deviceId
  }

  /// An open that starts at the notification's expand: the origin until `tapped(at:)`.
  public init(expandAt: Date, deviceId: Int? = nil) {
    self.expandAt = expandAt
    self.expandKnown = true
    self.deviceId = deviceId
  }

  private let expandKnown: Bool

  public var isFinished: Bool { finished }

  /// The viewer asked for the live pane: from now on `t` counts from this moment. Once only.
  public func tapped(at date: Date) {
    guard !finished, tapAt == nil else { return }
    tapAt = date
  }

  private var origin: Date { tapAt ?? expandAt }

  /// Milliseconds since the origin (the tap, else the expand); negative for what happened before the tap.
  func ms(_ date: Date) -> Int { Int((date.timeIntervalSince(origin) * 1000).rounded()) }

  /// Records a step. A first picture ends the open with its summary, so the result is one line, or two.
  /// After the summary nothing is recorded: a late ICE change belongs to a view that already played.
  public func mark(_ step: String, at: Date, deviceId: Int? = nil, detail: [String: String] = [:]) -> [Line] {
    guard !finished else { return [] }
    if let deviceId { self.deviceId = deviceId }
    let t = ms(at)
    let seen = counts[step, default: 0]
    counts[step] = seen + 1
    lastStep = step
    if seen == 0 {
      firsts.append((step, at))
      firstDetail.merge(detail.mapKeys { "\(step.replacingOccurrences(of: "-", with: "_"))_\($0)" }) { _, new in new }
    }
    if step == "failure" { lastFailure = detail["step"] ?? "unknown" }
    var metadata = detail
    metadata["step"] = step
    metadata["t"] = String(t)
    metadata["since"] = String(max(0, t - lastT))
    metadata["origin"] = tapAt == nil ? "expand" : "tap"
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
    for (step, date) in firsts { metadata["t_" + step.replacingOccurrences(of: "-", with: "_")] = String(ms(date)) }
    if let tapAt, expandKnown { metadata["t_expand_to_tap"] = String(Int((tapAt.timeIntervalSince(expandAt) * 1000).rounded())) }
    metadata["origin"] = tapAt == nil ? "expand" : "tap"
    if let network { metadata["network"] = network }
    if let transport { metadata["transport"] = transport }
    if let hlsSkipped { metadata["hls_skipped"] = hlsSkipped }
    if let lastStep { metadata["lastStep"] = lastStep }
    if let start = firsts.first(where: { $0.step == "pass-start" }), let end = firsts.first(where: { $0.step == "pass-end" }) {
      metadata["pass_ms"] = String(max(0, Int((end.at.timeIntervalSince(start.at) * 1000).rounded())))
    }
    if let start = firsts.first(where: { $0.step == "hls-session-start" }),
      let end = firsts.first(where: { $0.step == "hls-session-end" })
    {
      metadata["hls_session_ms"] = String(max(0, Int((end.at.timeIntervalSince(start.at) * 1000).rounded())))
    }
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
    var previous = (tapAt == nil ? "expand" : "tap", 0)
    var best: (label: String, ms: Int)?
    // What happened before the origin (the pass fetched at expand) is reported on its own, not as a gap.
    let points = firsts.map { ($0.step, ms($0.at)) }.filter { $0.1 >= 0 }.sorted(by: { $0.1 < $1.1 })
    for point in points + [("end", total)] {
      let gap = point.1 - previous.1
      if best == nil || gap > best!.ms { best = ("\(previous.0)>\(point.0)", gap) }
      previous = point
    }
    return best
  }

  /// The path the open ran over, from the facts a path monitor reports (no address, no interface name).
  public static func networkLabel(satisfied: Bool, wifi: Bool, cellular: Bool, wired: Bool) -> String {
    guard satisfied else { return "offline" }
    if wifi { return "wifi" }
    if cellular { return "cellular" }
    return wired ? "wired" : "other"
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

}

extension Dictionary {
  fileprivate func mapKeys<T: Hashable>(_ transform: (Key) -> T) -> [T: Value] {
    Dictionary<T, Value>(uniqueKeysWithValues: map { (transform($0.key), $0.value) })
  }
}
