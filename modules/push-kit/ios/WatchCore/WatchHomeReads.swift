import Foundation

/// How the watch's home reads the hub again after a run (planning#1389). A refused run (`stale`) used to restart the
/// whole list read, cancelling the one still going; with repeated taps no read ever finished and the row never
/// repainted. The decisions are here, pure; `WatchHomeModel` performs the calls.

/// One list read at a time. A request while one is going is remembered and served by a single follow-up after it ends,
/// never by cancelling the running one.
public struct WatchReadCoalescer: Equatable {
  public enum Decision: Equatable {
    /// Nothing is going: start the read now.
    case start
    /// A read is going: it was noted, the follow-up will cover this request.
    case coalesced
  }

  public private(set) var inFlight = false
  private var followUp = false
  private var followUpQuiet = true
  /// After `finish()` returned true: whether the follow-up read is quiet (every request it covers was).
  public private(set) var nextQuiet = false

  public init() {}

  /// `quiet`: a re-read the person did not ask for (the pending-run loop): it must not show the refresh spinner or bump
  /// the thumbnail epoch. A loud request folded into a quiet one makes the follow-up loud.
  public mutating func request(quiet: Bool = false) -> Decision {
    if inFlight {
      followUp = true
      if !quiet { followUpQuiet = false }
      return .coalesced
    }
    inFlight = true
    return .start
  }

  /// The running read ended. True when requests arrived meanwhile: the caller starts exactly one more read (which
  /// stays in flight), quiet or not as `nextQuiet` says.
  public mutating func finish() -> Bool {
    if followUp {
      followUp = false
      nextQuiet = followUpQuiet
      followUpQuiet = true
      return true
    }
    inFlight = false
    return false
  }

  /// The scene ended and the read was cancelled: nothing is going and nothing is owed.
  public mutating func reset() {
    inFlight = false
    followUp = false
    followUpQuiet = true
  }
}

/// Which task owns a row's pending flag. A task that was replaced (cancelled by a newer one for the same row) must not
/// clear the flag the newer one set.
public struct WatchRowReadTokens: Equatable {
  private var current: [String: Int] = [:]
  private var counter = 0

  public init() {}

  /// A new owner for the row; every earlier token of that row is stale from now on.
  public mutating func begin(_ id: String) -> Int {
    counter += 1
    current[id] = counter
    return counter
  }

  /// The owner ended. True only when it is still the row's current owner (the flag is then its to clear).
  public mutating func end(_ id: String, token: Int) -> Bool {
    guard current[id] == token else { return false }
    current[id] = nil
    return true
  }
}

/// What the home does once a run settled.
public enum WatchSettleAction: Equatable {
  case none
  /// The run handed back the tile: repaint the row from it, at once.
  case repaint(WatchTile)
  /// Read again only this device (a `stale` or `changed-meanwhile` refusal: the row shows an old state).
  case rereadDevice(Int)
  /// The whole list is out of date (the tile is not linked any more): one coalesced list read.
  case refreshAll
}

public enum WatchHomeSettle {
  /// `stale` and `changed-meanwhile` re-read the one device the tile is (a tile that is not a device falls back to the list); `notLinked`
  /// refreshes the list. A success repaints from `next`; `pending` rereads are the model's own loop.
  public static func action(for tile: WatchTile, outcome: WatchRunOutcome) -> WatchSettleAction {
    switch outcome {
    case .done(let next, _): return next.map(WatchSettleAction.repaint) ?? .none
    case .refused(.stale), .refused(.changedMeanwhile):
      if case .device(let id) = tile.ref { return .rereadDevice(id) }
      return .refreshAll
    case .refused(.notLinked): return .refreshAll
    case .refused, .unavailable, .unpaired: return .none
    }
  }

  /// An action tap on a row is ignored while its run or its re-read is pending: a second one would run against the state
  /// the row has not caught up with yet, and be refused `stale` again. Opening the detail page sends nothing, so it stays
  /// open (`extra` is the additional action the tap asked for, nil for the primary).
  public static func tapAllowed(awaiting: Bool, extra: WatchTileExtra? = nil) -> Bool {
    !awaiting || extra?.opensDetail == true
  }
}
