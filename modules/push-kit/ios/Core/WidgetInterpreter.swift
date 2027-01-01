import Foundation

// The interpreter (planning#1399): a `WidgetNode` tree plus the `WidgetData` its sources answered, resolved to a
// `WidgetDraw` tree. Pure and platform neutral: every binding is looked up, every value formatted, every ink turned into
// a palette role here, so the one SwiftUI host only paints (and a spec can assert what is drawn).

/// An ink the host can paint: a palette entry, never a number and never a system colour. `hex` is data a bound item carries.
public enum DrawInk: Equatable, Sendable {
  case foreground, muted, subtle, onPicture
  case role(PaletteRole)
  /// The ink put on a role's fill (`PaletteRole.fillPair`); `muted` is the secondary text on it.
  case onFill(PaletteRole, muted: Bool)
  case hex(String)
  /// The face of a level cell (planning#1417): the palette's `border`, a step above the widget's surface.
  case cellFace
  /// The fill of a level's button and group box: the palette's neutral fill, solid. Its text takes `foreground`.
  case neutralFill
  /// The solid fill of a lit device's icon tile and primary button (`PaletteRole.fillPair`, planning#1422). The ink put on it
  /// is `onTone`.
  case toneFill(PaletteRole)
  /// The ink put on a device's tone or on the design's accent: a lit tile, its primary button, the selected chip of its
  /// controls.
  case onTone(PaletteRole)
  /// The widget's own surface: the face of an icon tile that is not lit, a step below the cell it sits on.
  case surface
  /// A weather icon in its own tones (`SkyGlyph`).
  case sky
}

/// How an ink is told from another when the system paints everything in one hue (a tinted or night watch face, a tinted Home
/// Screen, the lock screen): by opacity alone.
extension DrawInk {
  public var level: Double {
    switch self {
    case .foreground, .onPicture, .role, .hex, .onTone, .sky: return 1
    case .muted: return 0.62
    case .subtle: return 0.45
    case .onFill(_, let muted): return muted ? 0.62 : 1
    case .toneFill: return 0.34
    case .neutralFill: return 0.24
    case .cellFace: return 0.16
    case .surface: return 0.08
    }
  }

  /// The level of a fill that content is drawn on: a full one would hide it, both being the same hue.
  public var levelUnderContent: Double { Swift.min(level, 0.34) }

  /// The empty part of a gauge.
  public static let trackLevel = 0.28

  /// The empty part of a ring that is a whole round face. A watch at night shows about the cube of a level (read off a photo,
  /// planning#1664): this one keeps a third of its light there, where `trackLevel` is black.
  public static let faceTrackLevel = 0.72

  /// Where the bands, or a colour scale, of the arc that is a whole round face start from in one hue; and the empty part of a
  /// ring with no marker, where only the level tells it from the filled one.
  public static let faceShadeLevel = 0.6

  /// The bands of a zones gauge, dimmest first.
  public static func zoneLevel(_ index: Int, of count: Int) -> Double {
    count > 1 ? 0.35 + 0.55 * Double(index) / Double(count - 1) : 1
  }

  /// The same bands on the arc that is a whole round face, which a watch at night must still show.
  public static func faceZoneLevel(_ index: Int, of count: Int) -> Double {
    count > 1 ? faceShadeLevel + (1 - faceShadeLevel) * Double(index) / Double(count - 1) : 1
  }

  /// Drawn in the face's own accent colour when it has one: what is filled or coloured, never a label or a track.
  public var isAccent: Bool {
    switch self {
    case .role, .hex, .toneFill: return true
    case .foreground, .muted, .subtle, .onPicture, .onFill, .onTone, .cellFace, .neutralFill, .surface, .sky: return false
    }
  }

  /// A text is also accented when it is the emphasised one.
  public func isAccent(weight: WidgetWeight) -> Bool { isAccent || (self == .foreground && weight == .semibold) }
}

public enum DrawCorner: Equatable, Sendable { case standard, cell, control }

public struct DrawBox: Equatable, Sendable {
  public var pad: WidgetSpace = .none
  /// The horizontal padding when it differs from `pad` (a level cell: tight above and below, roomier at the sides).
  public var padX: WidgetSpace?
  public var fill: DrawInk?
  public var soft = false
  public var outline: DrawInk?
  /// The outline is dashed: the icon tile of a device whose state is not known, never the plain ring of one that is off.
  public var dashed = false
  /// The texts of the box are centred line by line (a name of two lines under a centred icon).
  public var centredText = false
  public var shape: WidgetShape = .rect
  /// A rectangle's corner: the standard one, or a level's cell (13 pt) or control and group box (7 pt).
  public var corner: DrawCorner = .standard
  /// A fixed height in points (a level's button), where a padding token cannot say it.
  public var height: Double?
  /// A fixed width in points (a level's stepper button, which must not take a share of the strip).
  public var width: Double?
  public var grow = false
  public var stretch = false
  public var dim = false
  /// Where a tap on the box lands (`day:YYYY-MM-DD`, `event:<id>`), resolved from the bound item; nil is no link.
  public var link: String?
  /// The host dims the box while an intent of the widget runs (the calendar's events and grid under an arrow tap).
  public var dimWhileBusy = false
  /// The children are an even list's rows or cells: each row is as tall as its tallest cell's content, rows are packed from
  /// the top, and the spare height stays empty below the last row. Only rows that do not fit share the height equally.
  public var even = false
  /// What a screen reader says for the box when it shows only an icon (a level's button that dropped its label).
  public var accessibility: String?
  public init() {}

  /// Below it a cell of four has no room for a word and a figure.
  static let leastEvenCell: Double = 56

  /// The columns an even list is drawn in where it may give some up: four or more become half as many when a cell would be
  /// narrower than `leastEvenCell` (the watch), so four figures are two by two there and one row on the phone.
  public static func evenColumns(_ cols: Int, width: Double, spacing: Double) -> Int {
    guard cols >= 4, width > 0 else { return cols }
    let cell = (width - spacing * Double(cols - 1)) / Double(cols)
    return cell < leastEvenCell ? (cols + 1) / 2 : cols
  }

  /// The height of each row of an even list. `natural` is each row's content height. When the rows and the gaps between
  /// them fit in `available` every row keeps its natural height (the spare room is left to the caller, below the last
  /// row); when they do not, the rows share `available` equally so the whole list still fits (planning#1430).
  public static func rowHeights(natural: [Double], available: Double, spacing: Double) -> [Double] {
    guard !natural.isEmpty else { return [] }
    let gaps = spacing * Double(natural.count - 1)
    if natural.reduce(0, +) + gaps <= available { return natural }
    return Array(repeating: max(0, (available - gaps) / Double(natural.count)), count: natural.count)
  }
}

/// The room a text is given: `width` characters of the text's own size (0 = its own width), the rest of the row when
/// `grow`, and the text placed at `align` inside it.
public struct DrawSlot: Equatable, Sendable {
  public let width: Int
  public let grow: Bool
  public let align: WidgetAlign
  public let size: WidgetSize

  /// The width, in points, a `width`-character slot reserves at a text of `textPoints`: a digit is about 0.66 of its
  /// size wide. A design that must never cut a number to an ellipsis asks for a character more than it has digits (the
  /// calendar's two-digit week number asks for three, planning#1399); the day numbers keep their two.
  public static func reservedPoints(characters: Int, textPoints: Double) -> Double {
    guard characters > 0 else { return 0 }
    return Double(characters) * textPoints * 0.66
  }
}

public struct DrawTimelineItem: Equatable, Sendable {
  public let title: String
  public let start: Double
  public let end: Double
  /// The column of the item inside its overlap group, and how many columns the group has.
  public let lane: Int
  public let lanes: Int
  public let ink: DrawInk
}

public struct DrawTick: Equatable, Sendable {
  public let at: Double
  public let label: String
}

