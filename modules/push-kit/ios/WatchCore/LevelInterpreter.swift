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
  ///
  /// `rowStyle` is how a `row` cell is drawn; the other cells have one look.
  public static func draw(
    _ device: LevelDevice, cell: LevelCell, width: Double, height: Double? = nil, rowStyle: LevelRowStyle = .standard, locale: Locale = .current,
    languages: [String] = Locale.preferredLanguages
  ) -> WidgetDraw {
    guard device.design.tree(for: cell.tree) != nil else { return .notice(WidgetText.unsupported(preferredLanguages: languages)) }
    let interpreter = WidgetInterpreter(design: device.design, data: LevelData.data(device), locale: locale, languages: languages)
    let parts = LevelParts.read(device, cell: cell, interpreter: interpreter)
    let room = width - 2 * WidgetScaleMetrics.space(padX)
    let look = LevelLook(device.tile)
    let metrics = LevelMetrics(tight: (height ?? .infinity) < cell.tightBelow)
    switch cell {
    case .row: return LevelRowCell.draw(device, parts, room: room, height: height, look: look, style: rowStyle, metrics)
    case .tap: return LevelTapCell.draw(device, parts, look: look, metrics)
    case .small: return LevelSmallCell.draw(device, parts, room: room, height: height, look: look, metrics)
    case .mediumStrip, .mediumFull: return LevelMediumCell.draw(device, parts, cell: cell, room: room, look: look, metrics)
    }
  }

  /// The cells of a Devices widget: each device drawn in its slot of the plan, in order. A plan with fewer slots than devices says
  /// how many it left out (`LevelWidgetPlan.hidden`).
  public static func cells(
    _ plan: LevelWidgetPlan, devices: [LevelDevice], locale: Locale = .current, languages: [String] = Locale.preferredLanguages
  ) -> [LevelGridCell] {
    zip(devices, plan.slots).map { device, cell in
      LevelGridCell(
        cell: cell, span: 1,
        draw: draw(
          device, cell: cell, width: plan.grid.cellWidth(), height: plan.grid.cellHeight(cell), rowStyle: plan.rowStyle, locale: locale,
          languages: languages))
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

/// How a cell is coloured (planning#1422), read off the tile and nothing else: the hub's `tone` is the colour and its `lit` says
/// whether the icon tile and the primary button are SOLID in it. The cell's face stays neutral. No table of states lives here.
struct LevelLook: Equatable {
  /// The palette role of the tile's tone; nil for a muted tone, which has no colour of its own.
  let role: PaletteRole?
  /// The hub said the tile is lit and its tone has a colour: the tile and the primary are filled with `role`.
  let lit: Bool
  /// The state is not known: the tile is a dashed ring, never the plain ring of a device that is off.
  let unknown: Bool

  init(_ tile: WatchTile) {
    role = Self.role(tile.tone)
    lit = tile.lit == true && role != nil
    unknown = tile.state == GlyphRule.unknownState
  }

  /// The fill of the primary button and of the icon tile; nil when nothing is filled.
  var fill: PaletteRole? { lit ? role : nil }

  static func role(_ tone: GlyphTone) -> PaletteRole? {
    switch tone {
    case .success: return .success
    case .warning: return .warning
    case .danger: return .danger
    case .primary: return .primary
    case .info: return .info
    case .heat: return .heat
    case .muted: return nil
    }
  }

  /// The face, the ink and the ring of the icon tile. Lit: solid in the tone, its `on` ink, no ring. Unknown: a dashed ring in
  /// the subtle ink. Anything else: a ring on the widget's surface, in the tone's ink when it has one (a reading, or a hub that
  /// does not say `lit`), else muted with a subtle ring.
  var tile: (fill: DrawInk, ink: DrawInk, outline: DrawInk?, dashed: Bool) {
    if let fill { return (.toneFill(fill), .onTone(fill), nil, false) }
    if unknown { return (.surface, .subtle, .subtle, true) }
    guard let role else { return (.surface, .muted, .subtle, false) }
    return (.surface, .role(role), .role(role), false)
  }
}

/// The small pieces every cell draws with.
enum LevelDraw {
  static func text(_ text: String, _ size: WidgetSize, _ weight: WidgetWeight = .regular, _ ink: DrawInk = .foreground) -> WidgetDraw {
    .text(text, size: size, weight: weight, ink: ink, lines: 1, shrink: false)
  }

  /// The icon tile: a square of `side` points with the device's icon of `size` in its middle, coloured by the look.
  static func tile(_ parts: LevelParts, side: Double, size: WidgetSize, look: LevelLook) -> WidgetDraw {
    guard case .icon(let key, _, _)? = parts.icon else { return .spacer }
    let paint = look.tile
    var box = DrawBox()
    box.width = side
    box.height = side
    box.fill = paint.fill
    box.outline = paint.outline
    box.dashed = paint.dashed
    box.corner = .control
    return .stack(axis: .row, space: .none, align: .center, box: box, children: [.icon(key: key, size: size, ink: paint.ink)])
  }

  /// The device's name: up to `lines` lines, never shrunk; what does not fit ends in an ellipsis.
  static func name(_ device: LevelDevice, size: WidgetSize = .title, lines: Int = 2) -> WidgetDraw {
    .text(device.name, size: size, weight: .semibold, ink: .foreground, lines: lines, shrink: false)
  }

  /// What a screen reader says for a cell's state: the state, the value and the readings, whatever the cell had room to draw.
  static func spoken(_ parts: LevelParts) -> String { LevelRowCell.subtitle(parts, room: .infinity) }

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
    _ children: [WidgetDraw], space: WidgetSpace = .m, align: WidgetAlign = .center, grow: Bool = false, height: Double? = nil
  ) -> WidgetDraw {
    var box = DrawBox()
    box.grow = grow
    box.height = height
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
