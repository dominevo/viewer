import Foundation

/// What the hub said about the delivery itself, as the service extension hands it over in the clear `userInfo` (the
/// payload is sealed): when it was sent, how long it stays worth acting on, the event kind and whether the camera was
/// asleep. Every field is optional: an older hub, or a trimmed push, sends none of them.
public struct DeliveryFacts: Equatable {
  public let sentAt: Date?
  public let ttlSeconds: Double?
  public let kind: String?
  /// nil is "unknown", never "awake".
  public let asleep: Bool?
  /// The device the notification is about (a camera, a lock, a sensor); nil when it names none.
  public let deviceId: Int?

  public init(
    sentAt: Date? = nil, ttlSeconds: Double? = nil, kind: String? = nil, asleep: Bool? = nil, deviceId: Int? = nil
  ) {
    self.sentAt = sentAt
    self.ttlSeconds = ttlSeconds
    self.kind = kind
    self.asleep = asleep
    self.deviceId = deviceId
  }

  public static let unknown = DeliveryFacts()
}

public enum DeliveryHandOver {
  /// The `userInfo` value to set, nil when the payload carried none of the facts. Epoch ms and seconds travel as
  /// numbers; the plist the system keeps them in has no null, so an absent fact is an absent key.
  public static func userInfoValue(for payload: PushPayload) -> [String: Any]? {
    var value: [String: Any] = [:]
    if let sentAt = payload.sentAtMs { value["sentAt"] = sentAt }
    if let ttl = payload.ttlSeconds { value["ttl"] = ttl }
    if let kind = payload.eventKind { value["kind"] = kind }
    if let asleep = payload.asleep { value["asleep"] = asleep }
    if let deviceId = payload.deviceId { value["deviceId"] = deviceId }
    return value.isEmpty ? nil : value
  }

  public static func facts(fromUserInfo userInfo: [AnyHashable: Any]) -> DeliveryFacts {
    guard let raw = userInfo[PushKitUserInfo.delivery] as? [String: Any] else { return .unknown }
    func positive(_ key: String) -> Double? {
      guard let number = raw[key] as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
      let value = number.doubleValue
      return value.isFinite && value > 0 ? value : nil
    }
    return DeliveryFacts(
      sentAt: positive("sentAt").map { Date(timeIntervalSince1970: $0 / 1000) }, ttlSeconds: positive("ttl"),
      kind: (raw["kind"] as? String).flatMap { $0.isEmpty ? nil : $0 }, asleep: raw["asleep"] as? Bool,
      deviceId: positive("deviceId").flatMap { Int(exactly: $0) })
  }
}