/// One band of a zones gauge: `from...to` of the range (0...1) in the palette role's colour.
public struct DrawGaugeZone: Equatable, Sendable {
  public let from: Double
  public let to: Double
  public let role: PaletteRole
}

/// What a gauge is drawn as besides its fraction: the style, the arc marker, and the bands of a zones gauge (empty draws
/// the zones style as a plain bar).
public struct DrawGaugeLook: Equatable, Sendable {
  public let style: WidgetGaugeStyle
  public let marker: Bool
  public let zones: [DrawGaugeZone]
  /// The colour scale of a ring, full ring or bar; nil draws the gauge's own ink.
  public let scale: DrawGaugeScale?
  /// The range ends as an open ring writes them at the foot of its gap; nil is no label.
  public let low: String?
  public let high: String?
  /// The same ends without their decimals, for a face where those make them small (`GaugeFace.ends`). Nil when that says
  /// nothing new, or would write one number twice.
  public let whole: DrawWholeEnds?
  /// Whether those may take the place of exact ends that can be read (`GaugeFace.staysClose`).
  public let isWholeClose: Bool
  /// The smallest its ends may be drawn, in points (`GaugeFace.ends`): larger where a text can say them better.
  public let smallestEnds: Double
  /// The ring is the whole of a round face: it takes the room it is given (`GaugeFace`) instead of its size token.
  public let fills: Bool
  /// The whole arc is coloured and the value is a marker set apart on it, instead of an arc filled up to the value.
  public let coloured: Bool
  /// The icon the person picked, over the number of a full ring that is a whole round face.
  public let icon: String?
  /// What a screen reader says for the gauge; nil for one that reads no source.
  public let spoken: DrawSpoken?

  public init(
    style: WidgetGaugeStyle, marker: Bool, zones: [DrawGaugeZone], scale: DrawGaugeScale? = nil, low: String? = nil, high: String? = nil,
    whole: DrawWholeEnds? = nil, isWholeClose: Bool = false, smallestEnds: Double = GaugeFace.legible, fills: Bool = false, coloured: Bool = false,
    icon: String? = nil, spoken: DrawSpoken? = nil
  ) {
    self.style = style
    self.marker = marker
    self.zones = zones
    self.scale = scale
    self.low = low
    self.high = high
    self.whole = whole
    self.isWholeClose = isWholeClose
    self.smallestEnds = smallestEnds
    self.fills = fills
    self.coloured = coloured
    self.icon = icon
    self.spoken = spoken
  }

  /// The bands of an arc coloured all along: its zones, or the whole range. Empty for one filled up to the value, and for one
  /// with no value to mark.
  public func arcBands(fraction: Double?) -> [DrawGaugeZone] {
    if !zones.isEmpty { return zones }
    return coloured && fraction != nil ? [DrawGaugeZone(from: 0, to: 1, role: .primary)] : []
  }

  /// The level of the empty part of a ring that is a whole face, in one hue: brighter where a marker is drawn to show the
  /// value, which takes a value and both ends.
  public func faceTrackLevel(fraction: Double?) -> Double {
    marker && style == .ring && fraction != nil ? DrawInk.faceTrackLevel : DrawInk.faceShadeLevel
  }

  /// The filled and the empty part of an arc that is a whole face, which its marker sets apart (`GaugeFace.stretches`). Empty
  /// for a design with no marker, for one with no value to mark, and for every other gauge: those are drawn in one piece.
  public func markedBands(fraction: Double?) -> [DrawGaugeZone] {
    guard fills, marker, style == .ring, let fraction, arcBands(fraction: fraction).isEmpty else { return [] }
    return [DrawGaugeZone(from: 0, to: fraction, role: .primary), DrawGaugeZone(from: fraction, to: 1, role: .primary)]
  }

  func filling(icon: String? = nil, smallestEnds: Double = GaugeFace.legible) -> DrawGaugeLook {
    DrawGaugeLook(
      style: style, marker: marker, zones: zones, scale: scale, low: low, high: high, whole: whole, isWholeClose: isWholeClose,
      smallestEnds: smallestEnds, fills: true, coloured: coloured, icon: icon, spoken: spoken)
  }
}

/// A drawn stretch of an arc that is cut open around its marker: which band it belongs to, and `from...to` of the sweep (0...1).
public struct DrawArcStretch: Equatable, Sendable {
  public let band: Int
  public let from: Double
  public let to: Double
}

/// What stands under a value that is the whole of a round face.
public enum DrawFaceFoot: Equatable, Sendable {
  case nothing
  case unit(String)
  /// Where the value is going and by how much, without a sign: the arrow says it. `spoken` is the signed
  /// change with its unit and its window.
  case trend(icon: String, change: String, ink: DrawInk, spoken: String)
  /// The value's last hours as a small line: at least two points.
  case line([Double], ink: DrawInk)
}

/// The ends of a gauge without their decimals; an end with no answer is empty.
public struct DrawWholeEnds: Equatable, Sendable {
  public let low: String
  public let high: String
}

/// The whole ends of a gauge, and whether rounding kept them close to its range (`GaugeFace.staysClose`).
struct DrawWholeRange: Equatable, Sendable {
  let ends: DrawWholeEnds
  let isClose: Bool
}

/// The ends of a gauge as a face writes them, and their one size in points.
public struct DrawFaceEnds: Equatable, Sendable {
  public let low: String
  public let high: String
  public let points: Double
}

/// A ring that fills a round face, as shares of the face's side. The faces are 42 to 50 pt wide, so a fixed text size is
/// either too small on one or cut on another. The designer's preview draws the same shares (a spec compares them).
public enum GaugeFace {
  public static let line = 0.09
  /// The number's size before it shrinks to fit: four figures and a sign still read at the smallest face.
  public static let number = 0.38
  /// How far the number of an open ring stands above the middle, away from the ends under it.
  public static let numberRise = 0.04
  /// The swept angle of the open ring, in degrees: its gap is wider than another gauge's, for the ends written there.
  public static let sweep = 235.0
  public static let label = 0.24
  /// The room the two labels share between the ends of the arc.
  public static let labels = 0.69
  /// How far down the face the labels sit: between the ends of the arc, and wholly inside the circle that masks the face.
  public static let labelCenter = 0.775
  /// The space between the two labels: at least `gap`, and up to `wideGap` when they are short.
  public static let gap = 0.06
  public static let wideGap = 0.2
  /// The value of the three rows, which has the middle of the face to itself.
  public static let rowNumber = 0.44
  public static let rowLabel = 0.19
  /// The room a row above or below the value has inside the circle.
  public static let rowWidth = 0.56
  /// How far from the middle of the face the two outer rows sit.
  public static let rowOffset = 0.32
  /// A plain value with its unit: the number a little above the middle, the unit under it.
  public static let valueRise = 0.07
  public static let unitDrop = 0.25
  /// The arrow of a trend, in sizes of the change beside it.
  public static let arrow = 1.2
  /// The small line under a value, and the thickness it is drawn with.
  public static let chartWidth = 0.56
  public static let chartHeight = 0.18
  public static let chartDrop = 0.28
  public static let chartLine = 0.035
  /// A picked icon in a full ring, and the number under it.
  public static let icon = 0.22
  public static let iconRise = 0.2
  public static let iconNumber = 0.32
  public static let iconDrop = 0.11
  /// The most an arc beside its value takes of a rectangular face, in points.
  public static let ringBeside = 52.0
  /// The space on each side of a marker set apart on an arc, coloured all along or filled up to it, in widths of its line.
  public static let markerGap = 0.45
  /// The most an end of the corner's curved gauge may take, in ems: the system cuts a longer one with an ellipsis.
  public static let cornerEnd = 2.7
  /// The smallest label, in points, that can be read on a face; smaller ends are left out.
  public static let legible = 6.0
  /// The same for an arc beside its value, where smaller ends are a text of their own.
  public static let legibleBeside = 8.0
  /// Ends this large, in points, keep their decimals.
  public static let comfortable = 10.0
  /// How much larger, in points, whole ends must be drawn to take the place of exact ones.
  public static let wholeGain = 1.0
  /// The most rounding may move an end that can be read as it is, as a share of the range.
  public static let wholeShift = 0.1

