import SwiftUI
import WidgetKit

#if canImport(PushKitCore)
  import PushKitCore
#endif

// The one SwiftUI host of the widget engine (planning#1399). It paints a `WidgetDraw` tree that `WidgetInterpreter`
// (Core, tested) resolved: sizes and spacing are the token scale below, colours are the shared palette
// (`Palette.generated.swift`) or the colour a bound item carries, icons are the generated catalog. Nothing here decides
// what is shown.

extension PaletteColor {
  var swiftUI: Color { Color(.sRGB, red: red, green: green, blue: blue, opacity: 1) }
}

extension Color {
  /// `#RRGGBB` (an event's calendar colour, data from the hub or the phone, not a palette entry).
  init(dataHex hex: String) {
    var value: UInt64 = 0
    Scanner(string: String(hex.drop(while: { $0 == "#" }))).scanHexInt64(&value)
    self.init(
      .sRGB, red: Double((value >> 16) & 0xFF) / 255, green: Double((value >> 8) & 0xFF) / 255,
      blue: Double(value & 0xFF) / 255, opacity: 1)
  }
}

/// A catalog icon stroked the way the notification cells draw it: the generated path in its 24 box, 2 wide, round caps.
struct CatalogIconShape: Shape {
  let key: String

  func path(in rect: CGRect) -> Path {
    guard let cg = CatalogIcons.path(for: key) ?? CatalogIcons.path(for: ControlIcon.neutralKey) else { return Path() }
    let scale = min(rect.width, rect.height) / 24
    return Path(cg).applying(CGAffineTransform(scaleX: scale, y: scale)).offsetBy(dx: rect.minX, dy: rect.minY)
  }
}

struct CatalogIconView: View {
  let key: String
  let side: CGFloat

  var body: some View {
    CatalogIconShape(key: key)
      .stroke(style: StrokeStyle(lineWidth: 2 * side / 24, lineCap: .round, lineJoin: .round))
      .frame(width: side, height: side)
  }
}

/// The open gauge arc: `sweep` degrees wide, or `GaugeFace.sweep` where it is a whole round face. The RN preview has the same
/// two angles (a spec compares them).
struct GaugeArc: Shape {
  static let sweep: Double = 270

  /// Where an arc this wide starts: its gap is centred on the foot of the gauge.
  static func start(of sweep: Double) -> Double { 90 + (360 - sweep) / 2 }

  /// 0...1 of the sweep.
  let fraction: Double
  var sweep = GaugeArc.sweep

  func path(in rect: CGRect) -> Path {
    let radius = min(rect.width, rect.height) / 2
    var path = Path()
    path.addArc(
      center: CGPoint(x: rect.midX, y: rect.midY), radius: radius, startAngle: .degrees(Self.start(of: sweep)),
      endAngle: .degrees(Self.start(of: sweep) + sweep * min(max(fraction, 0), 1)), clockwise: false)
    return path
  }

  /// Where the arc ends for a fraction: the centre of the marker dot.
  static func end(of fraction: Double, in side: CGFloat, sweep: Double = GaugeArc.sweep) -> CGPoint {
    let angle = (start(of: sweep) + sweep * min(max(fraction, 0), 1)) * .pi / 180
    let radius = side / 2
    return CGPoint(x: radius + radius * CGFloat(cos(angle)), y: radius + radius * CGFloat(sin(angle)))
  }
}

/// A stretch of the gauge arc, from one share of the sweep to another.
struct GaugeStretch: Shape {
  let from: Double
  let to: Double
  var sweep = GaugeArc.sweep

  func path(in rect: CGRect) -> Path {
    var path = Path()
    path.addArc(
      center: CGPoint(x: rect.midX, y: rect.midY), radius: min(rect.width, rect.height) / 2,
      startAngle: .degrees(GaugeArc.start(of: sweep) + sweep * from), endAngle: .degrees(GaugeArc.start(of: sweep) + sweep * to), clockwise: false)
    return path
  }
}

/// The rounding of one extremity of the arc: half a disc past it, so a see-through band is not painted twice under its cap.
struct GaugeCap: Shape {
  let atStart: Bool
  let line: CGFloat
  var sweep = GaugeArc.sweep

  func path(in rect: CGRect) -> Path {
    let angle = GaugeArc.start(of: sweep) + (atStart ? 0 : sweep)
    let end = GaugeArc.end(of: atStart ? 0 : 1, in: min(rect.width, rect.height), sweep: sweep)
    var path = Path()
    path.addArc(center: end, radius: line / 2, startAngle: .degrees(angle), endAngle: .degrees(angle + 180), clockwise: atStart)
    return path
  }
}

/// The full 360 degree ring, starting at the top.
struct GaugeRing: Shape {
  let fraction: Double

  func path(in rect: CGRect) -> Path {
    var path = Path()
    path.addArc(
      center: CGPoint(x: rect.midX, y: rect.midY), radius: min(rect.width, rect.height) / 2, startAngle: .degrees(-90),
      endAngle: .degrees(-90 + 360 * min(max(fraction, 0), 1)), clockwise: false)
    return path
  }
}

/// The points of a series laid on a rect, low at the bottom. A flat series sits on the middle line.
private func sparkPoints(_ points: [Double], in rect: CGRect) -> [CGPoint] {
  guard points.count > 1, let low = points.min(), let high = points.max() else { return [] }
  let span = high - low
  return points.enumerated().map { index, point in
    let y = span > 0 ? rect.maxY - rect.height * CGFloat((point - low) / span) : rect.midY
    return CGPoint(x: rect.minX + rect.width * CGFloat(index) / CGFloat(points.count - 1), y: y)
  }
}

/// The whole frame but the given holes, filled even-odd.
private struct OpenedFrame: Shape {
  let holes: [CGRect]

  func path(in rect: CGRect) -> Path {
    var path = Path(rect.insetBy(dx: -2, dy: -2))
    for hole in holes { path.addRect(hole) }
    return path
  }
}

private struct SparklineShape: Shape {
  let points: [Double]
  /// Closes the line down to the baseline: the area style's fill.
  var filled = false

  func path(in rect: CGRect) -> Path {
    let laid = sparkPoints(points, in: rect)
    guard let first = laid.first, let last = laid.last else { return Path() }
    var path = Path()
    path.move(to: first)
    for point in laid.dropFirst() { path.addLine(to: point) }
    if filled {
      path.addLine(to: CGPoint(x: last.x, y: rect.maxY))
      path.addLine(to: CGPoint(x: first.x, y: rect.maxY))
      path.closeSubpath()
    }
    return path
  }
}

/// One bar per point; the latest is drawn by the host in full ink, the others dimmed.
private struct BarsShape: Shape {
  let points: [Double]
  /// Draws only the last bar (true) or all the others (false).
  let latest: Bool

  func path(in rect: CGRect) -> Path {
    guard !points.isEmpty, let low = points.min(), let high = points.max() else { return Path() }
    let slot = rect.width / CGFloat(points.count)
    let width = slot * 0.6
    let span = high - low
    var path = Path()
    for (index, point) in points.enumerated() where (index == points.count - 1) == latest {
      let share = span > 0 ? 0.15 + 0.85 * (point - low) / span : 0.5
      let height = rect.height * CGFloat(share)
      let bar = CGRect(x: rect.minX + slot * CGFloat(index) + (slot - width) / 2, y: rect.maxY - height, width: width, height: height)
      path.addRoundedRect(in: bar, cornerSize: CGSize(width: min(width / 2, 2), height: min(width / 2, 2)))
    }
    return path
  }
}

/// The token scale: the one place a token becomes points on iOS (a web host has its own).
enum WidgetScale {
  static func space(_ space: WidgetSpace) -> CGFloat { CGFloat(WidgetScaleMetrics.space(space)) }

  static func text(_ size: WidgetSize) -> CGFloat { CGFloat(WidgetScaleMetrics.text(size)) }

  static func icon(_ size: WidgetSize) -> CGFloat { CGFloat(WidgetScaleMetrics.icon(size)) }

  static func gauge(_ size: WidgetSize) -> CGFloat { icon(size) * 2 }

  /// The track of a bar or zones gauge.
  static let barHeight: CGFloat = 6

