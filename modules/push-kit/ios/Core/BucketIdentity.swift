import Foundation

/// The closed glyph list a bucket may carry (`bi` = `glyph:<name>`). `artifact:<id>` is an image (`BucketArtifactIcon`) and an unknown
/// name is not guessed at: neither resolves to a glyph.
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

/// `artifact:<id>` of a group icon: the hub artifact the service extension fetches and caches. Any other shape,
/// the retired `asset:<hash>` included, is no image.
public enum BucketArtifactIcon {
  public static func id(icon: String?) -> String? {
    guard let icon = icon, icon.hasPrefix(HubRoute.artifactPrefix) else { return nil }
    let id = String(icon.dropFirst(HubRoute.artifactPrefix.count))
    return BucketImageStore.isValidId(id) ? id : nil
  }
}

/// A bucket as the notification shows it: a name, an optional glyph or fetched image and a fill colour.
public struct BucketIdentity: Equatable {
  public static let defaultColor = "#3B82F6"

  public let id: String
  public let name: String
  public let glyph: BucketGlyph?
  /// `#RRGGBB`.
  public let colorHex: String
  /// Artifact id of the group's own image (`artifact:<id>`); drawn when the app has that file, else the glyph.
  public let imageId: String?

  public init(id: String, name: String, glyph: BucketGlyph?, colorHex: String, imageId: String? = nil) {
    self.id = id
    self.name = name
    self.glyph = glyph
    self.colorHex = colorHex
    self.imageId = imageId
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
    if let imageId = imageId { value["a"] = imageId }
    return value
  }

  /// The bucket a service extension left in `userInfo`; nil when none, or without a name.
  public init?(userInfo: [AnyHashable: Any]) {
    guard let value = userInfo[PushKitUserInfo.bucket] as? [String: String], let name = value["n"], !name.isEmpty
    else { return nil }
    self.init(
      id: "", name: name, glyph: value["g"].flatMap { BucketGlyph(rawValue: $0) },
      colorHex: BucketIdentity.validColor(value["c"]) ?? BucketIdentity.defaultColor,
      imageId: value["a"].flatMap { BucketImageStore.isValidId($0) ? $0 : nil })
  }
}

/// What the sealed part of a push says about its bucket. The size shrink drops `bn`, `bi` and `bc` together (step `no-bucket-look`); the id
/// survives every step, so every field but the id may be missing.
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

  /// The look the push itself carries. No name means nothing to show as the sender: nil, and the notification stays
  /// plain. A push trimmed past `no-bucket-look` reaches here already swapped for the full payload (`PushMore`).
  public func resolve() -> BucketIdentity? {
    guard let name = nonEmpty(name) else { return nil }
    return BucketIdentity(
      id: id, name: name, glyph: BucketGlyph.parse(icon: icon),
      colorHex: BucketIdentity.validColor(color) ?? BucketIdentity.defaultColor, imageId: BucketArtifactIcon.id(icon: icon))
  }

  private func nonEmpty(_ value: String?) -> String? {
    guard let value = value, !value.isEmpty else { return nil }
    return value
  }
}