  /// The bands of an arc with the room of its marker left out: `reach` is half of that room, as a share of the
  /// sweep. A value at an end keeps its marker on the arc, which then starts past it.
  public static func stretches(_ bands: [DrawGaugeZone], marker: Double?, reach: Double) -> [DrawArcStretch] {
    bands.enumerated().flatMap { index, band -> [DrawArcStretch] in
      guard let marker else { return [DrawArcStretch(band: index, from: band.from, to: band.to)] }
      return [(band.from, min(band.to, marker - reach)), (max(band.from, marker + reach), band.to)]
        .filter { $0.1 - $0.0 > 0.0001 }.map { DrawArcStretch(band: index, from: $0.0, to: $0.1) }
    }
  }

  /// The width of a label in ems: figures are one width, a point or a sign less.
  public static func ems(_ text: String) -> Double {
    text.reduce(0) { $0 + ($1 == "." || $1 == "," ? 0.32 : $1 == "-" || $1 == "\u{2212}" ? 0.48 : $1 == "%" ? 0.9 : 0.66) }
  }

  /// The size a number is drawn at to stay on one line `width` wide. Decided here: a text left to shrink by itself is cut
  /// with an ellipsis at some sizes.
  public static func fitted(_ text: String, points: Double, width: Double) -> Double {
    text.isEmpty ? points : min(points, width / ems(text))
  }

  /// The ONE size of the two ends of a ring: the largest that fits both side by side.
  public static func ringLabel(_ low: String, _ high: String) -> Double {
    let width = pairEms(low, high)
    return width > 0 ? min(label, (labels - gap) / width) : label
  }

  /// The size of the ends in points on a face `side` wide; nil when it could not be read.
  public static func ringLabelPoints(_ low: String, _ high: String, side: Double) -> Double? {
    let points = side * ringLabel(low, high)
    return points >= legible ? points : nil
  }

  /// Whether neither end moves by more than `wholeShift` of the range when both are rounded. An end alone has no range to
  /// measure it against, so it does not.
  static func staysClose(low: Double?, high: Double?) -> Bool {
    guard let low, let high, high > low else { return false }
    let most = (high - low) * wholeShift + 1e-9
    return abs(low.rounded() - low) <= most && abs(high.rounded() - high) <= most
  }

  /// The ends a face `side` wide writes: without their decimals when that makes small ones clearly larger and keeps them close
  /// to the range, or when the exact ones cannot be read; none when both are too small, or below what the look asks for.
  /// Decided for the pair and never by the value, so the ends stand still while the range does.
  public static func ends(_ look: DrawGaugeLook, side: Double) -> DrawFaceEnds? {
    func written(_ low: String, _ high: String) -> DrawFaceEnds? {
      guard !(low.isEmpty && high.isEmpty) else { return nil }
      return ringLabelPoints(low, high, side: side).map { DrawFaceEnds(low: low, high: high, points: $0) }
    }
    func chosen() -> DrawFaceEnds? {
      let exact = written(look.low ?? "", look.high ?? "")
      guard let whole = look.whole.flatMap({ written($0.low, $0.high) }) else { return exact }
      guard let exact else { return whole }
      return look.isWholeClose && exact.points < comfortable && whole.points >= exact.points + wholeGain ? whole : exact
    }
    return chosen().flatMap { $0.points >= look.smallestEnds ? $0 : nil }
  }

  /// The ends at the two extremities of the corner's gauge: as they are where they fit, else whole however far that moves
  /// them, else none.
  public static func cornerEnds(_ look: DrawGaugeLook) -> DrawWholeEnds? {
    func written(_ low: String, _ high: String) -> DrawWholeEnds? {
      guard !(low.isEmpty && high.isEmpty), max(ems(low), ems(high)) <= cornerEnd else { return nil }
      return DrawWholeEnds(low: low, high: high)
    }
    return written(look.low ?? "", look.high ?? "") ?? look.whole.flatMap { written($0.low, $0.high) }
  }

  public static func ringGap(_ low: String, _ high: String) -> Double {
    min(wideGap, labels - pairEms(low, high) * ringLabel(low, high))
  }

  /// An end with no answer keeps the room of the other.
  private static func pairEms(_ low: String, _ high: String) -> Double {
    low.isEmpty || high.isEmpty ? 2 * max(ems(low), ems(high)) : ems(low) + ems(high)
  }

  /// The size of a trend's arrow and change under a value, as a share of the face.
  public static func trendLabel(_ change: String) -> Double {
    min(rowLabel, rowWidth / (arrow + ems(change)))
  }

  /// The ONE size of the two outer rows: the largest that fits the longer of them.
  public static func rowLabels(_ low: String, _ high: String) -> Double {
    let width = max(ems(low), ems(high))
    return width > 0 ? min(rowLabel, rowWidth / width) : rowLabel
  }
}

/// A gauge's colour scale with its roles resolved. The colours come from the palette at paint time, so a dark or light
/// scheme (and a future palette) is followed.
public struct DrawGaugeScale: Equatable, Sendable {
  public let mode: WidgetGaugeScaleMode
  public let from: PaletteRole
  public let mid: PaletteRole?
  public let to: PaletteRole

  /// The scale's colour at `position` (0...1, clamped): from at 0, mid at 0.5 when there is one, to at 1.
  public func color(at position: Double, in palette: Palette) -> PaletteColor {
    let t = min(max(position, 0), 1)
    let start = from.color(in: palette), end = to.color(in: palette)
    guard let mid = mid?.color(in: palette) else { return end.mixed(over: start, amount: t) }
    return t <= 0.5 ? mid.mixed(over: start, amount: t * 2) : end.mixed(over: mid, amount: (t - 0.5) * 2)
  }

  /// Resolves the role names through the shared palette. A name it does not know ignores the whole scale (the gauge's own
  /// colour applies) and the reason is returned for the log.
  public static func resolve(_ scale: WidgetGaugeScale) -> (scale: DrawGaugeScale?, reason: String?) {
    func role(_ name: String) -> PaletteRole? { PaletteRole.named(name) }
    let mid = scale.mid.map(role)
    guard let from = role(scale.from) else { return (nil, "unknown role \(scale.from)") }
    guard let to = role(scale.to) else { return (nil, "unknown role \(scale.to)") }
    if let name = scale.mid, mid.flatMap({ $0 }) == nil { return (nil, "unknown role \(name)") }
    return (DrawGaugeScale(mode: scale.mode, from: from, mid: mid.flatMap { $0 }, to: to), nil)
  }
}

/// A marked extreme of a series: where it is and its value as text (in the display unit).
public struct DrawExtreme: Equatable, Sendable {
  public let index: Int
  public let text: String
  /// The same with its unit, and which of the two it is.
  public let spoken: String
}

public struct DrawSparkline: Equatable, Sendable {
  public let points: [Double]
  public let style: WidgetSparklineStyle
  /// The first lowest and the last highest point; only the extremes style carries them.
  public let low: DrawExtreme?
  public let high: DrawExtreme?

  public init(points: [Double], style: WidgetSparklineStyle = .line, low: DrawExtreme? = nil, high: DrawExtreme? = nil) {
    self.points = points
    self.style = style
    self.low = low
    self.high = high
  }
}