  static func weight(_ weight: WidgetWeight) -> Font.Weight {
    switch weight {
    case .regular: return .regular
    case .medium: return .medium
    case .semibold: return .semibold
    }
  }
}

/// The rows of an even list (planning#1430): `cols` cells per row, every row as tall as its tallest cell's natural height and
/// every cell of a row that tall and one column wide, packed from the top with `spacing`. The spare height stays empty below
/// the last row; rows that do not fit share the height equally (`DrawBox.rowHeights`).
@available(iOS 16.0, *)
struct EvenRows: Layout {
  let cols: Int
  let spacing: CGFloat
  /// Four columns or more become half as many where they would be too narrow (`DrawBox.evenColumns`).
  var yields = false

  private func columns(_ width: CGFloat) -> Int {
    yields ? DrawBox.evenColumns(cols, width: Double(width), spacing: Double(spacing)) : cols
  }

  private func heights(_ subviews: Subviews, width: CGFloat, available: CGFloat?) -> [CGFloat] {
    let cols = columns(width)
    let cell = cellWidth(width, cols)
    let natural = stride(from: 0, to: subviews.count, by: cols).map { first -> Double in
      subviews[first..<min(first + cols, subviews.count)]
        .map { Double($0.sizeThatFits(ProposedViewSize(width: cell, height: nil)).height) }.max() ?? 0
    }
    guard let available else { return natural.map { CGFloat($0) } }
    return DrawBox.rowHeights(natural: natural, available: Double(available), spacing: Double(spacing)).map { CGFloat($0) }
  }

  private func cellWidth(_ width: CGFloat, _ cols: Int) -> CGFloat { max(0, (width - spacing * CGFloat(cols - 1)) / CGFloat(cols)) }

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let width = proposal.width ?? 0
    let rows = heights(subviews, width: width, available: proposal.height)
    return CGSize(width: width, height: rows.reduce(0, +) + spacing * CGFloat(max(rows.count - 1, 0)))
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    let rows = heights(subviews, width: bounds.width, available: bounds.height)
    let cols = columns(bounds.width)
    let cell = cellWidth(bounds.width, cols)
    var y = bounds.minY
    for (row, height) in rows.enumerated() {
      for column in 0..<cols where row * cols + column < subviews.count {
        subviews[row * cols + column].place(
          at: CGPoint(x: bounds.minX + CGFloat(column) * (cell + spacing), y: y), anchor: .topLeading,
          proposal: ProposedViewSize(width: cell, height: height))
      }
      y += height + spacing
    }
  }
}

/// A text and, beside it unseen, the parts of it that may not be broken: its ideal width is the widest part's, so
/// `ViewThatFits` takes the first size at which none of them breaks.
@available(iOS 16.0, *)
struct UnbrokenText: Layout {
  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    guard let text = subviews.first else { return .zero }
    if let width = proposal.width { return text.sizeThatFits(ProposedViewSize(width: width, height: proposal.height)) }
    let widest = subviews.dropFirst().map { $0.sizeThatFits(.unspecified).width }.max() ?? 0
    return CGSize(width: widest, height: text.sizeThatFits(ProposedViewSize(width: widest, height: proposal.height)).height)
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    subviews.first?.place(at: bounds.origin, proposal: ProposedViewSize(bounds.size))
    for part in subviews.dropFirst() { part.place(at: bounds.origin, proposal: .unspecified) }
  }
}

/// The pager's arrows: the touch area is a full 44 pt square, the face drawn in it is lower.
enum PagerMetrics {
  static let touch: CGFloat = 44
  static let face: CGFloat = 36
  static let corner: CGFloat = 10
  static let dimmed: Double = 0.35
  static let pressed: Double = 0.6
}

/// The label as drawn: the system's plain style would dim a disabled arrow a second time.
struct PagerArrowStyle: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label.opacity(configuration.isPressed ? PagerMetrics.pressed : 1)
  }
}

/// iOS 16 and later: the engine's layouts (`Layout`, `AnyShape`) and `widgetAccentable` do not exist below it. The content
/// extension, which targets older systems, checks for it before it builds one.
@available(iOS 16.0, *)
struct WidgetDrawView: View {
  let draw: WidgetDraw
  /// What a `button` node does: the host wraps the drawn child in its own control. The default draws the child alone
  /// (a surface with no interaction, like the watch complications).
  var action: (WidgetAction, WidgetCommand?, AnyView) -> AnyView = { _, _, child in child }
  /// The URL a box's `link` target opens, from the widget that knows its scheme; nil draws no link (a small widget and the
  /// lock screen take the widget URL only).
  var landing: ((String) -> URL?)?
  /// The boxes marked `dimWhileBusy` are invalidatable content: they dim while an intent of the widget runs. Off for a design
  /// that also has a device button, which that dimming would catch too (`WidgetPendingLook`).
  var dimsWhileBusy = false
  /// The page each paged list is on, and what an arrow of its pager does. Only the notification's area has paged lists.
  var pageBook = ListPageBook()
  var turnPage: ((DrawPages, Int) -> Void)?
  /// The fewest lines a text may take before it is cut, whatever its node says: a narrow host raises it (the watch). Nil cuts
  /// no text, whatever its node says.
  var leastLines: Int? = 1
  /// A word is never broken in the middle, in the cells of an even list and in a row whose texts wrap: the text shrinks first.
  /// In a cell a figure stays on its line too, and four columns become two where they are too narrow. Only the
  /// notification's area asks for it.
  var keepsWords = false
  /// This view draws the inside of such a cell.
  var inCell = false
  /// This view draws the inside of a row whose texts wrap.
  var inWrappedRow = false
  @Environment(\.colorScheme) private var colorScheme
  @Environment(\.displayScale) private var displayScale
  @Environment(\.widgetRenderingMode) private var renderingMode

  /// The system paints the whole widget in one hue and keeps only the opacity: the inks are told apart by `DrawInk.level`.
  private var oneHue: Bool { renderingMode != .fullColor }

  private var palette: Palette { (colorScheme == .light ? PaletteScheme.light : PaletteScheme.dark).palette }

  var body: some View { node(draw) }

  // MARK: Inks

  private var track: Color { oneHue ? .white.opacity(DrawInk.trackLevel) : palette.border.swiftUI }

  /// The empty part of a ring that is a whole round face: small and often dimmed, it needs more than the track of a card.
  private func faceTrack(_ look: DrawGaugeLook, fraction: Double?) -> Color {
    oneHue ? .white.opacity(look.faceTrackLevel(fraction: fraction)) : palette.foregroundSubtle.swiftUI
  }

  /// The paint of a filled box. In one hue a full fill would hide what is drawn on it.
  private func fill(_ ink: DrawInk, underContent: Bool) -> Color {
    oneHue ? .white.opacity(underContent ? ink.levelUnderContent : ink.level) : color(ink)
  }

  private func color(_ ink: DrawInk) -> Color {
    if oneHue { return .white.opacity(ink.level) }
    switch ink {
    case .foreground: return palette.foreground.swiftUI
    case .muted: return palette.foregroundMuted.swiftUI
    case .subtle: return palette.foregroundSubtle.swiftUI
    case .onPicture: return palette.onPicture.swiftUI
    case .role(let role): return role.color(in: palette).swiftUI
    case .onFill(let role, let muted): return role.fillPair(in: palette).on.swiftUI.opacity(muted ? 0.72 : 1)
    case .hex(let hex): return Color(dataHex: hex)
    // Dark steps up from the surface (border, then the neutral fill). Light steps DOWN: the neutral fill is dark there, so the
    // face is the border half-way to the surface and a button is the border itself, the foreground staying readable on both.
    case .cellFace: return (palette == .light ? palette.border.mixed(over: palette.surface, amount: 0.45) : palette.border).swiftUI
    case .neutralFill: return (palette == .light ? palette.border : palette.neutralFill).swiftUI
    case .toneFill(let role): return role.fillPair(in: palette).fill.swiftUI
    case .onTone(let role): return role.fillPair(in: palette).on.swiftUI
    case .surface: return palette.surface.swiftUI
    // Only an icon has the sky's tones (`SkyGlyphView`).
    case .sky: return palette.foreground.swiftUI
    }
  }

  // MARK: Nodes

