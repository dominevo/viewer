/// Must the app's JavaScript hand in a pass for a call. The phone asks for its own and renews it; the app helps only
/// when that cannot serve.
public struct PassNeed: Sendable {
  /// So long before its end a handed pass is wanted again.
  static let renewBeforeMs = 60_000
  /// The longest a handed pass is believed to be good.
  public static let livesMaxMs = 3_600_000

  private enum Source { case none, own, handed(endsMs: Int) }

  private var source = Source.none
  /// The phone's last question for its own pass got none, or it cannot ask at all.
  private var cannotAsk = false
  private var isRefused = false
  private var isOutOfReach = false
  private var isOver = false

  public init() {}

  public mutating func own() { take(.own) }
  public mutating func ownFailed() { cannotAsk = true }
  public mutating func handed(endsMs: Int) { take(.handed(endsMs: endsMs)) }
  /// The hub refused the token in use.
  public mutating func refused() { isRefused = true }
  /// No address of the pass in use leads to the hub.
  public mutating func reach(isOut: Bool) { isOutOfReach = isOut }
  /// The call is over, or the hub said that no pass will serve it.
  public mutating func over() { isOver = true }

  private mutating func take(_ next: Source) {
    source = next
    isRefused = false
    isOutOfReach = false
    if case .own = next { cannotAsk = false }
  }

  public func needs(now: Int) -> Bool {
    if isOver { return false }
    switch source {
    case .none: return cannotAsk
    case .own: return isOutOfReach || (isRefused && cannotAsk)
    case .handed(let endsMs): return isOutOfReach || isRefused || now >= endsMs - Self.renewBeforeMs
    }
  }

  /// When `needs` turns true by time alone.
  public func nextMs(now: Int) -> Int? {
    guard !needs(now: now), !isOver, case .handed(let endsMs) = source else { return nil }
    return endsMs - Self.renewBeforeMs
  }
}
