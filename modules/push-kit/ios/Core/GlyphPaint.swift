import Foundation

/// How a device reads, the hub's `HeroTone`.
public enum GlyphTone: String, Equatable {
  case success, warning, danger, primary, info, heat, muted

  /// The hub's word as a tone (planning#1422). A word this build does not know is `primary` on a lit tile and `muted` on any
  /// other, so a running device never looks off; no word at all is muted. `lit` is the hub's own verdict on the tile the word
  /// belongs to, nil when it said nothing. The app has the same rule in `src/hero/device-tone.ts`.
  public static func decode(_ raw: Any?, lit: Bool?) -> GlyphTone {
    guard let word = raw as? String, !word.isEmpty else { return .muted }
    return GlyphTone(rawValue: word) ?? (lit == true ? .primary : .muted)
  }

  /// The tone a category role is drawn in (`live` reads as the info pair, `favourite` as the danger pair, exactly like
  /// `PaletteRole.tonePair`).
  public init(role: PaletteRole) {
    switch role {
    case .warning: self = .warning
    case .success: self = .success
    case .danger, .favourite: self = .danger
    case .info, .live: self = .info
    case .primary: self = .primary
    case .heat: self = .heat
    }
  }

  /// The ink this tone draws in: the palette token of the same name; muted is the foreground-muted ink.
  public func color(in palette: Palette) -> PaletteColor {
    switch self {
    case .success: return palette.success
    case .warning: return palette.warning
    case .danger: return palette.danger
    case .primary: return palette.primary
    case .info: return palette.info
    case .heat: return palette.heat
    case .muted: return palette.foregroundMuted
    }
  }

  /// The opaque fill of a LIT device in this tone and the ink put on it. `primary` has a pair of its own, which is not the
  /// `primaryFill` of the app's buttons and of the calendar's tint (`PaletteRole.fillPair`). A muted tone has no fill pair of its own (it is outlined).
  public func fillPair(in palette: Palette) -> (fill: PaletteColor, on: PaletteColor) {
    switch self {
    case .success: return (palette.successFill, palette.successOn)
    case .warning: return (palette.warningFill, palette.warningOn)
    case .danger: return (palette.dangerFill, palette.dangerOn)
    case .primary: return (palette.primaryToneFill, palette.primaryToneOn)
    case .info: return (palette.infoFill, palette.infoOn)
    case .heat: return (palette.heatFill, palette.heatOn)
    case .muted: return (palette.surface, palette.foregroundMuted)
    }
  }
}

/// The hub's `TileAnimation`: what a glyph does while the device runs. An unknown value is none.
public enum GlyphAnimation: String, Equatable {
  case none, pulse, spin

  public static func decode(_ raw: Any?) -> GlyphAnimation { (raw as? String).flatMap(GlyphAnimation.init(rawValue:)) ?? .none }
}

/// How a device's two-state glyph is painted (planning#1382): the phone's `resolveGlyphPaint` rule over what a native
/// surface carries. ONE implementation for the watch row (SwiftUI) and the phone's notification content extension
/// (UIKit): pure, the views only draw what is decided here.
///
/// - on / active (a tone that is not muted): `solid`, the tone's fill with its own ink on it;
/// - off (muted tone): `outline`, a ring in the muted ink, and the catalog's `-off` icon where the bundle has one;
/// - `unknown`: `dashed`, never a status colour, no action;
/// - `offline`: outline with the wifi-off icon, no action;
/// - a device with no primary action (a sensor): `outline` in its own tone, no action;
/// - a run in flight, or a pending one the hub has not confirmed: a spinner over the ring;
/// - the hub's animation (a cover moving): the icon pulses or turns;
/// - a guarded device: the lock badge.
public struct GlyphPaint: Equatable {
  public enum Fill: Equatable {
    case solid, outline, dashed
  }

  public enum Badge: Equatable {
    case lock
  }

  public let fill: Fill
  /// The tone of the fill or the ring; a dashed glyph is always muted.
  public let tone: GlyphTone
  /// A catalog key.
  public let icon: String
  /// A spinner over the glyph: the tap has not been confirmed by the hub yet.
  public let spinner: Bool
  public let motion: GlyphAnimation
  public let badge: Badge?
  /// A tap on the glyph does something (runs, asks, or hands to the phone).
  public let tappable: Bool
  /// The control waits for its second tap (a guarded one): drawn as an accent outline.
  public let armed: Bool