  private func node(_ draw: WidgetDraw) -> AnyView {
    switch draw {
    case .stack(let axis, let space, let align, let box, let children):
      let spacing = WidgetScale.space(space)
      // An even column is a list of rows that keep their content height (`EvenRows`); an even row shares its width.
      if box.even, axis == .column {
        return boxed(AnyView(EvenRows(cols: 1, spacing: spacing) { ForEach(children.indices, id: \.self) { node(children[$0]) } }), box)
      }
      let inner = children.map { child -> AnyView in
        guard box.even else { return node(child) }
        return AnyView(node(child).frame(maxWidth: .infinity, alignment: .leading))
      }
      // A stretched box that is centred centres its content in the room it is given, never leaves it at the top.
      if axis == .row {
        let line = HStack(alignment: vertical(align), spacing: spacing) { ForEach(inner.indices, id: \.self) { inner[$0] } }
        return boxed(
          leastLines != 1 ? wrappingRow(children, inner, line: line, align: align, spacing: spacing) : AnyView(line),
          box, stretched: Alignment(horizontal: .leading, vertical: align == .center ? .center : .top), holds: !children.isEmpty)
      }
      return boxed(
        AnyView(VStack(alignment: horizontal(align), spacing: spacing) { ForEach(inner.indices, id: \.self) { inner[$0] } }),
        box, stretched: Alignment(horizontal: align == .center ? .center : .leading, vertical: align == .center ? .center : .top), holds: !children.isEmpty)
    case .grid(let cols, let space, let box, let children):
      let spacing = WidgetScale.space(space)
      let inner = children.map(node)
      if box.even, keepsWords {
        var cells = self
        cells.inCell = true
        return boxed(
          AnyView(EvenRows(cols: max(cols, 1), spacing: spacing, yields: true) { ForEach(children.indices, id: \.self) { cells.node(children[$0]) } }),
          box)
      }
      if box.even { return boxed(AnyView(EvenRows(cols: max(cols, 1), spacing: spacing) { ForEach(inner.indices, id: \.self) { inner[$0] } }), box) }
      let columns = Array(repeating: GridItem(.flexible(), spacing: spacing), count: max(cols, 1))
      return boxed(
        AnyView(LazyVGrid(columns: columns, spacing: spacing) { ForEach(inner.indices, id: \.self) { inner[$0] } }), box)
    case .spacer: return AnyView(Spacer(minLength: 0))
    case .slot(let slot, let child): return placed(node(child), in: slot)
    case .text(let value, let size, let weight, let ink, let lines, true, let said) where inCell:
      return AnyView(unbroken(value, points: WidgetScale.text(size), weight: weight, ink: ink, lines: lines, whole: lines == 1).said(said))
    case .text(let value, let size, let weight, let ink, let lines, _, let said) where inWrappedRow:
      return AnyView(unbroken(value, points: WidgetScale.text(size), weight: weight, ink: ink, lines: lines, whole: false).said(said))
    case .text(let value, let size, let weight, let ink, let lines, let shrink, let said):
      return AnyView(
        Text(value).font(.system(size: WidgetScale.text(size), weight: WidgetScale.weight(weight)))
          .foregroundStyle(color(ink)).lineLimit(leastLines.map { max(lines, $0) }).minimumScaleFactor(shrink ? 0.5 : 1)
          .widgetAccentable(ink.isAccent(weight: weight)).said(said))
    case .timer(let date, _, let size, let weight, let ink):
      return AnyView(
        Text(date, style: .timer).font(.system(size: WidgetScale.text(size), weight: WidgetScale.weight(weight)).monospacedDigit())
          .foregroundStyle(color(ink)).lineLimit(1).multilineTextAlignment(.trailing).widgetAccentable(ink.isAccent(weight: weight)))
    case .icon(let key, let size, .sky) where SkyGlyph.layers(key) != nil:
      return AnyView(SkyGlyphView(key: key, side: WidgetScale.icon(size), look: oneHue ? .oneHue : .page))
    case .icon(let key, let size, let ink):
      return AnyView(CatalogIconView(key: key, side: WidgetScale.icon(size)).foregroundStyle(color(ink)).widgetAccentable(ink.isAccent))
    case .gauge(let fraction, let look, let size, let ink, let center):
      return gauge(fraction: fraction, look: look, size: size, ink: ink, center: center)
    case .ringRow(let ring, let name, let value, let range): return ringRow(ring: ring, name: name, value: value, range: range)
    case .faceRows(let low, let center, let high, let words): return AnyView(faceRows(low: low, center: center, high: high).spoken(words))
    case .faceValue(let center, let foot): return faceValue(center: center, foot: foot)
    case .fitting(let choices):
      let inner = choices.map(node)
      return AnyView(ViewThatFits(in: .horizontal) { ForEach(inner.indices, id: \.self) { inner[$0] } })
    case .sparkline(let spark, let ink, let size):
      return AnyView(sparkline(spark, ink: ink, size: size).widgetAccentable(ink.isAccent))
    case .image(let data): return picture(data)
    case .tile(let item): return tile(item)
    case .button(let action, let command, let child): return button(action, command, child)
    case .controls(let controls, let size, let tone, let toneOn):
      // No control left to draw (an unread slider was the only one): no padded empty box in the layout.
      if controls.isEmpty { return AnyView(EmptyView()) }
      return AnyView(controlStrip(controls, size: size, tone: tone, toneOn: toneOn))
    case .swatch(let ink, let size):
      return AnyView(Capsule().fill(color(ink)).frame(width: 3, height: WidgetScale.text(size) + 2).widgetAccentable(ink.isAccent))
    case .divider(let axis):
      // The step the neutral fill takes on this surface, one device pixel thick, across the stack it sits in.
      let line = Rectangle().fill(color(.neutralFill))
      return AnyView(
        axis == .row
          ? AnyView(line.frame(width: 1 / displayScale).frame(maxHeight: .infinity))
          : AnyView(line.frame(height: 1 / displayScale).frame(maxWidth: .infinity)))
    case .pages(let list): return pages(list)
    case .timeline(let items, let ticks, let from, let to, let now, let size):
      return AnyView(
        TimelineLeaf(
          items: items, ticks: ticks, from: from, to: to, now: now, labelSize: WidgetScale.text(size), palette: palette,
          inkOf: { color($0) }))
    case .schedule(let schedule):
      return AnyView(ScheduleLeaf(schedule: schedule, ink: color(.foreground), rule: color(.foreground).opacity(0.33)))
    case .spans(let spans):
      return AnyView(
        SpansLeaf(
          spans: spans, head: node, inkOf: { color($0) }, fill: oneHue ? WidgetSoft.fillAlpha : WidgetSoft.barAlpha(dark: colorScheme == .dark),
          landing: landing))
    case .notice(let text):
      // In one hue (the lock screen, a tinted face) it stands alone over a photo: the full ink.
      return AnyView(Text(text).font(.footnote).foregroundStyle(color(oneHue ? .foreground : .muted)))
    }
  }

  /// The sizes such a text is tried at, the last one whatever its width.
  private static let wordScales: [CGFloat] = [1, 0.9, 0.8, 0.7, 0.6, 0.5]

  /// The text at the largest size at which it fits without breaking: the text itself when it is
  /// `whole`, else each of its words.
  private func unbroken(_ value: String, points: CGFloat, weight: WidgetWeight, ink: DrawInk, lines: Int, whole: Bool) -> some View {
    let parts = whole ? [value] : value.split(whereSeparator: \.isWhitespace).map(String.init)
    return ViewThatFits(in: .horizontal) {
      ForEach(Self.wordScales, id: \.self) { scale in
        let font = Font.system(size: points * scale, weight: WidgetScale.weight(weight))
        UnbrokenText {
          Text(value).font(font).foregroundStyle(color(ink)).lineLimit(leastLines.map { max(lines, $0) }).minimumScaleFactor(inCell ? 0.5 / scale : 1)
            .widgetAccentable(ink.isAccent(weight: weight))
          ForEach(parts.indices, id: \.self) { Text(parts[$0]).font(font).lineLimit(1).fixedSize().hidden() }
        }
      }
    }
  }

