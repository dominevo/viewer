import Foundation

/// What a call push is, before anything is reported (planning#1305). The phone has ONE call-push registry: a doorbell
/// ring and a household walkie wake arrive on the same channel, both sealed in `e`, and only the opened plaintext says
/// which one it is (`kind: "walkie"` for a wake; a ring carries a `ring` block). The phone's key opens it once.
public enum CallPushRoute: Equatable {
  case ring(RingPayload.Parsed)
  case walkie(WalkieWakeParsed)

  /// `decrypt` is called at most once. A push that cannot be opened is a ring verdict (`decryption-failed`): either
  /// way the platform is owed a reported call, and the ring path reports and ends it.
  public static func route(userInfo: [AnyHashable: Any], decrypt: (String) throws -> Data) -> CallPushRoute {
    let root = userInfo.reduce(into: [String: Any]()) { result, pair in
      if let key = pair.key as? String { result[key] = pair.value }
    }
    guard let sealed = (root["e"] as? String) ?? (root["enc"] as? String), !sealed.isEmpty else {
      return .ring(RingPayload.parse(userInfo: userInfo, decrypt: decrypt))
    }
    guard let plain = try? decrypt(sealed) else { return .ring(.invalid(.decryptionFailed)) }
    let opened: (String) throws -> Data = { _ in plain }
    let kind = ((try? JSONSerialization.jsonObject(with: plain)) as? [String: Any])?["kind"] as? String
    if kind == "walkie" { return .walkie(WalkieWire.parseWake(userInfo: userInfo, decrypt: opened)) }
    return .ring(RingPayload.parse(userInfo: userInfo, decrypt: opened))
  }
}

/// What the phone does with a walkie wake it was handed: the call is ALWAYS reported (the system punishes a call push
/// that is not), and ends at once when it cannot be played.
/// How long a walkie call may ring unanswered. A call nobody answers must end, or it counts as a live call for ever
/// and every later wake is reported as busy.
public enum WalkieCallTimeout {
  public static let seconds: TimeInterval = 30

  /// The timer fired for `uuid`: end the call only while it is still ringing (live and not the answered one).
  public static func shouldExpire(_ uuid: UUID, live: Set<UUID>, answered: UUID?) -> Bool {
    live.contains(uuid) && answered != uuid
  }
}

public enum WalkieCallDecision: Equatable {
  case ring(WalkieIncoming)
  /// Report a call for this push, then end it. `why` is logged.
  case reportThenEnd(speaker: String?, why: String)

  public static func decide(
    _ parsed: WalkieWakeParsed, doNotDisturb: Bool, busy: Bool, mayRing: Bool
  ) -> WalkieCallDecision {
    switch parsed {
    case .invalid(let why): return .reportThenEnd(speaker: nil, why: why.rawValue)
    case .voice(let voice):
      if !mayRing { return .reportThenEnd(speaker: nil, why: "nobody signed in on this hub") }
      if doNotDisturb { return .reportThenEnd(speaker: voice.speakerName, why: "do not disturb") }
      if busy { return .reportThenEnd(speaker: voice.speakerName, why: "busy") }
      return .ring(voice)
    }
  }
}
