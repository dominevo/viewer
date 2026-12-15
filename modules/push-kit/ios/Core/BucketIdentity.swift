import Foundation

/// The closed glyph list a bucket may carry (`bi` = `glyph:<name>`). `asset:<id>` is reserved and an unknown name is
/// not guessed at: both resolve to no glyph, and the notification keeps the app icon.
public enum BucketGlyph: String, CaseIterable, Equatable {
  case bell, shield, alarm, home, camera, door, package, car, flame, droplet, thermometer, users, star, megaphone, gear

  public var symbolName: String {
    switch self {
    case .bell: return "bell.fill"
    case .shield: return "shield.fill"
    case .alarm: return "alarm.fill"
    case .home: return "house.fill"
    case .camera: return "video.fill"
    case .door: return "door.left.hand.closed"
    case .package: return "shippingbox.fill"
    case .car: return "car.fill"
    case .flame: return "flame.fill"
    case .droplet: return "drop.fill"
    case .thermometer: return "thermometer.medium"
    case .users: return "person.2.fill"
    case .star: return "star.fill"
    case .megaphone: return "megaphone.fill"
    case .gear: return "gearshape.fill"
    }
  }

  /// `glyph:<name>` of the closed list; anything else (an asset reference, an http URL, an unknown name) is nil.
  public static func parse(icon: String?) -> BucketGlyph? {
    guard let icon = icon, icon.hasPrefix("glyph:") else { return nil }
    return BucketGlyph(rawValue: String(icon.dropFirst("glyph:".count)))
  }
}

/// A bucket as the notification shows it: a name, an optional glyph and a fill colour.
public struct BucketIdentity: Equatable {
  public static let defaultColor = "#3B82F6"

  public let id: String
  public let name: String
  public let glyph: BucketGlyph?
  /// `#RRGGBB`.
  public let colorHex: String

  public init(id: String, name: String, glyph: BucketGlyph?, colorHex: String) {
    self.id = id
    self.name = name
    self.glyph = glyph
    self.colorHex = colorHex
  }

  /// `#RRGGBB` or nil: a malformed colour is never drawn.
  public static func validColor(_ raw: String?) -> String? {
    guard let raw = raw, raw.count == 7, raw.hasPrefix("#"), raw.dropFirst().allSatisfy({ $0.isHexDigit }) else {
      return nil
    }
    return raw.uppercased()
  }

  /// `rgb` as 0...1 components of `colorHex`.
  public var rgb: (red: Double, green: Double, blue: Double) {
    let digits = colorHex.dropFirst()
    let value = UInt32(digits, radix: 16) ?? 0x3B82F6
    return (Double((value >> 16) & 0xFF) / 255, Double((value >> 8) & 0xFF) / 255, Double(value & 0xFF) / 255)
  }
}

extension BucketIdentity {
  /// The `userInfo` value the service extension hands the content extension (the payload is sealed there).
  public var userInfoValue: [String: String] {
    var value = ["n": name, "c": colorHex]
    if let glyph = glyph { value["g"] = glyph.rawValue }
    return value
  }

  /// The bucket a service extension left in `userInfo`; nil when none, or without a name.
  public init?(userInfo: [AnyHashable: Any]) {
    guard let value = userInfo[PushKitUserInfo.bucket] as? [String: String], let name = value["n"], !name.isEmpty
    else { return nil }
    self.init(
      id: "", name: name, glyph: value["g"].flatMap { BucketGlyph(rawValue: $0) },
      colorHex: BucketIdentity.validColor(value["c"]) ?? BucketIdentity.defaultColor)
  }
}

/// What the sealed part of a push says about its bucket. The size shrink drops `bn`, `bi` and `bc` together; the id
/// survives last, so every field but the id may be missing.
public struct SealedBucket: Equatable {
  public let id: String
  public let name: String?
  public let icon: String?
  public let color: String?

  public init(id: String, name: String?, icon: String?, color: String?) {
    self.id = id
    self.name = name
    self.icon = icon
    self.color = color
  }

  /// A field the push dropped comes from the cache; a field it carried is never second-guessed by the cache. No name
  /// anywhere means nothing to show as the sender: nil, and the notification stays as it was.
  public func resolve(cache: BucketCache?) -> BucketIdentity? {
    let cached = cache?.entry(for: id)
    guard let name = nonEmpty(name) ?? nonEmpty(cached?.name) else { return nil }
    let glyph = icon == nil ? BucketGlyph.parse(icon: cached?.icon) : BucketGlyph.parse(icon: icon)
    let color = BucketIdentity.validColor(color) ?? BucketIdentity.validColor(cached?.color) ?? BucketIdentity.defaultColor
    return BucketIdentity(id: id, name: name, glyph: glyph, colorHex: color)
  }

  private func nonEmpty(_ value: String?) -> String? {
    guard let value = value, !value.isEmpty else { return nil }
    return value
  }
}

public struct BucketCacheEntry: Equatable {
  public let id: String
  public let name: String
  /// `glyph:<name>`, as on the wire.
  public let icon: String?
  public let color: String?

  public init(id: String, name: String, icon: String?, color: String?) {
    self.id = id
    self.name = name
    self.icon = icon
    self.color = color
  }
}

/// id -> name, glyph and colour, in the app group. The app writes it from the hub's bucket list; the service extension
/// reads it for a push whose look was shrunk away. A snapshot, replaced whole.
public struct BucketCache {
  private let defaults: UserDefaults
  private let key: String

  public init(defaults: UserDefaults, servicePrefix: String) {
    self.defaults = defaults
    self.key = "\(servicePrefix).bucketCache"
  }

  public init?(config: PushKitConfig) {
    guard let defaults = UserDefaults(suiteName: config.appGroup) else { return nil }
    self.init(defaults: defaults, servicePrefix: config.servicePrefix)
  }

  public func replace(with entries: [BucketCacheEntry]) {
    var stored: [String: [String: String]] = [:]
    for entry in entries {
      var item = ["n": entry.name]
      if let icon = entry.icon { item["i"] = icon }
      if let color = entry.color { item["c"] = color }
      stored[entry.id] = item
    }
    defaults.set(stored, forKey: key)
  }

  public func entry(for id: String) -> BucketCacheEntry? {
    guard let all = defaults.dictionary(forKey: key) as? [String: [String: String]], let item = all[id],
      let name = item["n"]
    else { return nil }
    return BucketCacheEntry(id: id, name: name, icon: item["i"], color: item["c"])
  }
}