public indirect enum WidgetDraw: Equatable, Sendable {
  case stack(axis: WidgetAxis, space: WidgetSpace, align: WidgetAlign, box: DrawBox, children: [WidgetDraw])
  case grid(cols: Int, space: WidgetSpace, box: DrawBox, children: [WidgetDraw])
  case spacer
  /// A leaf placed in a slot of its row: one cell of a header, a reserved column.
  case slot(DrawSlot, WidgetDraw)
  /// `spoken` is what a screen reader says instead of the text: a number written without its unit is said with it, and a unit
  /// written on its own says nothing (""), its number has said it. Nil: the text says itself.
  case text(String, size: WidgetSize, weight: WidgetWeight, ink: DrawInk, lines: Int, shrink: Bool, spoken: String? = nil)
  /// A timer the system draws live, in the text style of the node.
  case timer(Date, countdown: Bool, size: WidgetSize, weight: WidgetWeight, ink: DrawInk)
  case icon(key: String, size: WidgetSize, ink: DrawInk)
  case gauge(fraction: Double?, look: DrawGaugeLook, size: WidgetSize, ink: DrawInk, center: WidgetDraw?)
  /// The minimum, the value and the maximum as the whole of a round face, sized from the face (`GaugeFace`).
  case faceRows(low: String, center: WidgetDraw, high: String, spoken: DrawSpoken?)
  /// An arc beside its name and value, as the whole of a rectangular face: the arc writes its own ends, `range` stands beside
  /// it only when they would be too small to read (`GaugeFace.legible`).
  case ringRow(ring: WidgetDraw, name: WidgetDraw?, value: WidgetDraw, range: String)
  /// A plain value as the whole of a round face, with what stands under it.
  case faceValue(center: WidgetDraw, foot: DrawFaceFoot)
  /// The same content said at several lengths, longest first: the first that fits the width is drawn, the last when none does.
  case fitting([WidgetDraw])
  /// A series of at least two points; fewer is the dash notice, never a flat line at zero.
  case sparkline(DrawSparkline, ink: DrawInk, size: WidgetSize)
  /// A camera picture; nil draws the camera's placeholder, never a stale one.
  case image(Data?)
  case tile(WidgetItem)
  /// A button; a device action carries the command of the bound item (nil when the item has none: the host draws the child
  /// inert), a calendar action carries none.
  case button(WidgetAction, WidgetCommand?, WidgetDraw)
  /// A device row's control strip, resolved: `tone` fills the selected chip, `toneOn` is the ink on it.
  case controls([DrawControl], size: WidgetSize, tone: DrawInk, toneOn: DrawInk)
  case swatch(ink: DrawInk, size: WidgetSize)
  /// A hairline across `axis`'s cross direction (a column's divider is horizontal); notification content only.
  case divider(axis: WidgetAxis)
  /// A list that turns pages; notification content only.
  case pages(DrawPages)
  /// Items on an axis, already laid out: see `WidgetNode.timeline`.
  case timeline(items: [DrawTimelineItem], ticks: [DrawTick], from: Double, to: Double, now: Double?, size: WidgetSize)
  /// Appointments in a time column with a second column beside them: see `WidgetNode.schedule`.
  case schedule(DrawSchedule)
  /// Bars over a row of cells: see `WidgetNode.spans`.
  case spans(DrawSpans)
  /// A node kind this build does not know, or a tree beyond the bounds.
  case notice(String)
}

/// A paged list with more rows than a page holds (planning#1550): every row is here, resolved, and the host shows one page
/// of them over the pager.
public struct DrawPages: Equatable, Sendable {
  /// The list among those of its content: what `ListPageBook` keeps its page under.
  public let key: String
  /// Rows per page.
  public let limit: Int
  public let space: WidgetSpace
  public let divided: Bool
  public let box: DrawBox
  public let rows: [WidgetDraw]
  public let words: ListPagerWords
  /// The same list without a pager: its first rows and the "+N" mark. Drawn where the pager would be cut off.
  public let unpaged: WidgetDraw

  public var pages: ListPages { ListPages(total: rows.count, limit: limit) }
}

extension WidgetDraw {
  /// The tree draws a pager somewhere (a paged list is never inside another list, so only containers hold one).
  var hasPager: Bool {
    switch self {
    case .pages: return true
    case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return children.contains(where: \.hasPager)
    default: return false
    }
  }

  /// The tree with every paged list drawn without its pager.
  var unpaged: WidgetDraw {
    switch self {
    case .pages(let list): return list.unpaged
    case .stack(let axis, let space, let align, let box, let children):
      return .stack(axis: axis, space: space, align: align, box: box, children: children.map(\.unpaged))
    case .grid(let cols, let space, let box, let children):
      return .grid(cols: cols, space: space, box: box, children: children.map(\.unpaged))
    default: return self
    }
  }

  /// A text in another size; every other draw is itself.
  public func sized(_ size: WidgetSize) -> WidgetDraw {
    guard case .text(let value, _, let weight, let ink, let lines, let shrink, let spoken) = self else { return self }
    return .text(value, size: size, weight: weight, ink: ink, lines: lines, shrink: shrink, spoken: spoken)
  }

  /// A divider placed in a stack of `axis` runs across it; every other draw is itself.
  func dividing(along axis: WidgetAxis) -> WidgetDraw {
    if case .divider = self { return .divider(axis: axis) }
    return self
  }
}

extension WidgetTrendWindow {
  /// The suffix of the `native.widget.trend.*` word for this window.
  var textKey: String {
    switch self {
    case .m15: return "m15"
    case .h1: return "h1"
    case .h3: return "h3"
    case .h24: return "h24"
    }
  }
}

public struct WidgetInterpreter {
  public let design: WidgetDesign
  public let data: WidgetData
  public let locale: Locale
  public let languages: [String]
  /// Where a part the interpreter cannot draw says so (a control bound to something that is not controls).
  private let log: PushKitLog

  public init(
    design: WidgetDesign, data: WidgetData, locale: Locale = .current, languages: [String] = Locale.preferredLanguages,
    log: PushKitLog? = nil
  ) {
    self.design = design
    self.data = data
    self.locale = locale
    self.languages = languages
    self.log = log ?? PushKitLog(subsystem: "push-kit", category: "widget-design", source: "nce")
  }

  /// The tree of a size class, resolved. A design with no tree for the class (nor its twin) draws the notice.
  public func draw(_ size: WidgetSizeClass) -> WidgetDraw {
    guard let tree = design.tree(for: size) else { return .notice(WidgetText.unsupported(preferredLanguages: languages)) }
    // The lock screen has no container to tint: its text keeps the system inks.
    if size.isAccessory, data.backdrop != nil {
      var plain = data
      plain.backdrop = nil
      return WidgetInterpreter(design: design, data: plain, locale: locale, languages: languages, log: log).draw(size)
    }
    let bounded = tree.bounded()
    // A root hidden by its own showIf draws nothing (the same as a hidden child).
    guard shown(bounded, item: nil) else {
      return .stack(axis: .column, space: .none, align: .start, box: DrawBox(), children: [])
    }
    return faced(resolve(bounded, item: nil), from: bounded, size: size)
  }

  /// The fill the container takes (the backdrop role's fill token), nil for the system background.
  public func backdropFill(in palette: Palette, size: WidgetSizeClass) -> PaletteColor? {
    guard !size.isAccessory else { return nil }
    return data.backdrop.map { $0.fillPair(in: palette).fill }
  }

  // MARK: The design's own state

  /// The state word the design's accent follows: the first value source's text (a state) or flag.
  private var primaryState: String? {
    guard let source = design.sources.first(where: { $0.kind.readsValue }), let value = data.values[source.key] else { return nil }
    return Self.stateWord(value)
  }

  public var accentRole: PaletteRole { design.style.paletteRole(state: primaryState) }
  public var lit: Bool { design.style.isLit(state: primaryState) }

  /// Whether the container takes the lit tint: only a design that reads a state. A design with none (the Devices
  /// widgets) uses its accent as an ink and stays on the system background.
  public var tintsContainer: Bool { primaryState != nil && lit }

