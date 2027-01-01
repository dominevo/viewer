/// Which windows a probe reports and in what order (planning#1777). Without UIKit, so `swift test` runs it.
public struct ProbedRect: Equatable {
  public let x: Double
  public let y: Double
  public let width: Double
  public let height: Double
  public init(x: Double, y: Double, width: Double, height: Double) {
    self.x = x
    self.y = y
    self.width = width
    self.height = height
  }
}

/// Does the window's frame hold the whole screen? Half a point of rounding is allowed.
public func coversScreen(window: ProbedRect, screen: ProbedRect) -> Bool {
  window.x <= screen.x + 0.5 && window.y <= screen.y + 0.5
    && window.x + window.width >= screen.x + screen.width - 0.5
    && window.y + window.height >= screen.y + screen.height - 0.5
}

/// The positions of `levels` from the top down. UIKit lists windows back to front, and a higher level is above
/// whatever the list says.
public func topDownOrder(levels: [Double]) -> [Int] {
  levels.indices.sorted { a, b in levels[a] != levels[b] ? levels[a] > levels[b] : a > b }
}