  /// A row of a narrow host, where texts wrap: a stack offers its children equal shares, so a word beside a short name would
  /// wrap with room to spare. When everything fits on one line the texts beside the growing one keep their own width; when it
  /// does not, the shares decide and a wrapped word stays against its edge.
  private func wrappingRow(_ children: [WidgetDraw], _ inner: [AnyView], line: some View, align: WidgetAlign, spacing: CGFloat) -> AnyView {
    let grows = children.map { child -> Bool in
      if case .slot(let slot, _) = child { return slot.grow }
      return false
    }
    guard grows.contains(true) else { return AnyView(line) }
    var words = self
    words.inWrappedRow = keepsWords
    let wrapped = keepsWords ? children.map { words.node($0) } : inner
    return AnyView(
      ViewThatFits(in: .horizontal) {
        HStack(alignment: vertical(align), spacing: spacing) {
          ForEach(inner.indices, id: \.self) { inner[$0].layoutPriority(grows[$0] ? 0 : 1) }
        }
        HStack(alignment: vertical(align), spacing: spacing) {
          ForEach(wrapped.indices, id: \.self) { wrapped[$0].multilineTextAlignment(grows[$0] ? .leading : .trailing) }
        }
      })
  }

  /// One page of a list over its pager. Every page is laid out in the same place and only the current one is seen, so the list
  /// is always as tall as its fullest page, whatever its rows need, and nothing below it moves when a page is turned.
  private func pages(_ list: DrawPages) -> AnyView {
    let current = pageBook.page(of: list.key, in: list.pages)
    let spacing = WidgetScale.space(list.space)
    let line = { node(.divider(axis: .column)) }
    return boxed(
      AnyView(
        VStack(spacing: spacing) {
          ZStack(alignment: .topLeading) {
            ForEach(0..<list.pages.count, id: \.self) { page in
              let rows = list.pages.rows(on: page)
              VStack(alignment: .leading, spacing: spacing) {
                ForEach(rows, id: \.self) { row in
                  if list.divided, row > rows.lowerBound { line() }
                  node(list.rows[row])
                }
              }
              .frame(maxWidth: .infinity, alignment: .leading)
              .opacity(page == current ? 1 : 0)
              .accessibilityHidden(page != current)
            }
          }
          if list.divided { line() }
          pager(list, current: current)
        }), list.box)
  }

  /// Back, the range, forward.
  private func pager(_ list: DrawPages, current: Int) -> some View {
    HStack(spacing: WidgetScale.space(.m)) {
      pagerArrow(list, current: current, forward: false)
      Text(list.words.range(current, in: list.pages))
        .font(.system(size: WidgetScale.text(.m)).monospacedDigit())
        .foregroundStyle(color(.muted)).lineLimit(1).minimumScaleFactor(0.5)
        .frame(maxWidth: .infinity)
        .accessibilityLabel(list.words.spokenRange(current, in: list.pages))
      pagerArrow(list, current: current, forward: true)
    }
  }

  /// One arrow. With nowhere to go it stays in its place, dimmed and disabled. Its value is the range on screen, so a screen
  /// reader says what a tap brought.
  private func pagerArrow(_ list: DrawPages, current: Int, forward: Bool) -> some View {
    let enabled = forward ? list.pages.canGoForward(from: current) : list.pages.canGoBack(from: current)
    return Button {
      turnPage?(list, forward ? 1 : -1)
    } label: {
      CatalogIconView(key: forward ? "chevron-right" : "chevron-left", side: WidgetScale.icon(.s))
        .foregroundStyle(color(.foreground))
        .frame(width: PagerMetrics.touch, height: PagerMetrics.face)
        .background(RoundedRectangle(cornerRadius: PagerMetrics.corner, style: .continuous).fill(color(.neutralFill)))
        .opacity(enabled ? 1 : PagerMetrics.dimmed)
        .frame(width: PagerMetrics.touch, height: PagerMetrics.touch)
        .contentShape(Rectangle())
    }
    .buttonStyle(PagerArrowStyle())
    .disabled(!enabled)
    .accessibilityLabel(forward ? list.words.next : list.words.previous)
    .accessibilityValue(list.words.spokenRange(current, in: list.pages))
  }

  private func vertical(_ align: WidgetAlign) -> VerticalAlignment {
    switch align {
    case .start: return .top
    case .center: return .center
    case .end: return .bottom
    case .baseline: return .firstTextBaseline
    }
  }

  private func horizontal(_ align: WidgetAlign) -> HorizontalAlignment {
    switch align {
    case .start, .baseline: return .leading
    case .center: return .center
    case .end: return .trailing
    }
  }

  /// A text in its slot: a reserved width (`DrawSlot.reservedPoints`), or the rest of the row.
  private func placed(_ view: AnyView, in slot: DrawSlot) -> AnyView {
    let alignment: Alignment
    switch slot.align {
    case .start, .baseline: alignment = .leading
    case .center: alignment = .center
    case .end: alignment = .trailing
    }
    // The lines of a text of a tile are centred on each other too.
    let view = inCell && slot.align == .center ? AnyView(view.multilineTextAlignment(.center)) : view
    if slot.grow { return AnyView(view.frame(maxWidth: .infinity, alignment: alignment)) }
    let points = DrawSlot.reservedPoints(characters: slot.width, textPoints: Double(WidgetScale.text(slot.size)))
    return AnyView(view.frame(width: CGFloat(points), alignment: alignment))
  }

  /// A box's room first (it takes what the parent has left), then its padding, fill and outline around that room: a
  /// filled node that grows is filled across the room, not just behind its content.
  private func boxed(_ view: AnyView, _ box: DrawBox, stretched: Alignment = .topLeading, holds: Bool = true) -> AnyView {
    var out = view
    if box.grow || box.stretch {
      out = AnyView(
        out.frame(
          maxWidth: box.grow ? .infinity : nil, maxHeight: box.stretch ? .infinity : nil,
          alignment: box.stretch ? stretched : .leading))
    }
    if box.pad != .none || box.padX != nil {
      out = AnyView(out.padding(.vertical, WidgetScale.space(box.pad)).padding(.horizontal, WidgetScale.space(box.padX ?? box.pad)))
    }
    if let width = box.width { out = AnyView(out.frame(width: width)) }
    if let height = box.height { out = AnyView(out.frame(height: height)) }
    if let fill = box.fill {
      let base = box.soft ? color(fill).opacity(WidgetSoft.fillAlpha) : self.fill(fill, underContent: holds)
      out = AnyView(out.background(shape(box.shape, box.corner).fill(base).widgetAccentable(fill.isAccent)))
    }
    if let outline = box.outline {
      // A dashed ring is cut in 3 pt steps; a plain one is the same 1 pt line it always was.
      let style = StrokeStyle(lineWidth: 1, dash: box.dashed ? [3, 3] : [])
      out = AnyView(out.overlay(shape(box.shape, box.corner).stroke(color(outline), style: style)))
    }
    if box.centredText { out = AnyView(out.multilineTextAlignment(.center)) }
    if box.dim { out = AnyView(out.opacity(0.4)) }
    if box.dimWhileBusy, dimsWhileBusy, #available(iOS 17, macOS 14, *) { out = AnyView(out.invalidatableContent()) }
    if let target = box.link, let url = landing?(target) { out = AnyView(Link(destination: url) { out }) }
    if let spoken = box.accessibility { out = AnyView(out.accessibilityElement(children: .ignore).accessibilityLabel(spoken)) }
    return out
  }

  private func shape(_ shape: WidgetShape, _ corner: DrawCorner) -> AnyShape {
    switch shape {
    case .rect:
      let radius: CGFloat = corner == .cell ? 13 : corner == .control ? 7 : 6
      return AnyShape(RoundedRectangle(cornerRadius: radius, style: .continuous))
    case .circle: return AnyShape(Circle())
    case .capsule: return AnyShape(Capsule())
    }
  }

  private func gauge(fraction: Double?, look: DrawGaugeLook, size: WidgetSize, ink: DrawInk, center: WidgetDraw?) -> AnyView {
    let drawn: AnyView
    switch look.style {
    case .bar: drawn = bar(fraction: fraction, ink: ink, zones: [], knob: false, scale: look.scale)
    case .zones: drawn = bar(fraction: fraction, ink: ink, zones: look.zones, knob: true, scale: nil)
    case .ring, .full: drawn = dial(fraction: fraction, look: look, size: size, ink: ink, center: center)
    }
    return AnyView(drawn.spoken(look.spoken))
  }

