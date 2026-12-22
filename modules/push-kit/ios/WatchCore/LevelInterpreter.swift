import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

// The level interpreter (planning#1417): one device's level design, with the device's tile and reads, as the draw tree of one
// cell. Pure: no network, no clock, no view. The cells are drawn at a FIXED size, never stretched, with the content packed
// from the top; what does not fit is dropped by the design's own priorities (`LevelFit`), and only a name ellipsizes.
//
// The public step is `LevelInterpreter.draw`. The host that paints it is `WidgetDrawView`; a button's `action` closure maps
// a `.deviceRun` to the existing run intent and a `.deviceOpen` to the device's page.

public enum LevelInterpreter {
  /// The padding of a cell and the gap between its levels: tokens of the widget scale (`.m` = 8 pt, `.s` = 4 pt).
  static let pad = WidgetSpace.m
  static let gap = WidgetSpace.s

  /// The draw tree of `device` in `cell`, `width` points wide. A design with no tree for the cell is the notice.
  public static func draw(
    _ device: LevelDevice, cell: LevelCell, width: Double, locale: Locale = .current, languages: [String] = Locale.preferredLanguages
  ) -> WidgetDraw {
    guard device.design.tree(for: cell.tree) != nil else { return .notice(WidgetText.unsupported(preferredLanguages: languages)) }
    let interpreter = WidgetInterpreter(design: device.design, data: LevelData.data(device), locale: locale, languages: languages)
    let parts = LevelParts.read(device, cell: cell, interpreter: interpreter)
    let room = width - 2 * Double(WidgetScaleMetrics.space(pad))
    let tone = LevelInk.tone(device.tile.tone)
    switch cell {
    case .row: return LevelRowCell.draw(device, parts, room: room, tone: tone)
    case .tap: return LevelTapCell.draw(device, parts, tone: tone)
    case .small: return LevelSmallCell.draw(device, parts, room: room, tone: tone)
    case .mediumStrip, .mediumFull: return LevelMediumCell.draw(device, parts, cell: cell, room: room, tone: tone)
    }
  }
}

/// The point sizes the fit measures with: the same tokens the host paints (`WidgetScale`), restated for the pure half.
enum WidgetScaleMetrics {
  static func space(_ space: WidgetSpace) -> Double {
    switch space {
    case .none: return 0
    case .xs: return 2
    case .s: return 4
    case .m: return 8
    case .l: return 12
    case .xl: return 16
    }
  }

  static func text(_ size: WidgetSize) -> Double {
    switch size {
    case .xxs: return 8
    case .xs: return 10
    case .s: return 12
    case .m: return 14
    case .l: return 18
    case .xl: return 22
    case .xxl: return 28
    case .display: return 34
    }
  }

  static func icon(_ size: WidgetSize) -> Double {
    switch size {
    case .xxs: return 10
    case .xs: return 14
    case .s: return 18
    case .m: return 22
    case .l: return 26
    case .xl: return 40
    case .xxl: return 56
    case .display: return 72
    }
  }
}

enum LevelInk {
  /// The ink of a tile's tone: a palette role, or the muted ink for a tile that has none.
  static func tone(_ tone: GlyphTone) -> DrawInk {
    switch WidgetTileItems.ink(tone) {
    case .success: return .role(.success)
    case .warning: return .role(.warning)
    case .danger: return .role(.danger)
    case .primary: return .role(.primary)
    case .info: return .role(.info)
    default: return .muted
    }
  }
}

/// The small pieces every cell draws with.
enum LevelDraw {
  static func text(_ text: String, _ size: WidgetSize, _ weight: WidgetWeight = .regular, _ ink: DrawInk = .foreground) -> WidgetDraw {
    .text(text, size: size, weight: weight, ink: ink, lines: 1, shrink: false)
  }

  static func icon(_ parts: LevelParts, size: WidgetSize, tone: DrawInk) -> WidgetDraw {
    guard case .icon(let key, _, _)? = parts.icon else { return .spacer }
    return .icon(key: key, size: size, ink: tone)
  }

  /// A cell: a face the width of the room it is given, content packed from the top.
  static func cell(_ children: [WidgetDraw], space: WidgetSpace = LevelInterpreter.gap) -> WidgetDraw {
    var box = DrawBox()
    box.pad = LevelInterpreter.pad
    box.fill = .cellFace
    box.grow = true
    box.stretch = true
    return .stack(axis: .column, space: space, align: .start, box: box, children: children)
  }

  static func row(
    _ children: [WidgetDraw], space: WidgetSpace = LevelInterpreter.pad, align: WidgetAlign = .center, grow: Bool = false
  ) -> WidgetDraw {
    var box = DrawBox()
    box.grow = grow
    return .stack(axis: .row, space: space, align: align, box: box, children: children)
  }

  /// The catalogue key of a resolved icon draw.
  static func iconKey(_ draw: WidgetDraw?) -> String? {
    if case .icon(let key, _, _)? = draw { return key }
    return nil
  }

  static func column(_ children: [WidgetDraw], space: WidgetSpace = .none) -> WidgetDraw {
    var box = DrawBox()
    box.grow = true
    return .stack(axis: .column, space: space, align: .start, box: box, children: children)
  }
}