  static func stateWord(_ value: WidgetValue) -> String? {
    switch value.value {
    case .text(let text): return text
    case .flag(let on): return on ? "on" : "off"
    case .number, nil: return nil
    }
  }

  // MARK: Binding

  /// The datum behind a bind path: `$.<field>` (the repeated item), `design.<field>`, `<sourceKey>.<field>` or a bare source key.
  func field(_ path: String, item: WidgetItem?) -> WidgetField? {
    if path == "$" { return nil }
    if path.hasPrefix("$.") { return item?[String(path.dropFirst(2))] }
    let parts = path.split(separator: ".", maxSplits: 1).map(String.init)
    guard let head = parts.first else { return nil }
    let name = parts.count > 1 ? parts[1] : nil
    if head == "design" {
      switch name {
      case "name": return .text(design.name)
      case "icon": return .text(iconKey(design.style.icon))
      case "lit": return .flag(lit)
      default: return nil
      }
    }
    if let value = data.values[head], let source = design.source(head) {
      return valueField(source, value, name ?? "text")
    }
    if let name, let collection = data.collections[path] { _ = name; return .items(collection) }
    if let name, let found = data.records[head]?[name] { return found }
    return nil
  }

  private func valueField(_ source: WidgetSource, _ value: WidgetValue, _ name: String) -> WidgetField? {
    switch name {
    case "text":
      if let state = Self.stateWord(value) { return .text(WidgetText.state(state, preferredLanguages: languages)) }
      return .text(WidgetFormatter.measurement(value, format: source.format, locale: locale))
    // The value without its unit. A state has none: its word is the whole value.
    case "number":
      if let state = Self.stateWord(value) { return .text(WidgetText.state(state, preferredLanguages: languages)) }
      return .text(WidgetFormatter.bareNumber(value, format: source.format, locale: locale))
    case "unit": return .text(WidgetFormatter.unit(value, format: source.format).map(WidgetUnits.canonical) ?? "")
    case "label": return .text(source.label ?? "")
    case "state": return Self.stateWord(value).map(WidgetField.text)
    case "fraction": return WidgetGauge.fraction(source: source, values: data.values).map(WidgetField.number)
    case "series": return value.series.map(WidgetField.series)
    case "command": return value.command.map(WidgetField.command)
    // The gauge's range ends as text, in the display unit, without and with it. An end that has no answer is an empty label
    // (the dash is the value's own "no reading"); `hasMin` / `hasMax` / `hasRange` drop the box that holds it.
    case "min": return .text(rangeEnd(source.range?.min, source, value) ?? "")
    case "max": return .text(rangeEnd(source.range?.max, source, value) ?? "")
    case "minText": return .text(rangeEnd(source.range?.min, source, value, unit: true) ?? "")
    case "maxText": return .text(rangeEnd(source.range?.max, source, value, unit: true) ?? "")
    case "hasMin": return .flag(rangeEnd(source.range?.min, source, value) != nil)
    case "hasMax": return .flag(rangeEnd(source.range?.max, source, value) != nil)
    case "hasRange": return .flag(range(source, value) != nil)
    // The day's extremes under a plain value: when the hub has none to give, words stand in their place.
    case "lacksToday": return .flag(lacksToday(source, value))
    case "todayMissing": return .text(WidgetText.todayMissing(preferredLanguages: languages))
    case "range": return .text(range(source, value) ?? "")
    case "rangeText": return .text(range(source, value).map { WidgetFormatter.joined($0, unit: shownUnit(source, value)) } ?? "")
    // The trend exists only when the hub answered one: `hasTrend` guards the row that draws it.
    case "hasTrend": return .flag(value.trend != nil)
    case "trend": return value.trend.map { .text(trendText($0, source, value)) }
    case "trendIcon": return value.trend.map { .text(Self.trendIcon($0)) }
    case "trendInk": return value.trend.map { .ink($0.delta > 0 ? .success : $0.delta < 0 ? .danger : .muted) }
    default: return nil
    }
  }

  func shownUnit(_ source: WidgetSource, _ value: WidgetValue) -> String? {
    WidgetFormatter.unit(value, format: source.format).map(WidgetUnits.canonical)
  }

  /// One range end in the display unit, nil when it was not set or has no answer.
  func rangeEnd(_ end: WidgetRangeEnd?, _ source: WidgetSource, _ value: WidgetValue, unit: Bool = false) -> String? {
    WidgetGauge.end(end, source: source, values: data.values).map {
      let number = WidgetFormatter.end($0, like: value, format: source.format, locale: locale)
      return unit ? WidgetFormatter.joined(number, unit: shownUnit(source, value)) : number
    }
  }

  /// The ends rounded to whole numbers for a face where their decimals make them small (`WidgetFormatter.wholeRange`); the arc
  /// itself keeps the exact ones. Nil when they have none, or when both would be the same number: that is no range.
  private func wholeEnds(_ source: WidgetSource, _ value: WidgetValue, low: String?, high: String?) -> DrawWholeRange? {
    func exact(_ end: WidgetRangeEnd?) -> Double? { WidgetGauge.end(end, source: source, values: data.values) }
    let whole = WidgetFormatter.wholeRange(low: exact(source.range?.min), high: exact(source.range?.max), like: value, format: source.format, locale: locale)
    guard whole.ends.low != whole.ends.high, whole.ends.low != low ?? "" || whole.ends.high != high ?? "" else { return nil }
    return whole
  }

  /// Both ends of a gauge as text, and without their decimals.
  func gaugeEnds(_ source: WidgetSource, _ value: WidgetValue) -> (low: String?, high: String?, whole: DrawWholeRange?) {
    let low = rangeEnd(source.range?.min, source, value), high = rangeEnd(source.range?.max, source, value)
    return (low, high, wholeEnds(source, value, low: low, high: high))
  }

  /// Whether the source asks for the day's extremes and one of them has no answer.
  private func lacksToday(_ source: WidgetSource, _ value: WidgetValue) -> Bool {
    let ends = [source.range?.min, source.range?.max].compactMap { $0 }
    return ends.contains { end in
      guard case .today = end else { return false }
      return rangeEnd(end, source, value) == nil
    }
  }

  /// "5 – 20", only when both ends have an answer: one alone would read as a value.
  private func range(_ source: WidgetSource, _ value: WidgetValue) -> String? {
    guard let low = rangeEnd(source.range?.min, source, value), let high = rangeEnd(source.range?.max, source, value) else { return nil }
    return "\(low) – \(high)"
  }

  func trendText(_ trend: WidgetValueTrend, _ source: WidgetSource, _ value: WidgetValue) -> String {
    let change = WidgetFormatter.change(trend.delta, like: value, format: source.format, locale: locale)
    return NativeText.text("widget.trend.\(trend.window.textKey)", ["delta": change], preferredLanguages: languages)
  }

  static func trendIcon(_ trend: WidgetValueTrend) -> String {
    trend.delta > 0 ? "trending-up" : trend.delta < 0 ? "trending-down" : "move-right"
  }

  private func iconKey(_ asked: String?) -> String {
    switch ControlIcon.resolve(local: nil, hub: asked, exists: { CatalogIcons.paths[$0] != nil }) {
    case .icon(let key): return key
    case .neutral: return ControlIcon.neutralKey
    }
  }

  private func text(of field: WidgetField?) -> String {
    switch field {
    case .text(let value)?: return value
    case .number(let value)?: return WidgetFormatter.number(value, precision: nil, locale: locale)
    case .flag(let on)?: return on ? "on" : "off"
    default: return WidgetFormatter.dash
    }
  }

  // MARK: Inks

