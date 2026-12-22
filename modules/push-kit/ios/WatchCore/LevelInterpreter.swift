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
  static let pad = WidgetSpace.s
  /// The sides are roomier than the top and bottom: a cell is short, never narrow.
  static let padX = WidgetSpace.m
  static let gap = WidgetSpace.s
  /// The gap between the levels of a cell.
  static let levelGap = WidgetSpace.xs

  /// The draw tree of `device` in `cell`, `width` points wide. A design with no tree for the cell is the notice.
  ///
  /// `height` is the slot the cell sits in, when the caller has one: a slot shorter than `tightBelow` (a short frame's compact row,
  /// the wide strip on a small phone) takes the tightest padding, so the two text levels stay and the content still fits.
  public static func draw(
    _ device: LevelDevice, cell: LevelCell, width: Double, height: Double? = nil, locale: Locale = .current,
    languages: [String] = Locale.preferredLanguages
  ) -> WidgetDraw {
    guard device.design.tree(for: cell.tree) != nil else { return .notice(WidgetText.unsupported(preferredLanguages: languages)) }
    let interpreter = WidgetInterpreter(design: device.design, data: LevelData.data(device), locale: locale, languages: languages)
    let parts = LevelParts.read(device, cell: cell, interpreter: interpreter)
    let room = width - 2 * WidgetScaleMetrics.space(padX)
    let tone = LevelInk.tone(device.tile.tone)
    let metrics = LevelMetrics(tight: (height ?? .infinity) < cell.tightBelow)
    switch cell {
    case .row: return LevelRowCell.draw(device, parts, room: room, tone: tone, metrics)
    case .tap: return LevelTapCell.draw(device, parts, tone: tone)
    case .small: return LevelSmallCell.draw(device, parts, room: room, tone: tone, metrics)
    case .mediumStrip, .mediumFull: return LevelMediumCell.draw(device, parts, cell: cell, room: room, tone: tone, metrics)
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
    case .title: return 13
    case .label: return 11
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
    case .title: return 20
    case .label: return 16
    }
  }
}

/// What a short slot changes (planning#1417): a tight cell gives up padding and button height, never a text level.
struct LevelMetrics {
  let tight: Bool
  var pad: WidgetSpace { tight ? .xs : .s }
  /// 25 pt where the slot allows, 22 pt in the tight compact Medium.
  var buttonHeight: Double { tight ? 22 : 25 }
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
  static func cell(_ children: [WidgetDraw], _ metrics: LevelMetrics, space: WidgetSpace = LevelInterpreter.levelGap) -> WidgetDraw {
    var box = DrawBox()
    box.pad = metrics.pad
    box.corner = .cell
    box.padX = LevelInterpreter.padX
    box.fill = .cellFace
    box.grow = true
    box.stretch = true
    return .stack(axis: .column, space: space, align: .start, box: box, children: children)
  }

  static func row(
    _ children: [WidgetDraw], space: WidgetSpace = .m, align: WidgetAlign = .center, grow: Bool = false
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