  /// What the filled part of a gauge is painted with: the gauge's ink, or its colour scale. `gradient` lays the scale along the
  /// whole range (`gradient` is the track-long shading, so the fill ends in the colour of where the value sits); `value` is
  /// one solid colour read at the fraction. `shadeFrom` is where that scale starts from in one hue.
  private func fillStyle(_ scale: DrawGaugeScale?, fraction: Double, ink: DrawInk, shadeFrom: Double = 0.5, gradient: (Gradient) -> AnyShapeStyle) -> AnyShapeStyle {
    guard let scale else { return AnyShapeStyle(color(ink)) }
    // In one hue a colour scale says nothing: the shading is the same scale in opacity, the single colour is full.
    if oneHue {
      guard scale.mode == .gradient else { return AnyShapeStyle(Color.white) }
      return gradient(Gradient(colors: [.white.opacity(shadeFrom), .white]))
    }
    switch scale.mode {
    case .value: return AnyShapeStyle(scale.color(at: fraction, in: palette).swiftUI)
    case .gradient:
      var stops = [Gradient.Stop(color: scale.from.color(in: palette).swiftUI, location: 0)]
      if let mid = scale.mid { stops.append(Gradient.Stop(color: mid.color(in: palette).swiftUI, location: 0.5)) }
      stops.append(Gradient.Stop(color: scale.to.color(in: palette).swiftUI, location: 1))
      return gradient(Gradient(stops: stops))
    }
  }

  /// The ring (an open arc) or the full 360 degree ring, with an optional marker dot where the value ends.
  private func dial(fraction: Double?, look: DrawGaugeLook, size: WidgetSize, ink: DrawInk, center: WidgetDraw?) -> AnyView {
    if look.fills { return face(fraction: fraction, look: look, ink: ink, center: center) }
    let asked = WidgetScale.gauge(size)
    let inner = center.map(node)
    // The size asked for, or what the family has room for: the shorter wide faces are less than a large ring tall.
    return AnyView(
      GeometryReader { proxy in
        let side = min(asked, proxy.size.width, proxy.size.height)
        let line = max(side * 0.1, 3)
        ZStack {
          arcs(fraction: fraction, look: look, ink: ink, side: side, line: line)
          if let inner { inner.padding(.horizontal, line * 1.5) }
        }
        .frame(width: side, height: side)
      }
      .aspectRatio(1, contentMode: .fit)
      .frame(maxWidth: asked, maxHeight: asked))
  }

  /// A ring that is the whole of a round face: as large as the face, its number as large as the ring leaves room for, and the
  /// range ends at the foot of the open arc (`GaugeFace`).
  private func face(fraction: Double?, look: DrawGaugeLook, ink: DrawInk, center: WidgetDraw?) -> AnyView {
    AnyView(
      GeometryReader { proxy in
        let side = min(proxy.size.width, proxy.size.height)
        let line = side * CGFloat(GaugeFace.line)
        let ends = look.style == .ring ? GaugeFace.ends(look, side: Double(side)) : nil
        ZStack {
          arcs(fraction: fraction, look: look, ink: ink, side: side, line: line)
          if let icon = look.icon {
            CatalogIconView(key: icon, side: side * CGFloat(GaugeFace.icon)).foregroundStyle(color(ink)).widgetAccentable()
              .offset(y: -side * CGFloat(GaugeFace.iconRise))
          }
          faceCenter(center, points: side * CGFloat(look.icon == nil ? GaugeFace.number : GaugeFace.iconNumber), width: max(side - line * 3, 0))
            .offset(y: side * CGFloat(look.icon != nil ? GaugeFace.iconDrop : ends == nil ? 0 : -GaugeFace.numberRise))
          if let ends {
            let low = ends.low, high = ends.high, points = CGFloat(ends.points)
            // An end with no answer keeps its place, so the other one stays under its own end of the arc.
            HStack(spacing: side * CGFloat(GaugeFace.ringGap(low, high))) {
              faceLabel(low.isEmpty ? high : low, points: points, weight: .semibold, paint: endPaint(look, ink: ink, at: 0), isAccent: look.coloured).opacity(low.isEmpty ? 0 : 1)
              faceLabel(high.isEmpty ? low : high, points: points, weight: .semibold, paint: endPaint(look, ink: ink, at: 1), isAccent: look.coloured).opacity(high.isEmpty ? 0 : 1)
            }
            .position(x: side / 2, y: side * CGFloat(GaugeFace.labelCenter))
          }
        }
        .frame(width: side, height: side)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
      })
  }

  /// An arc and its value side by side: the arc's ends are written under it and the value takes the room they leave. Where they
  /// could not be read there, the range is a text beside the arc again. A screen reader hears it once, as the arc says it.
  private func ringRow(ring: WidgetDraw, name: WidgetDraw?, value: WidgetDraw, range: String) -> AnyView {
    guard case .gauge(_, let look, _, _, _) = ring else { return node(ring) }
    return AnyView(
      GeometryReader { proxy in
        let side = min(proxy.size.height, proxy.size.width, CGFloat(GaugeFace.ringBeside))
        let written = GaugeFace.ends(look, side: Double(side)) != nil
        HStack(spacing: WidgetScale.space(.s)) {
          node(ring).frame(width: side, height: side)
          VStack(alignment: .leading, spacing: 0) {
            if let name { node(name) }
            if written { node(value.sized(.xl)) } else { node(value) }
            if !written { node(.text(range, size: .xs, weight: .regular, ink: .muted, lines: 1, shrink: true)) }
          }
        }
        .frame(width: proxy.size.width, height: proxy.size.height, alignment: .leading)
      }
      .spoken(look.spoken))
  }

  /// The minimum, the value and the maximum on a round face: the value holds the middle, the ends share one size and are as
  /// bright as the value: muted, they are lost on a dimmed face.
  private func faceRows(low: String, center: WidgetDraw, high: String) -> AnyView {
    AnyView(
      GeometryReader { proxy in
        let side = min(proxy.size.width, proxy.size.height)
        let points = side * CGFloat(GaugeFace.rowLabels(low, high))
        ZStack {
          faceCenter(center, points: side * CGFloat(GaugeFace.rowNumber), width: side * 0.9)
          faceLabel(low, points: points, weight: .semibold, paint: color(.foreground), isAccent: false).offset(y: -side * CGFloat(GaugeFace.rowOffset))
          faceLabel(high, points: points, weight: .semibold, paint: color(.foreground), isAccent: false).offset(y: side * CGFloat(GaugeFace.rowOffset))
        }
        .frame(width: side, height: side)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
      })
  }

  /// A plain value on a round face: the number as large as the face allows, its unit, its trend or its last hours under it.
  private func faceValue(center: WidgetDraw, foot: DrawFaceFoot) -> AnyView {
    AnyView(
      GeometryReader { proxy in
        let side = min(proxy.size.width, proxy.size.height)
        ZStack {
          faceCenter(center, points: side * CGFloat(GaugeFace.rowNumber), width: side * 0.9)
            .offset(y: foot == .nothing ? 0 : -side * CGFloat(GaugeFace.valueRise))
          faceFoot(foot, side: side)
        }
        .frame(width: side, height: side)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
      })
  }

  @ViewBuilder private func faceFoot(_ foot: DrawFaceFoot, side: CGFloat) -> some View {
    let drop = side * CGFloat(GaugeFace.unitDrop)
    switch foot {
    case .nothing: EmptyView()
    // The number above has said it.
    case .unit(let unit): faceLabel(unit, points: side * CGFloat(GaugeFace.rowLabels(unit, ""))).offset(y: drop).accessibilityHidden(true)
    case .trend(let icon, let change, let ink, let words):
      // A change too long to be read leaves its place to the arrow.
      let asked = side * CGFloat(GaugeFace.trendLabel(change))
      let fits = asked >= CGFloat(GaugeFace.legible)
      let points = fits ? asked : side * CGFloat(GaugeFace.rowLabel)
      HStack(spacing: points * 0.15) {
        CatalogIconView(key: icon, side: points * CGFloat(GaugeFace.arrow)).foregroundStyle(color(ink)).widgetAccentable()
        if fits { faceLabel(change, points: points, paint: color(ink)) }
      }
      .spoken(DrawSpoken(label: words, value: ""))
      .offset(y: drop)
    case .line(let points, let ink):
      SparklineShape(points: points)
        .stroke(color(ink), style: StrokeStyle(lineWidth: max(side * CGFloat(GaugeFace.chartLine), 1.5), lineCap: .round, lineJoin: .round))
        .frame(width: side * CGFloat(GaugeFace.chartWidth), height: side * CGFloat(GaugeFace.chartHeight))
        .offset(y: side * CGFloat(GaugeFace.chartDrop)).widgetAccentable()
    }
  }