  public init(
    fill: Fill, tone: GlyphTone, icon: String, spinner: Bool, motion: GlyphAnimation, badge: Badge?, tappable: Bool,
    armed: Bool = false
  ) {
    self.armed = armed
    self.fill = fill
    self.tone = tone
    self.icon = icon
    self.spinner = spinner
    self.motion = motion
    self.badge = badge
    self.tappable = tappable
  }
}

public enum GlyphRule {
  /// The icon an offline device draws.
  public static let offlineIcon = "wifi-off"
  public static let offlineState = "offline"
  public static let unknownState = "unknown"
  public static let offState = "off"

  /// `state`: the device's raw state ("on", "off", "unknown", "offline"…). `hasPrimary`: it has a primary action.
  /// `busy`: a run is in flight, or pending until the hub confirms it. `actionable`: a tap would do something.
  /// `armed`: the control waits for its second tap.
  public static func paint(
    state: String, tone: GlyphTone, hasPrimary: Bool, icon: String, guarded: Bool, animation: GlyphAnimation = .none,
    busy: Bool, actionable: Bool, armed: Bool = false
  ) -> GlyphPaint {
    if state == offlineState {
      return GlyphPaint(
        fill: .outline, tone: .muted, icon: CatalogIcons.contains(offlineIcon) ? offlineIcon : icon, spinner: busy,
        motion: .none, badge: nil, tappable: false)
    }
    if state == unknownState {
      return GlyphPaint(
        fill: .dashed, tone: .muted, icon: icon, spinner: busy, motion: .none, badge: nil, tappable: false)
    }
    // Waiting for its second tap: an outline in the accent, the base icon, still a button.
    if armed {
      return GlyphPaint(
        fill: .outline, tone: .primary, icon: icon, spinner: busy, motion: .none, badge: guarded ? .lock : nil,
        tappable: actionable && !busy, armed: true)
    }
    // A device that is OFF in the toggle sense (an on/off primary and the state "off") wears its catalog `-off` sibling
    // when the build-time pairing has one; the hub sends one icon key, never a per-state one. A sensor that is merely
    // idle keeps its base icon, outline only.
    let drawn = hasPrimary && state == offState ? CatalogIcons.offVariants[icon] ?? icon : icon
    return GlyphPaint(
      fill: !hasPrimary || tone == .muted ? .outline : .solid, tone: tone, icon: drawn, spinner: busy,
      motion: busy ? .none : animation, badge: guarded ? .lock : nil, tappable: actionable && !busy)
  }

  /// The colour roles of a paint, as palette colours: `(background, ink, ring)`; nil where the paint draws none.
  public static func colors(of paint: GlyphPaint, in palette: Palette)
    -> (background: PaletteColor?, ink: PaletteColor, ring: PaletteColor?)
  {
    switch paint.fill {
    case .solid:
      let pair = paint.tone.fillPair(in: palette)
      return (pair.fill, pair.on, nil)
    case .outline:
      let ink = paint.tone.color(in: palette)
      return (nil, ink, paint.tone == .muted ? palette.foregroundSubtle : ink)
    case .dashed:
      return (nil, palette.foregroundSubtle, palette.foregroundSubtle)
    }
  }
}

/// A control chip of the phone's notification content extension as a glyph (planning#1382): the same rule the watch row
/// uses, fed by what a chip carries. The tone is the category colour while the device is lit, muted otherwise.
public enum ControlChipPaint {
  /// `icon`: the catalog key the extension resolved for the chip (the phone's pick, the hub's `ik`, or the neutral
  /// one). `busy`: a run is in flight or settling. `enabled`: the cell can be tapped at all.
  public static func paint(of chip: ControlChip, icon: String, busy: Bool, enabled: Bool, armed: Bool = false) -> GlyphPaint {
    let category = ControlCategory.of(chip.family)
    let lit = category.isChipLit(state: chip.rawState)
    return GlyphRule.paint(
      state: chip.rawState ?? "", tone: lit ? GlyphTone(role: category.role(state: chip.rawState)) : .muted,
      hasPrimary: chip.isEnabled, icon: icon, guarded: chip.isGuarded, busy: busy, actionable: enabled && !busy,
      armed: armed)
  }
}
