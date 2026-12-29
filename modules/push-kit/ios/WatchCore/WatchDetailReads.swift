import Foundation

/// Which read of a device's detail page counts (planning#1735). A newer one takes the place of the one before; a read
/// that waits for a command to take effect (a slow lock that is still moving) is not replaced by a refresh of the home:
/// it reads the detail again by itself, and the row's spinner stands until it has seen the change.
public struct WatchDetailReads: Equatable {
  private var generation = 0
  private var awaited: Int?

  public init() {}

  /// A plain read, in the place of whatever was going.
  public mutating func begin() -> Int {
    generation += 1
    awaited = nil
    return generation
  }

  /// The repeated read after a command the hub answered "still moving".
  public mutating func beginAwaited() -> Int {
    generation += 1
    awaited = generation
    return generation
  }

  public func isCurrent(_ token: Int) -> Bool { token == generation }

  /// The awaited read ended. False when another took its place: the spinner is then no longer its own to end.
  public mutating func end(_ token: Int) -> Bool {
    guard awaited == token else { return false }
    awaited = nil
    return true
  }

  /// The page is left: nothing is awaited and no answer still on its way counts.
  public mutating func stop() { _ = begin() }

  /// The home was refreshed: the detail is read with it, unless a command is still awaited.
  public var followsHome: Bool { awaited == nil }
}