  @ViewBuilder private func faceCenter(_ center: WidgetDraw?, points: CGFloat, width: CGFloat) -> some View {
    if case .text(let value, _, _, let ink, _, _, let said)? = center {
      Text(value).font(.system(size: CGFloat(GaugeFace.fitted(value, points: Double(points), width: Double(width))), weight: .semibold).monospacedDigit())
        .foregroundStyle(color(ink)).lineLimit(1).minimumScaleFactor(0.4)
        .frame(width: width).said(said)
    } else if let center {
      node(center).frame(width: width)
    }
  }

  private func faceLabel(_ text: String, points: CGFloat, weight: Font.Weight = .medium, paint: Color? = nil, isAccent: Bool? = nil) -> some View {
    Text(text).font(.system(size: points, weight: weight).monospacedDigit()).foregroundStyle(paint ?? color(.muted)).fixedSize()
      .widgetAccentable(isAccent ?? (paint != nil))
  }

  /// The ends of a coloured arc are written in the colour the arc has there, those of any other as bright as the value.
  private func endPaint(_ look: DrawGaugeLook, ink: DrawInk, at position: Double) -> Color {
    guard look.coloured else { return color(.foreground) }
    if !oneHue, let scale = look.scale, scale.mode == .gradient { return scale.color(at: position, in: palette).swiftUI }
    return color(ink)
  }

  /// What each band of a coloured arc is painted with: its zone, or the ink or scale of the gauge.
  private func bandPaints(_ look: DrawGaugeLook, fraction: Double?, ink: DrawInk) -> [AnyShapeStyle] {
    let count = look.zones.count
    let sweep = arcSweep(look)
    if count == 0 {
      return [fillStyle(look.scale, fraction: fraction ?? 0, ink: ink, shadeFrom: look.fills ? DrawInk.faceShadeLevel : 0.5) { AnyShapeStyle(arcGradient($0, sweep: sweep)) }]
    }
    return look.zones.enumerated().map { index, zone in
      let level = look.fills ? DrawInk.faceZoneLevel(index, of: count) : DrawInk.zoneLevel(index, of: count)
      return AnyShapeStyle(oneHue ? Color.white.opacity(level) : zone.role.color(in: palette).swiftUI)
    }
  }

  /// An arc that is a whole face is open wider at its foot, for the ends written there.
  private func arcSweep(_ look: DrawGaugeLook) -> Double { look.fills ? GaugeFace.sweep : GaugeArc.sweep }

  private func arcGradient(_ gradient: Gradient, sweep: Double) -> AngularGradient {
    let start = GaugeArc.start(of: sweep)
    return AngularGradient(gradient: gradient, center: .center, startAngle: .degrees(start), endAngle: .degrees(start + sweep))
  }

  /// An arc coloured all along, cut open around the marker that shows the value, so the marker is told from it in one hue too.
  private func colouredArc(fraction: Double?, look: DrawGaugeLook, ink: DrawInk, side: CGFloat, line: CGFloat) -> some View {
    let sweep = arcSweep(look)
    let stretches = GaugeFace.stretches(look.arcBands(fraction: fraction), marker: fraction, reach: markerReach(side: side, line: line, sweep: sweep))
    let paints = bandPaints(look, fraction: fraction, ink: ink)
    let accented = look.zones.isEmpty
    return ZStack {
      ForEach(stretches.indices, id: \.self) { index in arcStretch(stretches[index], paint: paints[stretches[index].band], line: line, sweep: sweep) }
      if let fraction {
        arcDot(at: fraction, paint: AnyShapeStyle(accented ? markerPaint(look, fraction: fraction, ink: ink) : color(.foreground)), line: line, sweep: sweep)
      }
    }
    .widgetAccentable(accented)
  }

  /// Half of the room a marker set apart takes, as a share of the sweep.
  private func markerReach(side: CGFloat, line: CGFloat, sweep: Double) -> Double {
    Double(line) * (1 + GaugeFace.markerGap) / (Double(side - line) / 2) / (sweep * .pi / 180)
  }

  /// An arc filled up to the value and cut open around its marker (`DrawGaugeLook.markedBands`): where the value is does not
  /// rest on telling two levels of one hue apart.
  private func markedArc(_ bands: [DrawGaugeZone], fraction: Double, fill: AnyShapeStyle, track: Color, side: CGFloat, line: CGFloat, sweep: Double) -> some View {
    let stretches = GaugeFace.stretches(bands, marker: fraction, reach: markerReach(side: side, line: line, sweep: sweep))
    return ZStack {
      ForEach(stretches.indices, id: \.self) { index in
        let filled = stretches[index].band == 0
        arcStretch(stretches[index], paint: filled ? fill : AnyShapeStyle(track), line: line, sweep: sweep).widgetAccentable(filled)
      }
      arcDot(at: fraction, paint: AnyShapeStyle(color(.foreground)), line: line, sweep: sweep)
    }
  }

  /// One stretch: straight at its cuts, round where it is an extremity of the arc, like every other ring.
  private func arcStretch(_ stretch: DrawArcStretch, paint: AnyShapeStyle, line: CGFloat, sweep: Double) -> some View {
    ZStack {
      GaugeStretch(from: stretch.from, to: stretch.to, sweep: sweep).stroke(paint, style: StrokeStyle(lineWidth: line))
      if stretch.from == 0 { GaugeCap(atStart: true, line: line, sweep: sweep).fill(paint) }
      if stretch.to == 1 { GaugeCap(atStart: false, line: line, sweep: sweep).fill(paint) }
    }
  }

  private func arcDot(at position: Double, paint: AnyShapeStyle, line: CGFloat, sweep: Double) -> some View {
    GaugeStretch(from: position, to: position + 0.0001, sweep: sweep).stroke(paint, style: StrokeStyle(lineWidth: line, lineCap: .round))
  }

  /// The marker of a coloured arc looks like the arc where it stands.
  private func markerPaint(_ look: DrawGaugeLook, fraction: Double, ink: DrawInk) -> Color {
    if oneHue { return .white }
    return look.scale.map { $0.color(at: fraction, in: palette).swiftUI } ?? color(ink)
  }

  /// The track, the filled part and the marker of a ring `side` wide.
  private func arcs(fraction: Double?, look: DrawGaugeLook, ink: DrawInk, side: CGFloat, line: CGFloat) -> some View {
    let round = StrokeStyle(lineWidth: line, lineCap: .round)
    let full = look.style == .full
    let coloured = !full && !look.arcBands(fraction: fraction).isEmpty
    let track = look.fills ? faceTrack(look, fraction: fraction) : track
    let sweep = arcSweep(look)
    let marked = look.markedBands(fraction: fraction)
    // In one hue the fill of a whole face is full: shaded or dimmed, it would be as dark as the empty part.
    let isFull = look.fills && oneHue
    let scale = isFull ? nil : look.scale
    let ink = isFull && !coloured ? DrawInk.foreground : ink
    return ZStack {
      if coloured {
        colouredArc(fraction: fraction, look: look, ink: ink, side: side, line: line)
      } else if let fraction, !marked.isEmpty {
        markedArc(
          marked, fraction: fraction, fill: fillStyle(scale, fraction: fraction, ink: ink) { AnyShapeStyle(arcGradient($0, sweep: sweep)) },
          track: track, side: side, line: line, sweep: sweep)
      } else if full {
        GaugeRing(fraction: 1).stroke(track, style: StrokeStyle(lineWidth: line))
        if let fraction {
          let paint = fillStyle(scale, fraction: fraction, ink: ink) {
            AnyShapeStyle(AngularGradient(gradient: $0, center: .center, startAngle: .degrees(-90), endAngle: .degrees(270)))
          }
          GaugeRing(fraction: fraction).stroke(paint, style: round).widgetAccentable()
        }
      } else {
        GaugeArc(fraction: 1, sweep: sweep).stroke(track, style: round)
        if let fraction {
          let paint = fillStyle(scale, fraction: fraction, ink: ink) { AnyShapeStyle(arcGradient($0, sweep: sweep)) }
          GaugeArc(fraction: fraction, sweep: sweep).stroke(paint, style: round).widgetAccentable()
        }
      }
      if look.marker, let fraction, !full, !coloured, marked.isEmpty {
        let end = GaugeArc.end(of: fraction, in: side - line)
        Circle().fill(color(.foreground)).frame(width: line * 1.1, height: line * 1.1).position(x: end.x, y: end.y)
      }
    }
    .padding(line / 2)
    .frame(width: side, height: side)
  }

