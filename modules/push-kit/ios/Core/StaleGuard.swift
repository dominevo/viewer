import Foundation

/// A counter that tells a late answer from a current one: take `current` before starting async work, `advance`
/// when the work's target changes, and drop the answer when `isCurrent` is false.
public struct StaleGuard {
  public private(set) var current = 0
  public init() {}
  public mutating func advance() { current += 1 }
  public func isCurrent(_ token: Int) -> Bool { token == current }
}
