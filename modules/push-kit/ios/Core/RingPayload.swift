import CryptoKit
import Foundation

/// What a ring push asks for. A push that is not a well-formed ring is still a
/// push the system delivered as a call, so the caller has to report something:
/// `RingPayload.parse` never throws, it answers `.invalid` with the reason.
public enum RingOperation: String, Equatable {
  /// Someone pressed the doorbell: ring.
  case ring
  /// The ring is over elsewhere (answered on another phone, timed out on the hub).
  case cancel
}

/// One doorbell ring, as it travels in a call-type push (planning#972).
///
/// Wire shape, sealed or in the clear, under the key `ring`:
/// `{ v: 1, op: "ring" | "cancel", cid, dev, nam?, hub?, exp?, rsn? }`.
/// `cid` is the hub's event id: every device that rings for one press carries
/// the same `cid`, and a cancel names it.
public struct RingPayload: Equatable {
  public static let version = 1
  /// A ring nobody answered stops on its own after this long when the push names no expiry.
  public static let defaultRingSeconds: TimeInterval = 30
  /// The longest a push may keep the phone ringing, whatever it asks for.
  public static let maxRingSeconds: TimeInterval = 60

  public let operation: RingOperation
  /// The hub's event id for the press.
  public let callId: String
  /// The camera (device id on the hub) the live view opens on.
  public let deviceId: Int
  /// The name shown as the caller; absent means the app's generic label.
  public let displayName: String?
  /// Which saved hub the camera lives on (the hub's own id), when the app has several.
  public let hubId: String?
  /// When the hub stops considering the ring live.
  public let expiresAt: Date?
  /// Why a cancel was sent (`answered-elsewhere`, `timeout`, ...). Log only.
  public let reason: String?

  public init(
    operation: RingOperation, callId: String, deviceId: Int, displayName: String?, hubId: String?,
    expiresAt: Date?, reason: String?
  ) {
    self.operation = operation
    self.callId = callId
    self.deviceId = deviceId
    self.displayName = displayName
    self.hubId = hubId
    self.expiresAt = expiresAt
    self.reason = reason
  }

  public enum Invalid: String, Equatable {
    case notARing = "not-a-ring"
    case decryptionFailed = "decryption-failed"
    case malformed = "malformed"
    case unsupportedVersion = "unsupported-version"
  }

  public enum Parsed: Equatable {
    case ring(RingPayload)
    case invalid(Invalid)
  }

  /// `decrypt` receives the sealed string (`enc` / `e`) and returns the plaintext JSON bytes.
  public static func parse(userInfo: [AnyHashable: Any], decrypt: (String) throws -> Data) -> Parsed {
    var root = userInfo.reduce(into: [String: Any]()) { result, pair in
      if let key = pair.key as? String { result[key] = pair.value }
    }
    if let sealed = (root["enc"] as? String) ?? (root["e"] as? String), !sealed.isEmpty {
      guard let plaintext = try? decrypt(sealed) else { return .invalid(.decryptionFailed) }
      guard let blob = try? JSONSerialization.jsonObject(with: plaintext) as? [String: Any] else {
        return .invalid(.malformed)
      }
      root = blob
    }
    guard let ring = root["ring"] as? [String: Any] else { return .invalid(.notARing) }
    guard let version = (ring["v"] as? NSNumber)?.intValue else { return .invalid(.malformed) }
    guard version == RingPayload.version else { return .invalid(.unsupportedVersion) }
    guard let rawOperation = ring["op"] as? String, let operation = RingOperation(rawValue: rawOperation),
      let callId = ring["cid"] as? String, isSafeIdentifier(callId),
      let deviceId = (ring["dev"] as? NSNumber)?.intValue, deviceId > 0
    else { return .invalid(.malformed) }
    let name = (ring["nam"] as? String).flatMap { text -> String? in
      let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
      return trimmed.isEmpty ? nil : String(trimmed.prefix(80))
    }
    let hubId = (ring["hub"] as? String).flatMap { isSafeIdentifier($0) ? $0 : nil }
    let expiresAt = (ring["exp"] as? NSNumber).map { Date(timeIntervalSince1970: $0.doubleValue / 1000) }
    return .ring(
      RingPayload(
        operation: operation, callId: callId, deviceId: deviceId, displayName: name, hubId: hubId,
        expiresAt: expiresAt, reason: ring["rsn"] as? String))
  }