  func ink(_ ink: WidgetInk, item: WidgetItem?) -> DrawInk {
    switch ink {
    // On a tinted background the text is the ink the palette pairs with that fill, never the system foreground.
    case .foreground: return data.backdrop.map { .onFill($0, muted: false) } ?? .foreground
    case .muted: return data.backdrop.map { .onFill($0, muted: true) } ?? .muted
    case .subtle: return data.backdrop.map { .onFill($0, muted: true) } ?? .subtle
    case .onPicture: return .onPicture
    // On a tinted background the tones could not be told from the fill.
    case .sky: return data.backdrop.map { .onFill($0, muted: false) } ?? .sky
    case .onAccent: return data.accent.map { .onFill($0, muted: false) } ?? .onPicture
    // The ink the palette pairs with the fill of the tone / the accent: a selected chip's label, never a guessed white. The
    // fill is the role's own colour in both cases, so the accent takes the same pair as a tone, not the app buttons' one.
    case .toneOn:
      if case .ink(let tone)? = item?["tone"], let role = tone.paletteRole { return .onTone(role) }
      return .onTone(accentRole)
    case .accentOn: return .onTone(accentRole)
    case .primary: return .role(.primary)
    case .success: return .role(.success)
    case .warning: return .role(.warning)
    case .danger: return .role(.danger)
    case .info: return .role(.info)
    case .heat: return .role(.heat)
    case .live: return .role(.live)
    case .favourite: return .role(.favourite)
    case .accent: return .role(accentRole)
    case .tone:
      if case .ink(let tone)? = item?["tone"] { return self.ink(tone, item: nil) }
      return .role(accentRole)
    case .data:
      if !data.mono, case .color(let hex)? = item?["color"] { return .hex(hex) }
      return .role(accentRole)
    }
  }

  func ink(_ ink: WidgetInk, bind: String?, item: WidgetItem?) -> DrawInk {
    guard let bind, let found = field(bind, item: item) else { return self.ink(ink, item: item) }
    switch found {
    case .ink(let word): return self.ink(word, item: item)
    case .color(let hex): return data.mono ? .role(accentRole) : .hex(hex)
    default: return self.ink(ink, item: item)
    }
  }

  private func box(_ box: WidgetBox, item: WidgetItem?) -> DrawBox {
    var out = DrawBox()
    out.pad = box.pad
    out.soft = box.soft
    out.shape = box.shape
    out.grow = box.grow
    out.stretch = box.stretch
    if let bind = box.fillBind { out.fill = ink(.data, bind: bind, item: item) }
    else if let fill = box.fill { out.fill = ink(fill, item: item) }
    if let gate = box.fillIf, case .flag(true)? = field(gate, item: item) {} else if box.fillIf != nil { out.fill = nil }
    out.outline = box.outline.map { ink($0, item: item) }
    if let flag = box.dimUnless, case .flag(let on)? = field(flag, item: item) { out.dim = !on }
    if let bind = box.linkBind, case .text(let target)? = field(bind, item: item), !target.isEmpty { out.link = target }
    out.dimWhileBusy = box.dimWhileBusy
    return out
  }

  // MARK: Resolve

  /// Whether a node is drawn: a container with a `showIf` flag that is not true (or not there) is dropped entirely.
  public func shown(_ node: WidgetNode, item: WidgetItem?) -> Bool {
    let box: WidgetBox
    switch node {
    case .tagged(_, let inner): return shown(inner, item: item)
    case .stack(_, _, _, let boxed, _), .grid(_, _, let boxed, _), .list(_, _, _, _, _, _, let boxed, _, _, _): box = boxed
    // A trend the hub did not answer is not drawn: without it the arrow would be the neutral icon and the change a dash.
    case .icon(_, let bind?, _, _), .text(_, let bind?, _):
      return !(bind.hasSuffix(".trendIcon") || bind.hasSuffix(".trend")) || field(bind, item: item) != nil
    default: return true
    }
    guard let gate = box.showIf else { return true }
    if case .flag(true)? = field(gate, item: item) { return true }
    return false
  }

  private func resolved(_ nodes: [WidgetNode], item: WidgetItem?) -> [WidgetDraw] {
    nodes.filter { shown($0, item: item) }.map { resolve($0, item: item) }
  }

  /// One node resolved against the data, tags looked through (the level interpreter resolves the leaves it places itself).
  public func resolve(_ node: WidgetNode, item: WidgetItem?) -> WidgetDraw {
    switch node {
    case .tagged(_, let inner): return resolve(inner, item: item)
    case .stack(let axis, let space, let align, let boxed, let children):
      var frame = box(boxed, item: item)
      if axis == .row, item == nil { frame.accessibility = spokenEndRow(children) }
      return .stack(
        axis: axis, space: space, align: align, box: frame,
        children: resolved(children, item: item).map { $0.dividing(along: axis) })
    case .grid(let cols, let space, let boxed, let children):
      return .grid(cols: cols, space: space, box: box(boxed, item: item), children: resolved(children, item: item))
    case .list(let of, let axis, let space, let limit, let cols, let even, let boxed, let template, let overflow, let empty):
      return list(of, axis, space, limit, cols, even, boxed, template, overflow, empty, item: item)
    case .spacer: return .spacer
    case .divider: return .divider(axis: .column)
    case .text(let literal, let bind, let style):
      let color = ink(style.ink, bind: style.inkBind, item: item)
      if let bind, let timer = field(bind, item: item) {
        switch timer {
        case .countdown(let date): return .timer(date, countdown: true, size: style.size, weight: style.weight, ink: color)
        case .elapsed(let date): return .timer(date, countdown: false, size: style.size, weight: style.weight, ink: color)
        default: break
        }
      }
      let shown = literal ?? bind.map { text(of: field($0, item: item)) } ?? ""
      let drawn = WidgetDraw.text(
        shown, size: style.size, weight: style.weight, ink: color, lines: style.lines, shrink: style.shrink,
        spoken: literal == nil ? bind.flatMap(spokenPart) : nil)
      guard style.grow || style.width > 0 || style.align != .start else { return drawn }
      return .slot(DrawSlot(width: style.width, grow: style.grow, align: style.align, size: style.size), drawn)
    case .icon(let key, let bind, let size, let tint):
      let asked = key ?? bind.flatMap { field($0, item: item) }.flatMap { found -> String? in
        if case .text(let word) = found { return word }
        return nil
      }
      return .icon(key: iconKey(asked), size: size, ink: ink(tint, item: item))
    case .value(let bind, let unit, let size, let weight, let tint):
      return .text(valueText(bind, unit: unit, item: item), size: size, weight: weight, ink: ink(tint, item: item), lines: 1, shrink: true)
    case .gauge(let bind, let style, let size, let tint, let center, let marker, let colours):
      let key = bind.split(separator: ".").first.map(String.init) ?? bind
      // A value source gives its range; any other bind is a number field of a record or an item, already 0...1 (a
      // calendar's countdown: how far through the window the clock is).
      let source = design.source(key)
      let fraction: Double?
      var zones: [DrawGaugeZone] = []
      var low: String?
      var high: String?
      var whole: DrawWholeRange?
      var words: DrawSpoken?
      if let source, source.kind.readsValue {
        // A gauge with its value inside is the whole reading; one beside its name and value adds only the range.
        if let value = data.values[key] {
          words = center == nil ? spokenRange(source, value).map { DrawSpoken(label: $0, value: "") } : spoken(source, value)
        }
        if style == .ring, let value = data.values[key] {
          (low, high, whole) = gaugeEnds(source, value)
        }
        fraction = WidgetGauge.fraction(source: source, values: data.values)
        // A ring has bands only when its source does: the zones style on a round face.
        if style == .zones || style == .ring { zones = WidgetGauge.zones(source: source, values: data.values) }
      } else {
        fraction = number(bind, item: item).flatMap { WidgetGauge.fraction(value: $0, min: 0, max: 1) }
      }
      var scale: DrawGaugeScale?
      if let colours, style != .zones {
        let resolved = DrawGaugeScale.resolve(colours)
        scale = resolved.scale
        if let reason = resolved.reason {
          log.warning("gauge colour scale ignored: \(reason)", ["design": design.id, "bind": bind])
        }
      }
      return .gauge(
        fraction: fraction,
        look: DrawGaugeLook(
          style: style, marker: marker, zones: zones, scale: scale, low: low, high: high, whole: whole?.ends,
          isWholeClose: whole?.isClose ?? false, coloured: Self.colours(bind, style), spoken: words),
        size: size,
        ink: ink(tint, item: item), center: center.map { resolve($0, item: item) })
    case .sparkline(let bind, let tint, let size, let style):
      return sparkline(bind, style: style, ink: ink(tint, item: item), size: size, item: item)
    case .image(let bind): return .image(data.pictures[bind])
    case .deviceTile(let bind):
      if bind == "$" { return item.map(WidgetDraw.tile) ?? .notice(WidgetFormatter.dash) }
      return data.records[bind].map(WidgetDraw.tile) ?? .notice(WidgetFormatter.dash)
    case .button(let action, let bind, let child):
      var command: WidgetCommand?
      if action.needsBind, let bind, case .command(let found)? = field(bind, item: item) { command = found }
      // Opening a device or its remote needs a device target: an action ref (an alarm mode set) has none, so the button stays inert.
      if action == .deviceOpen || action == .deviceRemote, case .action? = command?.ref {
        if WidgetLogOnce.first("openRef|\(design.id)|\(bind ?? "")") {
          log.warning("\(action.rawValue) bound to an action ref is refused, the button stays inert", ["design": design.id, "bind": bind ?? ""])
        }
        command = nil
      }
      return .button(action, command, resolve(child, item: item))
    case .controls(let bind, let size): return controls(bind, size, item: item)
    case .swatch(let tint, let size): return .swatch(ink: ink(tint, item: item), size: size)
    case .timeline(let of, let ticks, let from, let to, let now, let size):
      return timeline(of, ticks, from, to, now, size, item: item)
    case .schedule(let of, let side, let empty, let lines): return schedule(of, side: side, empty: empty, lines: lines, item: item)
    case .spans(let cells, let of, let head): return spans(cells: cells, bars: of, head: head, item: item)
    case .unsupported: return .notice(WidgetText.unsupported(preferredLanguages: languages))
    }
  }

