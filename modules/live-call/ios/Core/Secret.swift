/// A ticket, a talk session or an SDP. However it is printed, logged or reflected, it says nothing of itself.
public struct Secret: Equatable, Sendable, CustomStringConvertible, CustomDebugStringConvertible, CustomReflectable {
  /// For the wire, and for nothing else.
  public let exposed: String

  public init(_ value: String) { exposed = value }

  public var description: String { "(secret)" }
  public var debugDescription: String { "(secret)" }
  public var customMirror: Mirror { Mirror(self, children: []) }
}