  /// A capsule track filled to the fraction; a zones bar paints its bands in their roles and sits a knob on the value.
  private func bar(fraction: Double?, ink: DrawInk, zones: [DrawGaugeZone], knob: Bool, scale: DrawGaugeScale?) -> AnyView {
    let height = WidgetScale.barHeight
    return AnyView(
      GeometryReader { proxy in
        let width = proxy.size.width
        ZStack(alignment: .leading) {
          if zones.isEmpty {
            Capsule().fill(track)
            if let fraction {
              let paint = fillStyle(scale, fraction: fraction, ink: ink) {
                AnyShapeStyle(LinearGradient(gradient: $0, startPoint: .leading, endPoint: .trailing))
              }
              // The shading spans the whole track; only the filled part of it shows.
              Capsule().fill(paint).frame(width: width, height: height)
                .mask(alignment: .leading) { Capsule().frame(width: width * CGFloat(min(max(fraction, 0), 1)), height: height) }
                .widgetAccentable()
            }
          } else {
            HStack(spacing: 0) {
              ForEach(Array(zones.enumerated()), id: \.offset) { index, zone in
                Rectangle().fill(oneHue ? .white.opacity(DrawInk.zoneLevel(index, of: zones.count)) : zone.role.color(in: palette).swiftUI).frame(width: width * CGFloat(zone.to - zone.from))
              }
            }
            .frame(width: width, height: height, alignment: .leading)
            .clipShape(Capsule())
          }
          if knob, let fraction {
            Circle().fill(color(.foreground)).overlay(Circle().stroke(oneHue ? Color.black : palette.surface.swiftUI, lineWidth: 2))
              .frame(width: height * 2, height: height * 2)
              .offset(x: width * CGFloat(min(max(fraction, 0), 1)) - height)
          }
        }
        .frame(height: height).frame(maxHeight: .infinity, alignment: .center)
      }
      .frame(height: height * 2))
  }

  private func sparkline(_ spark: DrawSparkline, ink: DrawInk, size: WidgetSize) -> AnyView {
    let tint = color(ink)
    let line = StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round)
    let height = WidgetScale.icon(size)
    switch spark.style {
    case .line:
      return AnyView(SparklineShape(points: spark.points).stroke(tint, style: line).frame(height: height))
    case .area:
      return AnyView(
        ZStack {
          SparklineShape(points: spark.points, filled: true).fill(tint.opacity(0.18))
          SparklineShape(points: spark.points).stroke(tint, style: line)
        }
        .frame(height: height))
    case .bars:
      return AnyView(
        ZStack {
          BarsShape(points: spark.points, latest: false).fill(tint.opacity(0.4))
          BarsShape(points: spark.points, latest: true).fill(tint)
        }
        .frame(height: height))
    case .extremes:
      return AnyView(
        extremes(spark, tint: tint, line: line).frame(height: height))
    }
  }

  /// The line with a dot on its first lowest and its last highest point, and their numbers beside them where there is room.
  /// The line is open behind a number, so it reads in one hue too.
  private func extremes(_ spark: DrawSparkline, tint: Color, line: StrokeStyle) -> some View {
    GeometryReader { proxy in
      let edge = CGFloat(SparkLabels.dot)
      // The dots stand on the edges of the line: they need their own room inside the frame.
      let laid = sparkPoints(spark.points, in: CGRect(origin: .zero, size: proxy.size).insetBy(dx: edge, dy: edge))
      let points = WidgetScale.text(.xxs)
      let places = SparkLabels.places(
        line: laid.map { SparkLabels.Point(x: Double($0.x), y: Double($0.y)) }, width: Double(proxy.size.width), height: Double(proxy.size.height),
        low: spark.low?.index ?? 0, high: spark.high?.index ?? 0, lowWidth: labelWidth(spark.low, points), highWidth: labelWidth(spark.high, points),
        text: Double(points))
      let numbers = [(spark.low, places.low), (spark.high, places.high)].compactMap { extreme, place in
        place.map { place in
          CGRect(x: CGFloat(place.x), y: CGFloat(place.y), width: 0, height: 0)
            .insetBy(dx: -CGFloat(labelWidth(extreme, points)) / 2 - 1, dy: -points / 2)
        }
      }
      ZStack(alignment: .topLeading) {
        Path { path in path.addLines(laid) }.stroke(tint, style: line)
          .mask { OpenedFrame(holes: numbers).fill(style: FillStyle(eoFill: true)) }
        extremeMark(spark.low, at: laid, place: places.low, ink: .role(.info), points: points)
        extremeMark(spark.high, at: laid, place: places.high, ink: .role(.danger), points: points)
      }
    }
  }

  private func labelWidth(_ extreme: DrawExtreme?, _ points: CGFloat) -> Double {
    GaugeFace.ems(extreme?.text ?? "") * Double(points)
  }

  @ViewBuilder private func extremeMark(_ extreme: DrawExtreme?, at laid: [CGPoint], place: SparkLabels.Place?, ink: DrawInk, points: CGFloat) -> some View {
    if let extreme, laid.indices.contains(extreme.index) {
      let side = CGFloat(SparkLabels.dot) * 2
      Circle().fill(color(ink)).frame(width: side, height: side).position(laid[extreme.index])
        .spoken(DrawSpoken(label: extreme.spoken, value: ""))
      if let place {
        Text(extreme.text).font(.system(size: points, weight: .semibold).monospacedDigit())
          .foregroundStyle(color(ink)).fixedSize().accessibilityHidden(true).position(x: CGFloat(place.x), y: CGFloat(place.y))
      }
    }
  }

  private func picture(_ data: Data?) -> AnyView {
    #if canImport(UIKit)
    if let data, let image = UIImage(data: data) {
      return AnyView(Image(uiImage: image).resizable().scaledToFill().frame(maxWidth: .infinity, maxHeight: .infinity).clipped())
    }
    #endif
    let key = CatalogIcons.paths["camera"] != nil ? "camera" : ControlIcon.neutralKey
    return AnyView(
      CatalogIconView(key: key, side: WidgetScale.icon(.l)).foregroundStyle(color(.muted))
        .frame(maxWidth: .infinity, maxHeight: .infinity))
  }

  /// The common device tile (planning#1282): the catalog glyph in the tile's tone, the name and the state word.
  private func tile(_ item: WidgetItem) -> AnyView {
    func text(_ key: String) -> String {
      if case .text(let value)? = item[key] { return value }
      return ""
    }
    var tone = color(.muted)
    if case .ink(let ink)? = item["tone"] { tone = color(Self.drawInk(ink)) }
    let icon = CatalogIcons.paths[text("icon")] != nil ? text("icon") : ControlIcon.neutralKey
    return AnyView(
      VStack(alignment: .leading, spacing: 2) {
        CatalogIconView(key: icon, side: WidgetScale.icon(.m)).foregroundStyle(tone)
        Text(text("name")).font(.system(size: WidgetScale.text(.s), weight: .semibold)).foregroundStyle(color(.foreground))
          .lineLimit(1)
        Text(text("stateText")).font(.system(size: WidgetScale.text(.xs))).foregroundStyle(color(.muted)).lineLimit(1)
      }
      .frame(maxWidth: .infinity, alignment: .leading))
  }

  /// A tile's tone is one of the concrete inks (the data inks resolve against an item the tile does not carry).
  private static func drawInk(_ ink: WidgetInk) -> DrawInk {
    switch ink {
    case .foreground: return .foreground
    case .onPicture: return .onPicture
    case .primary: return .role(.primary)
    case .success: return .role(.success)
    case .warning: return .role(.warning)
    case .danger: return .role(.danger)
    case .info: return .role(.info)
    case .heat: return .role(.heat)
    case .live: return .role(.live)
    case .favourite: return .role(.favourite)
    case .subtle: return .subtle
    case .muted, .accent, .tone, .data, .onAccent, .toneOn, .accentOn, .sky: return .muted
    }
  }

  private func button(_ kind: WidgetAction, _ command: WidgetCommand?, _ child: WidgetDraw) -> AnyView {
    action(kind, command, node(child))
  }

  // MARK: Controls

  /// The strip of a device row: each control on its own line (a row has at most two secondaries), buttons as one segmented
  /// row, chips content-sized and wrapping to two lines. A button with a command is wrapped in the host's `action`.
  private func controlStrip(_ controls: [DrawControl], size: WidgetSize, tone: DrawInk, toneOn: DrawInk) -> some View {
    let side = WidgetScale.icon(size)
    let label = WidgetScale.text(size)
    // The strip takes the width it is given: its segments share it equally (a stepper's value sits between two equal ends).
    return VStack(spacing: 4) {
      ForEach(controls.indices, id: \.self) { index in
        switch controls[index] {
        case .buttons(let buttons):
          HStack(spacing: 4) {
            ForEach(buttons.indices, id: \.self) { control(buttons[$0], side: side, label: label, tone: tone, toneOn: toneOn) }
          }
        case .stepper(let minus, let value, let plus):
          HStack(spacing: 4) {
            control(minus, side: side, label: label, tone: tone, toneOn: toneOn)
            Text(value).font(.system(size: label, weight: .semibold).monospacedDigit()).foregroundStyle(color(.foreground))
              .lineLimit(1).minimumScaleFactor(Self.labelShrink).padding(.horizontal, 4)
            control(plus, side: side, label: label, tone: tone, toneOn: toneOn)
          }
        case .chips(let chips):
          chipRows(chips, label: label, tone: tone, toneOn: toneOn)
        }
      }
    }
    .frame(maxWidth: .infinity)
  }

  /// Chips wrap to at most two lines: the first half on the first, the rest below, so a row never grows past two.
  private func chipRows(_ chips: [DrawControlButton], label: CGFloat, tone: DrawInk, toneOn: DrawInk) -> some View {
    let split = chips.count > 3 ? (chips.count + 1) / 2 : chips.count
    let lines = [Array(chips[0..<split]), Array(chips[split...])].filter { !$0.isEmpty }
    return VStack(spacing: 4) {
      ForEach(lines.indices, id: \.self) { line in
        HStack(spacing: 4) {
          ForEach(lines[line].indices, id: \.self) { control(lines[line][$0], side: label + 4, label: label, tone: tone, toneOn: toneOn) }
        }
      }
    }
  }

  private static let labelShrink: CGFloat = 0.75

  private func control(_ button: DrawControlButton, side: CGFloat, label: CGFloat, tone: DrawInk, toneOn: DrawInk) -> AnyView {
    let ink = button.selected ? color(toneOn) : color(.foreground)
    let face = HStack(spacing: 3) {
      if let icon = button.icon { CatalogIconView(key: icon, side: side).foregroundStyle(ink) }
      if let text = button.label {
        // A label shrinks before it truncates; the tail ellipsis is the last resort.
        Text(text).font(.system(size: label, weight: .medium)).foregroundStyle(ink).lineLimit(1).minimumScaleFactor(Self.labelShrink)
      }
    }
    .padding(.horizontal, 4).padding(.vertical, 6)
    .frame(maxWidth: .infinity)
    // A segment is a soft tint of the tone; the selected one is the tone itself.
    .background(RoundedRectangle(cornerRadius: 6, style: .continuous).fill(button.selected ? fill(tone, underContent: true) : color(tone).opacity(WidgetSoft.fillAlpha)))
    // A button with no command is drawn dimmed.
    return action(.deviceRun, button.command, AnyView(face.opacity(button.command == nil ? Self.disabledOpacity : 1)))
  }

  private static let disabledOpacity = 0.4
}