  /// A ring bound to its source's `range`, not to its value, is the whole range in colour with the value marked on it. An app
  /// older than this reads only the source of the bind, and draws the ring filled up to the value.
  private static func colours(_ bind: String, _ style: WidgetGaugeStyle) -> Bool {
    style == .ring && bind.split(separator: ".", maxSplits: 1).last == "range" && bind.contains(".")
  }

  /// A series drawn in a style. Fewer than two points is the dash notice (a refused read, a source that keeps no history):
  /// a flat line at zero would read as a measurement. The extremes style marks the first lowest and the last highest point.
  private func sparkline(_ bind: String, style: WidgetSparklineStyle, ink: DrawInk, size: WidgetSize, item: WidgetItem?) -> WidgetDraw {
    let path = bind.contains(".") ? bind : bind + ".series"
    guard case .series(let points)? = field(path, item: item), points.count >= 2 else { return .notice(WidgetFormatter.dash) }
    var low: DrawExtreme?
    var high: DrawExtreme?
    if style == .extremes, let found = WidgetSeries.extremes(points) {
      let key = path.split(separator: ".").first.map(String.init) ?? path
      func mark(_ index: Int, _ side: RangeSide) -> DrawExtreme {
        let text: String
        var unit: String?
        if let value = data.values[key], let source = design.source(key) {
          text = WidgetFormatter.bareNumber(points[index], like: value, format: source.format, locale: locale)
          unit = shownUnit(source, value)
        } else {
          text = WidgetFormatter.number(points[index], precision: nil, locale: locale)
        }
        return DrawExtreme(index: index, text: text, spoken: spokenEnd(side, WidgetFormatter.joined(text, unit: unit)))
      }
      low = mark(found.low, .low)
      high = mark(found.high, .high)
    }
    return .sparkline(DrawSparkline(points: points, style: style, low: low, high: high), ink: ink, size: size)
  }

  private func number(_ path: String?, item: WidgetItem?) -> Double? {
    guard let path, case .number(let found)? = field(path, item: item) else { return nil }
    return found
  }

  /// Items on an axis: the lanes are decided here, so a host only places rectangles. Overlapping items (a chain whose
  /// next start is before the group's end) share their group's columns, each taking the first free one.
  private func timeline(
    _ of: String, _ ticks: String?, _ from: String, _ to: String, _ now: String?, _ size: WidgetSize, item: WidgetItem?
  ) -> WidgetDraw {
    let start = number(from, item: item) ?? 0
    let end = max(number(to, item: item) ?? start + 1, start + 1)
    var rows: [WidgetItem] = []
    if case .items(let found)? = field(of, item: item) { rows = found } else if let found = data.collections[of] { rows = found }
    struct Span {
      let row: WidgetItem
      let start: Double
      let end: Double
    }
    let spans = rows.prefix(WidgetBounds.maxTimelineItems).compactMap { row -> Span? in
      guard case .number(let a)? = row["start"], case .number(let b)? = row["end"] else { return nil }
      return Span(row: row, start: a, end: max(b, a))
    }.sorted { $0.start < $1.start }
    var placed: [DrawTimelineItem] = []
    var group: [(span: Span, lane: Int)] = []
    var laneEnds: [Double] = []
    var groupEnd = -Double.infinity
    func flush() {
      let lanes = max(1, laneEnds.count)
      placed += group.map {
        DrawTimelineItem(
          title: text(of: $0.span.row["title"]), start: $0.span.start, end: $0.span.end, lane: $0.lane, lanes: lanes,
          ink: ink(.data, item: $0.span.row))
      }
      group = []
      laneEnds = []
    }
    for span in spans {
      if !group.isEmpty && span.start >= groupEnd { flush() }
      let lane = laneEnds.firstIndex { $0 <= span.start } ?? laneEnds.count
      if lane == laneEnds.count { laneEnds.append(span.end) } else { laneEnds[lane] = span.end }
      group.append((span, lane))
      groupEnd = group.count == 1 ? span.end : max(groupEnd, span.end)
    }
    flush()
    var marks: [DrawTick] = []
    if let ticks {
      var found: [WidgetItem] = []
      if case .items(let list)? = field(ticks, item: item) { found = list } else if let list = data.collections[ticks] { found = list }
      marks = found.compactMap { row in
        guard case .number(let at)? = row["at"] else { return nil }
        return DrawTick(at: at, label: text(of: row["label"]))
      }
    }
    return .timeline(items: placed, ticks: marks, from: start, to: end, now: number(now, item: item), size: size)
  }

  private func valueText(_ bind: String, unit: String?, item: WidgetItem?) -> String {
    let key = bind.split(separator: ".").first.map(String.init) ?? bind
    guard let source = design.source(key), let value = data.values[key] else {
      // A number the device's own record carries (a tile's level) is shown with the unit the design names.
      if case .number(let number)? = field(bind, item: item), let unit, !unit.isEmpty {
        return "\(WidgetFormatter.number(number, precision: nil, locale: locale)) \(unit)"
      }
      return text(of: field(bind, item: item))
    }
    if let state = Self.stateWord(value) { return WidgetText.state(state, preferredLanguages: languages) }
    let format = WidgetFormat(unit: unit ?? source.format.unit, precision: source.format.precision)
    return WidgetFormatter.measurement(value, format: format, locale: locale)
  }

