import Foundation

/// The phone's choice of live protocol, mirrored from the app's settings so that a ring can read it before any
/// JavaScript runs. It lives in the app's own defaults, readable from the first unlock on. Nothing stored: `webrtc`.
public struct LiveProtocolChoice {
  static let key = "push-kit.ring.liveProtocol"
  private let defaults: UserDefaults

  public init(defaults: UserDefaults = .standard) { self.defaults = defaults }

  /// The words are the settings' own (`webrtc`, `hub`). `false`: not one of them, and nothing changes.
  @discardableResult
  public func set(_ word: String) -> Bool {
    guard word == "webrtc" || word == "hub" else { return false }
    defaults.set(word, forKey: Self.key)
    return true
  }

  public var isHub: Bool { defaults.string(forKey: Self.key) == "hub" }
}
