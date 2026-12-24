import Foundation

/// One opaque colour of the palette, as the 0xRRGGBB the theme tokens spell. Core has no UIKit / SwiftUI, so each target
/// converts this to its own colour type (`UIColor` in the content extension, `Color` on the watch).
public struct PaletteColor: Equatable {
  public let hex: UInt32

  public init(_ hex: UInt32) { self.hex = hex }

  public var red: Double { Double((hex >> 16) & 0xFF) / 255 }
  public var green: Double { Double((hex >> 8) & 0xFF) / 255 }
  public var blue: Double { Double(hex & 0xFF) / 255 }

  /// This colour at `amount` (0...1) laid over `base`, as an opaque colour: a tile tinted with its category colour at 22%
  /// over the surface, without a translucent layer whose result would depend on what is behind it.
  public func mixed(over base: PaletteColor, amount: Double) -> PaletteColor {
    let t = min(max(amount, 0), 1)
    func channel(_ shift: UInt32) -> UInt32 {
      let top = Double((hex >> shift) & 0xFF), bottom = Double((base.hex >> shift) & 0xFF)
      return UInt32((top * t + bottom * (1 - t)).rounded())
    }
    return PaletteColor(channel(16) << 16 | channel(8) << 8 | channel(0))
  }
}

public enum PaletteScheme: Equatable {
  case dark, light

  public var palette: Palette { self == .dark ? Palette.dark : Palette.light }
}

/// A status colour a category resolves to. The one place a category is turned into a token (planning#1350).
public enum PaletteRole: Equatable, Sendable {
  case warning, success, danger, info, primary, heat, live, favourite

  public func color(in palette: Palette) -> PaletteColor {
    switch self {
    case .warning: return palette.warning
    case .success: return palette.success
    case .danger: return palette.danger
    case .info: return palette.info
    case .primary: return palette.primary
    case .heat: return palette.heat
    case .live: return palette.live
    case .favourite: return palette.favourite
    }
  }

  /// Opaque fill and the ink put on it (a filled chip): `live` has no pair of its own and reads as the info pair.
  public func fillPair(in palette: Palette) -> (fill: PaletteColor, on: PaletteColor) {
    switch self {
    case .warning: return (palette.warningFill, palette.warningOn)
    case .success: return (palette.successFill, palette.successOn)
    case .danger, .favourite: return (palette.dangerFill, palette.dangerOn)
    case .info, .live: return (palette.infoFill, palette.infoOn)
    case .primary: return (palette.primaryFill, palette.primaryOn)
    case .heat: return (palette.heatFill, palette.heatOn)
    }
  }

  /// The pair of a LIT device whose tone is this role (`GlyphTone.fillPair`): its icon tile, its primary button, its selected
  /// chip. `fillPair` is for what is not a device: a background or an accent a person picked.
  public func tonePair(in palette: Palette) -> (fill: PaletteColor, on: PaletteColor) { GlyphTone(role: self).fillPair(in: palette) }
}

/// What a device is, for colour: derived from the two vocabularies the native side already receives, a control chip's
/// `family` ("lock", "light", "switch"...) and a watch tile's `kind` ("light", "sensor-binary", "climate"...). Nothing
/// new comes from the hub.
public enum ControlCategory: Equatable {
  case light, lock, cover, sensor, plug, climate, camera, other

  public static func of(_ vocabulary: String) -> ControlCategory {
    switch vocabulary {
    case "light": return .light
    case "lock", "alarm": return .lock
    case "cover", "gate", "garage": return .cover
    case "sensor", "sensor-binary", "sensor-measurement": return .sensor
    case "switch", "plug", "outlet": return .plug
    case "climate", "heater", "water-heater", "thermostat": return .climate
    case "camera": return .camera
    default: return .other
    }
  }

  /// States of a lock-like device that read as secured; every other known state reads as exposed.
  static let securedStates: Set<String> = ["locked", "closed", "armed"]

  /// The modes of a climate device or water heater that say what it does: these alone have a colour of their own.
  static let heatingStates: Set<String> = ["heat", "heating"]
  static let coolingStates: Set<String> = ["cool", "cooling"]
  /// The words that say a climate device runs, for a surface that can be handed any text (a widget's first value).
  static let climateRunningStates: Set<String> = heatingStates.union(coolingStates).union(["heat_cool", "auto", "dry", "fan_only"])
  /// What a climate control chip reads when the device is not running. A chip's other states are modes, and the hub's list
  /// of them is open (a water heater names its own), so on a chip running is "none of these" (`isChipLit`).
  static let climateRestStates: Set<String> = ["", GlyphRule.offState, "idle", GlyphRule.unknownState, GlyphRule.offlineState]

  /// The colour role (planning#1422): whatever is simply on or open is the accent. Only a device with several modes keeps the
  /// colour of its mode: heating is heat, cooling is info, and auto or any other mode is the accent. Locks are success while
  /// secured and danger when unlocked or open, sensors are info, cameras are live. A lock-like device whose state is unknown
  /// (none, "unknown" or "offline") reads as neither secured nor exposed: it takes the neutral info role.
  public func role(state: String?) -> PaletteRole {
    switch self {
    case .light, .plug, .cover, .other: return .primary
    case .climate:
      guard let state else { return .primary }
      if ControlCategory.heatingStates.contains(state) { return .heat }
      return ControlCategory.coolingStates.contains(state) ? .info : .primary
    case .lock:
      guard let state, state != GlyphRule.unknownState, state != GlyphRule.offlineState else { return .info }
      return ControlCategory.securedStates.contains(state) ? .success : .danger
    case .sensor: return .info
    case .camera: return .live
    }
  }

  /// A blind, shutter, garage door or gate that is open or part way: lit. Closed is the resting state and never lit, and its colour is never
  /// a verdict (an open blind is not an alarm).
  static let coverLitStates: Set<String> = ["open", "opening", "partial", "partially-open"]

  /// Whether the tile is lit in the category colour. A lock-like device is lit in either known state (its colour
  /// already says secured or exposed); a cover is lit while open or partly open; a climate device in a known running
  /// mode;
  /// everything else is lit while engaged.
  public func isLit(state: String?) -> Bool {
    if self == .lock, let state { return ControlGlyph.isActive(state: state) || ControlCategory.securedStates.contains(state) }
    if self == .cover { return state.map(ControlCategory.coverLitStates.contains) ?? false }
    if self == .climate, let state, ControlCategory.climateRunningStates.contains(state) { return true }
    return ControlGlyph.isActive(state: state)
  }

  /// Whether a notification control chip is lit. Its state is always the device's own mode, never a free text, so a climate
  /// device or water heater is lit in a mode this build has no word for too.
  public func isChipLit(state: String?) -> Bool {
    guard self == .climate, let state else { return isLit(state: state) }
    return !ControlCategory.climateRestStates.contains(state)
  }

  /// The home sections of the watch, and a room's own block: fixed tokens, not derived from a device.
  public enum Section: Equatable {
    case favourites, cameras, rooms, devices, notifications

    public var role: PaletteRole {
      switch self {
      case .favourites: return .favourite
      case .cameras: return .live
      case .rooms: return .warning
      case .devices: return .success
      case .notifications: return .primary
      }
    }
  }
}
