import Foundation

/// Whether a touch on a control of the opened notification was a tap (planning#1618). The scroll of that notification belongs
/// to the system, outside the extension: it never cancels the extension's touch, and the content follows the finger, so at the
/// end of a scroll the finger is still inside the button it started on. Pure; `TapGuard` feeds it.
public struct TapRule: Equatable {
  public struct Point: Equatable {
    public let x: Double
    public let y: Double
    public init(x: Double, y: Double) {
      self.x = x
      self.y = y
    }
    func distance(to other: Point) -> Double { hypot(x - other.x, y - other.y) }
  }

  /// Where the finger is and where the notification's content starts, both on the SCREEN as far as the system tells.
  public struct Sample: Equatable {
    public let finger: Point
    public let content: Point
    public init(finger: Point, content: Point) {
      self.finger = finger
      self.content = content
    }
    /// The finger as the button sees it.
    var fingerInContent: Point { Point(x: finger.x - content.x, y: finger.y - content.y) }
  }

  /// How far a tapping finger may roll. Less than the 10 points at which the system starts to scroll: iOS 18 does not tell the
  /// extension that its content moves, so those first points are all it sees of a scroll there.
  public static let fingerSlop = 8.0
  /// How far the content may move under a finger that is down. The rounding of its place on the screen, nothing more. iOS 26
  /// gives the content's real place, iOS 18 always the same one.
  public static let contentSlop = 2.0

  private let start: Sample
  /// Once false it stays false: a finger that comes back to where it started has still scrolled.
  public private(set) var isTap = true

  public init(start: Sample) { self.start = start }

  public mutating func move(to sample: Sample) {
    let stays = start.finger.distance(to: sample.finger) <= Self.fingerSlop
      && start.fingerInContent.distance(to: sample.fingerInContent) <= Self.fingerSlop
      && start.content.distance(to: sample.content) <= Self.contentSlop
    if !stays { isTap = false }
  }

  /// The system took the touch, or what is under the finger was replaced.
  public mutating func drop() { isTap = false }
}