  /// An id that ends up in a route: short, and nothing that could steer a path or a query.
  static func isSafeIdentifier(_ value: String) -> Bool {
    guard !value.isEmpty, value.count <= 128 else { return false }
    return value.unicodeScalars.allSatisfy { scalar in
      CharacterSet.alphanumerics.contains(scalar) || scalar == "-" || scalar == "_" || scalar == "." || scalar == ":"
    }
  }

  /// The system call id of a ring. Derived from the event id, so the same press
  /// reported twice (a redelivered push) is one call, and a cancel finds it.
  public var callUUID: UUID { RingPayload.callUUID(for: callId) }

  public static func callUUID(for callId: String) -> UUID {
    var bytes = Array(SHA256.hash(data: Data("dominevo-ring:\(callId)".utf8)).prefix(16))
    bytes[6] = (bytes[6] & 0x0F) | 0x50  // version 5 shape: name-derived
    bytes[8] = (bytes[8] & 0x3F) | 0x80
    return UUID(
      uuid: (
        bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7],
        bytes[8], bytes[9], bytes[10], bytes[11], bytes[12], bytes[13], bytes[14], bytes[15]
      ))
  }

  /// How long the phone may ring from `now`: zero when the ring already expired.
  public func ringSeconds(now: Date = Date()) -> TimeInterval {
    guard let expiresAt = expiresAt else { return RingPayload.defaultRingSeconds }
    return min(max(expiresAt.timeIntervalSince(now), 0), RingPayload.maxRingSeconds)
  }
}

/// The call the user answered, kept until the JS side reads it once. A call
/// answered while the app was not running reaches JS only this way.
public struct AnsweredRing: Equatable {
  public let callId: String
  public let deviceId: Int
  public let hubId: String?
  public let at: Date

  public init(callId: String, deviceId: Int, hubId: String?, at: Date) {
    self.callId = callId
    self.deviceId = deviceId
    self.hubId = hubId
    self.at = at
  }
}

public struct AnsweredRingStore {
  /// An answer nobody consumed within this window is stale: opening a camera
  /// with the microphone on minutes later is not what the user asked for.
  public static let timeToLive: TimeInterval = 60

  private let defaults: UserDefaults
  private let key: String

  public init(defaults: UserDefaults, servicePrefix: String) {
    self.defaults = defaults
    self.key = "\(servicePrefix).answeredRing"
  }

  public func write(_ ring: AnsweredRing) {
    var entry: [String: Any] = ["cid": ring.callId, "dev": ring.deviceId, "at": ring.at.timeIntervalSince1970]
    if let hubId = ring.hubId { entry["hub"] = hubId }
    defaults.set(entry, forKey: key)
  }

  public func clear() { defaults.removeObject(forKey: key) }

  /// Removes the entry only while it is the one of `callId`.
  public func clear(callId: String) {
    if defaults.dictionary(forKey: key)?["cid"] as? String == callId { clear() }
  }

  /// Reads AND removes. A stale or unreadable entry is removed and reported as none.
  public func consume(now: Date = Date()) -> AnsweredRing? {
    defer { defaults.removeObject(forKey: key) }
    guard let raw = defaults.dictionary(forKey: key), let at = raw["at"] as? Double,
      let callId = raw["cid"] as? String, let deviceId = raw["dev"] as? Int
    else { return nil }
    let written = Date(timeIntervalSince1970: at)
    guard now.timeIntervalSince(written) <= AnsweredRingStore.timeToLive else { return nil }
    return AnsweredRing(callId: callId, deviceId: deviceId, hubId: raw["hub"] as? String, at: written)
  }
}