  /// The control strip of an item. A field that is not there is a row with no controls (a compact row): nothing is drawn.
  /// A field of another type, or a button with neither a known icon nor a label, cannot be drawn: it is logged.
  private func controls(_ bind: String, _ size: WidgetSize, item: WidgetItem?) -> WidgetDraw {
    func enabled(_ source: WidgetControlButton) -> Bool {
      guard let flag = source.enabledBind else { return true }
      if case .flag(true)? = field(flag, item: item) { return true }
      return false
    }
    func button(_ source: WidgetControlButton, selected: Bool = false) -> DrawControlButton {
      let known = source.icon.flatMap { CatalogIcons.paths[$0] != nil ? $0 : nil }
      if known == nil && source.label == nil && WidgetLogOnce.first("emptyControl|\(design.id)|\(bind)|\(source.id)") {
        log.warning("widget control without an icon or a label is drawn empty", ["bind": bind, "id": source.id])
      }
      // A button whose enabledBind is not true carries no command: the host draws it dimmed and nothing can run from it.
      return DrawControlButton(id: source.id, icon: known, label: source.label, command: enabled(source) ? source.command : nil, selected: selected)
    }
    func stepperValue(_ literal: String, _ bind: String?) -> String {
      guard let bind else { return literal }
      if case .text(let text)? = field(bind, item: item), !text.isEmpty { return text }
      return WidgetFormatter.dash
    }
    var drawn: [DrawControl] = []
    switch field(bind, item: item) {
    case .controls(let found)?:
      drawn = found.compactMap { control -> DrawControl? in
        switch control {
        case .buttons(let buttons):
          return .buttons(
            buttons.map { source in
              var on = source.selected
              if let flag = source.selectedBind, case .flag(true)? = field(flag, item: item) { on = true }
              return button(source, selected: on)
            })
        case .stepper(let minus, let value, let plus, let valueBind):
          return .stepper(minus: button(minus), value: stepperValue(value, valueBind), plus: button(plus))
        case .chips(let chips, let selected, let selectedBind):
          let current = selectedBind.flatMap { field($0, item: item) }.flatMap { value -> String? in
            if case .text(let word) = value { return word }
            return nil
          }
          return .chips(
            chips.map { chip in
              button(chip, selected: chip.selected || chip.id == selected || (current != nil && chip.id == current))
            })
        case .slider(let valueBind, let min, let max, let step, let buttonStep, let unit, let command):
          return slider(valueBind, min: min, max: max, step: buttonStep ?? step, unit: unit, command: command, item: item)
        }
      }
    case nil: break
    case .some:
      if WidgetLogOnce.first("notControls|\(design.id)|\(bind)") {
        log.warning("widget controls leaf is bound to a field that is not controls", ["bind": bind, "design": design.id])
      }
    }
    return .controls(drawn, size: size, tone: ink(.tone, item: item), toneOn: ink(.toneOn, item: item))
  }

  /// A level slider, drawn as `-` / `+`: each moves the value its bind reads by `step`, clamped to `min...max`, and carries
  /// that number as its command's operand. A bind that reads no number (or none at all) draws nothing (nil): there is nothing
  /// to step from, and inert buttons would claim a control that does nothing.
  private func slider(_ bind: String?, min: Double, max: Double, step: Double, unit: String, command: WidgetCommand, item: WidgetItem?) -> DrawControl? {
    guard let bind, case .number(let current)? = field(bind, item: item), max > min, step > 0 else { return nil }
    func move(_ id: String, _ icon: String, _ delta: Double) -> DrawControlButton {
      let run = WidgetCommand(
        ref: command.ref, action: command.action, operand: .number(Swift.min(Swift.max(current + delta, min), max)),
        guarded: command.guarded, slot: command.slot, confirm: command.confirm, choiceFrom: command.choiceFrom)
      return DrawControlButton(id: id, icon: icon, label: nil, command: run, selected: false)
    }
    let number = WidgetFormatter.number(current, precision: nil, locale: locale)
    return .stepper(
      minus: move("minus", StepperIcons.minus, -step), value: unit.isEmpty ? number : "\(number) \(unit)", plus: move("plus", StepperIcons.plus, step))
  }

  private func list(
    _ of: String, _ axis: WidgetAxis, _ space: WidgetSpace, _ limit: Int, _ cols: Int, _ even: Bool, _ boxed: WidgetBox,
    _ template: WidgetNode, _ overflow: WidgetNode?, _ empty: WidgetNode?, item: WidgetItem?
  ) -> WidgetDraw {
    var rows: [WidgetItem] = []
    if case .items(let found)? = field(of, item: item) { rows = found }
    else if let found = data.collections[of] { rows = found }
    var framed = box(boxed, item: item)
    framed.even = even
    if rows.isEmpty {
      guard let empty else { return .stack(axis: axis, space: space, align: .start, box: framed, children: []) }
      return resolve(empty, item: item)
    }
    return pages(rows, axis, space, limit, cols, boxed, framed, template, overflow, item: item)
      ?? unpaged(rows, axis, space, limit, cols, boxed, framed, template, overflow)
  }

  /// The first rows of a list, up to its limit, and the "+N" mark for the rest.
  private func unpaged(
    _ rows: [WidgetItem], _ axis: WidgetAxis, _ space: WidgetSpace, _ limit: Int, _ cols: Int, _ boxed: WidgetBox, _ framed: DrawBox,
    _ template: WidgetNode, _ overflow: WidgetNode?
  ) -> WidgetDraw {
    var shown = rows
    var tail: WidgetDraw?
    if rows.count > limit, let overflow {
      // The last slot is given to the "+N" mark, so the list never exceeds its limit.
      let kept = max(1, limit - 1)
      shown = Array(rows.prefix(kept))
      let more = rows.count - kept
      tail = resolve(overflow, item: ["more": .number(Double(more)), "moreText": .text("+\(more)")])
    } else {
      shown = Array(rows.prefix(limit))
    }
    var children = shown.filter { self.shown(template, item: $0) }.map { resolve(template, item: $0) }
    // A line between the items drawn, never at either end; the "+N" mark is not an item.
    if boxed.divided, cols == 1 {
      children = Self.lined(children, axis)
    }
    children += tail.map { [$0] } ?? []
    if cols > 1 { return .grid(cols: cols, space: space, box: framed, children: children) }
    return .stack(axis: axis, space: space, align: .start, box: framed, children: children)
  }

  /// The items with a line between them, none at either end.
  private static func lined(_ children: [WidgetDraw], _ axis: WidgetAxis) -> [WidgetDraw] {
    Array(children.enumerated().map { $0.offset == 0 ? [$0.element] : [.divider(axis: axis), $0.element] }.joined())
  }

  /// The list as pages, nil when it is drawn as an unpaged list: not asked for, or a place the contract does not page (a
  /// horizontal list, columns, inside another list's item, past the row bound). The hub refuses those; this build does
  /// not rely on it.
  private func pages(
    _ rows: [WidgetItem], _ axis: WidgetAxis, _ space: WidgetSpace, _ limit: Int, _ cols: Int, _ boxed: WidgetBox, _ framed: DrawBox,
    _ template: WidgetNode, _ overflow: WidgetNode?, item: WidgetItem?
  ) -> WidgetDraw? {
    guard let key = boxed.pagedKey, axis == .column, cols == 1, item == nil, rows.count <= ListPages.maxRows
    else { return nil }
    // A hidden row is not counted: "1-4 of 9" says how many rows can be reached.
    let visible = rows.filter { shown(template, item: $0) }
    let children = visible.map { resolve(template, item: $0) }
    guard children.count > limit else {
      return .stack(
        axis: axis, space: space, align: .start, box: framed, children: boxed.divided ? Self.lined(children, axis) : children)
    }
    return .pages(
      DrawPages(
        key: key, limit: limit, space: space, divided: boxed.divided, box: framed, rows: children,
        words: ListPagerWords(languages: languages),
        unpaged: unpaged(visible, axis, space, limit, cols, boxed, framed, template, overflow)))
  }
}