/// What a widget's container is filled with: the camera's picture, the surface, or the accent tinted over it for a lit
/// state (a lock that is open, a light that is on). Accessories are drawn on the system's own background.
enum WidgetBackdrop {
  static let litFill = 0.22

  @ViewBuilder static func view(
    interpreter: WidgetInterpreter, draw: WidgetDraw, scheme: ColorScheme, accessory: Bool, sizeClass: WidgetSizeClass
  ) -> some View {
    let palette = (scheme == .light ? PaletteScheme.light : PaletteScheme.dark).palette
    if accessory {
      Color.clear
    } else if let picture = firstPicture(draw), let image = image(picture) {
      image
    } else if let tint = interpreter.backdropFill(in: palette, size: sizeClass) {
      tint.swiftUI
    } else if interpreter.tintsContainer {
      interpreter.accentRole.color(in: palette).mixed(over: palette.surface, amount: litFill).swiftUI
    } else {
      palette.surface.swiftUI
    }
  }

  /// The first picture in the tree, when there is one: it fills the container and the text over it takes the picture ink.
  private static func firstPicture(_ draw: WidgetDraw) -> Data? {
    switch draw {
    case .image(let data): return data
    case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return children.lazy.compactMap(firstPicture).first
    default: return nil
    }
  }

  private static func image(_ data: Data) -> AnyView? {
    #if canImport(UIKit)
    return UIImage(data: data).map { AnyView(Image(uiImage: $0).resizable().scaledToFill()) }
    #else
    return nil
    #endif
  }
}


/// The `timeline` leaf: gridlines with their labels, the items as rounded bars in their lane, a line at `now`. The axis
/// is whatever the source measures; the leaf only maps `from...to` onto its height.
private struct TimelineLeaf: View {
  let items: [DrawTimelineItem]
  let ticks: [DrawTick]
  let from: Double
  let to: Double
  let now: Double?
  let labelSize: CGFloat
  let palette: Palette
  let inkOf: (DrawInk) -> Color

  private let gutter: CGFloat = 20

  var body: some View {
    GeometryReader { proxy in
      let span = max(to - from, 1)
      let height = proxy.size.height
      let width = max(proxy.size.width - gutter, 1)
      ZStack(alignment: .topLeading) {
        ForEach(ticks.indices, id: \.self) { index in
          let y = CGFloat((ticks[index].at - from) / span) * height
          Path { path in
            path.move(to: CGPoint(x: gutter, y: y))
            path.addLine(to: CGPoint(x: proxy.size.width, y: y))
          }
          .stroke(palette.border.swiftUI, lineWidth: 0.5)
          Text(ticks[index].label).font(.system(size: labelSize)).foregroundStyle(palette.foregroundSubtle.swiftUI)
            .frame(width: gutter - 4, alignment: .trailing).offset(y: y - labelSize / 2)
        }
        ForEach(items.indices, id: \.self) { index in
          let item = items[index]
          let top = CGFloat((max(item.start, from) - from) / span) * height
          let bottom = CGFloat((min(item.end, to) - from) / span) * height
          let column = width / CGFloat(item.lanes)
          Text(item.title).font(.system(size: labelSize, weight: .medium)).lineLimit(1)
            .foregroundStyle(palette.foreground.swiftUI)
            .padding(.horizontal, 3)
            .frame(width: column - 2, height: max(bottom - top, labelSize + 2), alignment: .topLeading)
            .background(inkOf(item.ink).opacity(WidgetSoft.fillAlpha), in: RoundedRectangle(cornerRadius: 3, style: .continuous))
            .offset(x: gutter + column * CGFloat(item.lane), y: top)
        }
        if let now, now >= from, now <= to {
          let y = CGFloat((now - from) / span) * height
          Path { path in
            path.move(to: CGPoint(x: gutter, y: y))
            path.addLine(to: CGPoint(x: proxy.size.width, y: y))
          }
          .stroke(PaletteRole.danger.color(in: palette).swiftUI, lineWidth: 1)
        }
      }
    }
    .frame(maxWidth: .infinity, minHeight: 40, maxHeight: .infinity)
  }
}
