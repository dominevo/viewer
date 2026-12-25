import Foundation

/// The only thing iOS, Apple and the relay see of a Live Activity (planning#1596): a version, the fingerprint of the key it is
/// sealed for, and the sealed text. The type never changes with the document, so iOS can always decode it: an attributes
/// mismatch would make the start fail without a trace.
public struct LiveSealed: Codable, Hashable, Sendable {
  public let v: Int
  /// Fingerprint of the phone's push key: it also names the hub the activity belongs to.
  public let f: String
  /// The envelope (`Envelope`), like a push's `e`.
  public let e: String

  public init(v: Int = 1, f: String, e: String) {
    self.v = v
    self.f = f
    self.e = e
  }
}

#if os(iOS) && canImport(ActivityKit)
  import ActivityKit

  /// Compiled into the app and into the widget extension: ActivityKit matches the two by the type's NAME, which is also the
  /// `attributes-type` of a start push. Renaming it breaks every hub.
  @available(iOS 16.1, *)
  public struct DominevoLiveAttributes: ActivityAttributes {
    public typealias ContentState = LiveSealed

    public let v: Int
    public let f: String
    public let e: String
  }
#endif
