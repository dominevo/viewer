import SwiftUI
import WidgetKit

#if canImport(PushKitCore)
  import PushKitCore
#endif

// The system widgets (planning#1667): a resolved `SystemFace` painted, on the phone's Home and Lock Screen and on the watch.
// Every row gets the same share of the height; the text shrinks with it, so seven rows fit the smallest phone.

/// The inks of a system widget: the palette in full colour, one hue told apart by opacity where the system paints it.
struct SystemPaint {
  let palette: Palette
  let oneHue: Bool

  func color(_ ink: DrawInk) -> Color {
    if oneHue { return .white.opacity(ink.level) }
    switch ink {
    case .role(let role): return role.color(in: palette).swiftUI
    case .muted: return palette.foregroundMuted.swiftUI
    case .subtle: return palette.foregroundSubtle.swiftUI
    default: return palette.foreground.swiftUI
    }
  }

  var rule: Color { oneHue ? .white.opacity(DrawInk.trackLevel) : palette.border.swiftUI }
  var pill: Color { oneHue ? .white.opacity(DrawInk.neutralFill.level) : (palette == .light ? palette.border : palette.neutralFill).swiftUI }
}

@available(iOS 16.0, *)
struct SystemWidgetView: View {
  let face: SystemFace
  let size: WidgetSizeClass
  /// What the arrow does: the widget wraps it in its App Intent. A host with none draws no button.
  var turnPage: (AnyView) -> AnyView = { $0 }
  /// The URL a row opens, on the sizes that can have links of their own.
  var destination: (SystemLink) -> URL? = { _ in nil }
  @Environment(\.colorScheme) private var colorScheme
  @Environment(\.widgetRenderingMode) private var renderingMode

  private var paint: SystemPaint {
    SystemPaint(palette: (colorScheme == .light ? PaletteScheme.light : PaletteScheme.dark).palette, oneHue: renderingMode != .fullColor)
  }

  private var isLarge: Bool { size == .large || size == .l }
  private var isSmall: Bool { size == .small || size == .s }

  var body: some View {
    switch face.body {
    case .circle(let icon, let value): SystemCircleView(face: face, icon: icon, value: value, paint: paint)
    case .rectangle(let title, let lines): SystemRectangleView(icon: face.header.icon, title: title, lines: lines, paint: paint)
    case .inline(let text): SystemInlineView(icon: face.header.icon, text: text)
    default: card
    }
  }

  private var card: some View {
    VStack(alignment: .leading, spacing: 0) {
      SystemHeaderView(header: face.header, paint: paint).padding(.bottom, isLarge ? 6 : 4)
      content.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      foot
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }

  @ViewBuilder private var content: some View {
    switch face.body {
    case .sentence(let text, let ink):
      Text(text).font(.system(size: 13, weight: .medium)).foregroundStyle(paint.color(ink)).minimumScaleFactor(0.7)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    case .lines(let list): rows(list)
    case .sections(let sections): SystemSectionsView(sections: sections, paint: paint, destination: destination)
    case .tiles(let tiles, let columns, let labels): SystemTilesView(tiles: tiles, columns: columns, labels: labels, paint: paint)
    case .details(let tiles): SystemDetailsView(tiles: tiles, paint: paint)
    case .figure(let figure): SystemFigureView(figure: figure, paint: paint)
    case .nodes(let nodes, let plan, let facts):
      VStack(spacing: 0) {
        SystemNodesView(nodes: nodes, plan: plan, paint: paint)
        if !facts.isEmpty { SystemFactsView(facts: facts, paint: paint) }
      }
    case .cameras(let list, _, let storages):
      VStack(spacing: 0) {
        rows(list)
        if !storages.isEmpty { SystemStoragesView(storages: storages, paint: paint) }
      }
    case .circle, .rectangle, .inline: EmptyView()
    }
  }

  private func rows(_ list: SystemLines) -> some View {
    SystemRowsView(lines: list.lines, plan: list.plan, points: isLarge && list.plan.roomy ? 14 : 12, paint: paint, destination: destination)
  }

  // MARK: The foot

  @ViewBuilder private var foot: some View {
    if case .cameras(_, let bar?, _) = face.body {
      HStack(spacing: 10) {
        SystemBarView(bar: bar, paint: paint)
        if let note = face.footer?.note { small(note).fixedSize() }
      }
      .padding(.top, 6)
    } else if let footer = face.footer {
      if isSmall, let pages = footer.pages, let note = footer.note {
        // Too narrow for both on one line, and neither may be left out.
        VStack(alignment: .leading, spacing: 2) {
          small(note)
          HStack { Spacer(minLength: 0); arrow(pages) }
        }
        .padding(.top, 2)
      } else {
        HStack(spacing: 8) {
          if let note = footer.note { small(note) }
          Spacer(minLength: 0)
          if let pages = footer.pages { arrow(pages) }
        }
        .padding(.top, 4)
      }
    }
  }

  private func small(_ text: String) -> some View {
    Text(text).font(.system(size: 11).monospacedDigit()).foregroundStyle(paint.color(.muted)).lineLimit(1).minimumScaleFactor(0.7)
  }

  /// The label belongs to the button: the two together are wide enough for a finger.
  private func arrow(_ pages: SystemPages) -> some View {
    turnPage(
      AnyView(
        HStack(spacing: 8) {
          Text(pages.label).font(.system(size: 11).monospacedDigit()).foregroundStyle(paint.color(.muted))
          CatalogIconView(key: "chevron-right", side: 12).foregroundStyle(paint.color(.foreground))
            .frame(width: isSmall ? 40 : 50, height: isSmall ? 20 : 24)
            .background(paint.pill, in: Capsule())
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(pages.spoken)
        .accessibilityValue(pages.label))
    )
    .fixedSize()
  }
}

// MARK: Header

@available(iOS 16.0, *)
struct SystemHeaderView: View {
  let header: SystemHeader
  let paint: SystemPaint

  var body: some View {
    HStack(spacing: 6) {
      CatalogIconView(key: header.icon, side: 16).foregroundStyle(paint.color(header.ink)).accessibilityHidden(true)
      Text(header.title).font(.system(size: 13, weight: .semibold)).foregroundStyle(paint.color(.foreground)).lineLimit(1).minimumScaleFactor(0.8)
        .layoutPriority(1)
      Spacer(minLength: 4)
      if let note = header.note {
        Text(note).font(.system(size: 11).monospacedDigit()).foregroundStyle(paint.color(.muted)).lineLimit(1).minimumScaleFactor(0.7)
      }
      if let total = header.total {
        Text(total.text).font(.system(size: 17, weight: .bold).monospacedDigit()).foregroundStyle(paint.color(total.ink)).lineLimit(1).fixedSize()
      }
    }
    .frame(height: 20)
    .accessibilityElement(children: .combine)
  }
}

// MARK: Rows

@available(iOS 16.0, *)
struct SystemRowsView: View {
  let lines: [SystemLine]
  let plan: SystemPlan
  let points: CGFloat
  let paint: SystemPaint
  let destination: (SystemLink) -> URL?

  var body: some View {
    GeometryReader { room in
      let height = room.size.height / CGFloat(max(plan.slots, 1))
      SystemColumnsView(lines: lines, columns: plan.columns, height: height, points: points, beside: plan.beside, paint: paint, destination: destination)
    }
  }
}

/// The rows of a page across its columns, read left to right.
@available(iOS 16.0, *)
struct SystemColumnsView: View {
  let lines: [SystemLine]
  let columns: Int
  let height: CGFloat
  let points: CGFloat
  var beside = false
  let paint: SystemPaint
  let destination: (SystemLink) -> URL?

  var body: some View {
    HStack(alignment: .top, spacing: 20) {
      ForEach(0..<max(columns, 1), id: \.self) { column in
        VStack(spacing: 0) {
          ForEach(Array(lines.enumerated()).filter { $0.offset % max(columns, 1) == column }, id: \.offset) { _, line in
            row(line).frame(height: height)
          }
        }
        .frame(maxWidth: .infinity, alignment: .top)
      }
    }
  }

  @ViewBuilder private func row(_ line: SystemLine) -> some View {
    let view = SystemRowView(line: line, points: min(points, height / 1.22), beside: beside, paint: paint)
    if let url = line.link.flatMap(destination) { Link(destination: url) { view } } else { view }
  }
}

@available(iOS 16.0, *)
struct SystemRowView: View {
  let line: SystemLine
  let points: CGFloat
  let beside: Bool
  let paint: SystemPaint

  var body: some View {
    HStack(spacing: 6) {
      if let dot = line.dot { Circle().fill(paint.color(dot)).frame(width: 7, height: 7).padding(.trailing, 2) }
      Text(line.name).font(.system(size: points, weight: .medium)).foregroundStyle(paint.color(.foreground)).lineLimit(1).layoutPriority(1)
      if let note = line.note {
        Text(note).font(.system(size: points - 1)).foregroundStyle(paint.color(.muted)).lineLimit(1)
      }
      if beside { value }
      Spacer(minLength: 0)
      if !beside { value }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .contentShape(Rectangle())
    .accessibilityElement(children: .combine)
  }

  private var value: some View {
    Text(line.value.text).font(.system(size: points - 0.5, weight: .semibold).monospacedDigit()).foregroundStyle(paint.color(line.value.ink))
      .lineLimit(1).fixedSize().layoutPriority(2)
  }
}

// MARK: Everything together

@available(iOS 16.0, *)
struct SystemSectionsView: View {
  let sections: [SystemSection]
  let paint: SystemPaint
  let destination: (SystemLink) -> URL?
  /// The rule, the title and the gap under it.
  private static let title: CGFloat = 32

  var body: some View {
    GeometryReader { room in
      let lines = sections.map { ($0.lines.count + 1) / 2 }
      let free = room.size.height - Self.title * CGFloat(sections.count)
      let height = min(20, free / CGFloat(max(lines.reduce(0, +), 1)))
      let spare = max(0, free - height * CGFloat(lines.reduce(0, +))) / CGFloat(max(sections.count, 1))
      VStack(alignment: .leading, spacing: 0) {
        ForEach(Array(sections.enumerated()), id: \.offset) { index, section in
          VStack(alignment: .leading, spacing: 0) {
            Rectangle().fill(paint.rule).frame(height: 1)
            SystemHeaderView(header: section.header, paint: paint).padding(.top, 7).padding(.bottom, 4)
            SystemColumnsView(lines: section.lines, columns: 2, height: height, points: 12, paint: paint, destination: destination)
          }
          .frame(height: Self.title + height * CGFloat(lines[index]) + spare, alignment: .top)
        }
      }
    }
  }
}

// MARK: Summary

@available(iOS 16.0, *)
struct SystemTilesView: View {
  let tiles: [SystemTile]
  let columns: Int
  let labels: Bool
  let paint: SystemPaint

  var body: some View {
    VStack(spacing: 0) {
      ForEach(Array(stride(from: 0, to: tiles.count, by: columns)), id: \.self) { start in
        HStack(spacing: 6) {
          ForEach(Array(tiles[start..<min(start + columns, tiles.count)].enumerated()), id: \.offset) { _, tile in
            cell(tile).frame(maxWidth: .infinity, alignment: .leading)
          }
        }
        .frame(maxHeight: .infinity)
      }
    }
  }

  private func cell(_ tile: SystemTile) -> some View {
    HStack(spacing: 8) {
      CatalogIconView(key: tile.icon, side: labels ? 18 : 17).foregroundStyle(paint.color(tile.value.ink))
      VStack(alignment: .leading, spacing: 0) {
        Text(tile.value.text).font(.system(size: 18, weight: .bold).monospacedDigit()).foregroundStyle(paint.color(tile.value.ink))
          .lineLimit(1).minimumScaleFactor(0.7)
        if labels {
          Text(tile.label).font(.system(size: 11)).foregroundStyle(paint.color(.muted)).lineLimit(1).minimumScaleFactor(0.8)
        }
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(tile.label)
    .accessibilityValue(tile.value.text)
  }
}

@available(iOS 16.0, *)
struct SystemDetailsView: View {
  let tiles: [SystemTile]
  let paint: SystemPaint

  var body: some View {
    VStack(spacing: 0) {
      ForEach(Array(tiles.enumerated()), id: \.offset) { _, tile in
        VStack(spacing: 0) {
          Rectangle().fill(paint.rule).frame(height: 1)
          HStack(spacing: 10) {
            CatalogIconView(key: tile.icon, side: 18).foregroundStyle(paint.color(tile.value.ink)).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) {
              Text(tile.label).font(.system(size: 14, weight: .semibold)).foregroundStyle(paint.color(.foreground)).lineLimit(1)
              if !tile.detail.isEmpty {
                Text(tile.detail).font(.system(size: 12)).foregroundStyle(paint.color(.muted)).lineLimit(1)
              }
            }
            Spacer(minLength: 6)
            Text(tile.value.text).font(.system(size: 18, weight: .bold).monospacedDigit()).foregroundStyle(paint.color(tile.value.ink)).fixedSize()
          }
          .frame(maxHeight: .infinity)
          .accessibilityElement(children: .combine)
        }
      }
    }
  }
}

// MARK: Cluster and recordings

@available(iOS 16.0, *)
struct SystemBarView: View {
  let bar: SystemBar
  let paint: SystemPaint
  var height: CGFloat = 6

  var body: some View {
    GeometryReader { room in
      ZStack(alignment: .leading) {
        Capsule().fill(paint.rule)
        if let fraction = bar.fraction, fraction > 0 {
          Capsule().fill(paint.color(bar.ink)).frame(width: max(height, room.size.width * CGFloat(fraction)))
        }
      }
    }
    .frame(height: height)
    .accessibilityHidden(true)
  }
}

@available(iOS 16.0, *)
struct SystemFigureView: View {
  let figure: SystemFigure
  let paint: SystemPaint

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(alignment: .firstTextBaseline, spacing: 0) {
        Text(figure.value.text).font(.system(size: 38, weight: .bold).monospacedDigit()).foregroundStyle(paint.color(figure.value.ink))
        Text(figure.total).font(.system(size: 20, weight: .semibold).monospacedDigit()).foregroundStyle(paint.color(.muted))
      }
      .lineLimit(1).minimumScaleFactor(0.6)
      .accessibilityElement(children: .combine)
      sentence.font(.system(size: 12)).lineLimit(3).minimumScaleFactor(0.8).padding(.top, 2)
      if let bar = figure.bar {
        Spacer(minLength: 4)
        SystemBarView(bar: bar, paint: paint)
      }
    }
  }

  private var sentence: Text {
    let caption = Text(figure.caption).foregroundColor(paint.color(.muted))
    guard !figure.detail.isEmpty else { return caption }
    return figure.detail.enumerated().reduce(caption + Text("\n")) { text, part in
      text + Text(part.offset == 0 ? "" : " ")
        + Text(part.element.text).foregroundColor(paint.color(part.element.ink)).fontWeight(part.element.strong ? .semibold : .regular)
    }
  }
}

@available(iOS 16.0, *)
struct SystemNodesView: View {
  let nodes: [SystemNodeLine]
  let plan: SystemPlan
  let paint: SystemPaint

  var body: some View {
    GeometryReader { room in
      let height = min(38, room.size.height / CGFloat(max(plan.slots, 1)))
      VStack(spacing: 0) {
        ForEach(Array(nodes.enumerated()), id: \.offset) { _, node in row(node, bar: Self.barWidth(room.size.width)).frame(height: height) }
      }
      // A page that is not full starts where a full one does; a short list stands in the middle of a large widget.
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: nodes.count < plan.perPage && plan.slots == plan.perPage ? .top : .center)
    }
  }

  /// The bars give way to the names on a narrow phone: 171 pt is what a row takes without its name and its bars.
  static func barWidth(_ width: CGFloat) -> CGFloat { min(44, max(22, (width - 171 - 84) / 2)) }

  private func row(_ node: SystemNodeLine, bar: CGFloat) -> some View {
    HStack(spacing: 8) {
      Circle().fill(paint.color(node.dot)).frame(width: 7, height: 7)
      Text(node.name).font(.system(size: 13, weight: .medium)).foregroundStyle(paint.color(.foreground)).lineLimit(1).minimumScaleFactor(0.8)
      Spacer(minLength: 4)
      if let down = node.down {
        Text(down.text).font(.system(size: 12, weight: .semibold)).foregroundStyle(paint.color(down.ink)).lineLimit(1).fixedSize()
      }
      ForEach(Array(node.loads.enumerated()), id: \.offset) { _, load in
        HStack(spacing: 6) {
          Text(load.label).font(.system(size: 10.5)).foregroundStyle(paint.color(.muted))
          SystemBarView(bar: load.bar, paint: paint).frame(width: bar)
          Text(load.value).font(.system(size: 11.5).monospacedDigit()).foregroundStyle(paint.color(.muted)).lineLimit(1).minimumScaleFactor(0.8)
            .frame(width: 29, alignment: .trailing)
        }
        .fixedSize()
      }
    }
    .accessibilityElement(children: .combine)
  }
}

@available(iOS 16.0, *)
struct SystemFactsView: View {
  let facts: [SystemFact]
  let paint: SystemPaint

  var body: some View {
    VStack(spacing: 0) {
      Rectangle().fill(paint.rule).frame(height: 1).padding(.bottom, 6)
      ForEach(Array(facts.enumerated()), id: \.offset) { _, fact in SystemFactRow(label: fact.label, value: fact.value, paint: paint).frame(height: 24) }
    }
  }
}

@available(iOS 16.0, *)
struct SystemFactRow: View {
  let label: String
  let value: String
  let paint: SystemPaint

  var body: some View {
    HStack(spacing: 8) {
      Text(label).font(.system(size: 13)).foregroundStyle(paint.color(.muted)).lineLimit(1).minimumScaleFactor(0.8)
      Spacer(minLength: 0)
      Text(value).font(.system(size: 13, weight: .semibold).monospacedDigit()).foregroundStyle(paint.color(.foreground)).lineLimit(1).minimumScaleFactor(0.8)
        .layoutPriority(1)
    }
    .accessibilityElement(children: .combine)
  }
}

/// Every storage under the cameras: one line and one bar each, in two columns once there are more than two.
@available(iOS 16.0, *)
struct SystemStoragesView: View {
  let storages: [SystemStorageLine]
  let paint: SystemPaint

  var body: some View {
    let columns = storages.count > 2 ? 2 : 1
    VStack(spacing: 6) {
      Rectangle().fill(paint.rule).frame(height: 1).padding(.top, 4)
      ForEach(Array(stride(from: 0, to: storages.count, by: columns)), id: \.self) { start in
        HStack(spacing: 20) {
          ForEach(Array(storages[start..<min(start + columns, storages.count)].enumerated()), id: \.offset) { _, storage in
            VStack(spacing: 4) {
              SystemFactRow(label: storage.name, value: storage.value, paint: paint)
              SystemBarView(bar: storage.bar, paint: paint)
            }
          }
          if columns == 2, start + 1 == storages.count { Color.clear.frame(maxWidth: .infinity, maxHeight: 1) }
        }
      }
    }
  }
}

// MARK: Lock Screen and watch

@available(iOS 16.0, *)
struct SystemCircleView: View {
  let face: SystemFace
  let icon: String?
  let value: SystemRun
  let paint: SystemPaint

  var body: some View {
    ZStack {
      AccessoryWidgetBackground()
      VStack(spacing: 1) {
        if let icon {
          CatalogIconView(key: icon, side: 16).foregroundStyle(paint.color(.foreground))
        } else if let time = face.header.note {
          Text(time).font(.system(size: 10).monospacedDigit()).foregroundStyle(paint.color(.muted)).lineLimit(1).minimumScaleFactor(0.6)
        }
        Text(value.text).font(.system(size: 17, weight: .semibold).monospacedDigit()).foregroundStyle(paint.color(value.ink)).lineLimit(1)
          .minimumScaleFactor(0.5).widgetAccentable()
      }
      .padding(6)
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(face.header.title)
    .accessibilityValue(face.spokenValue)
  }
}

@available(iOS 16.0, *)
struct SystemRectangleView: View {
  let icon: String
  let title: SystemRun
  let lines: [String]
  let paint: SystemPaint

  var body: some View {
    VStack(alignment: .leading, spacing: 1) {
      HStack(spacing: 5) {
        CatalogIconView(key: icon, side: 13).accessibilityHidden(true)
        Text(title.text).font(.system(size: 14, weight: .semibold).monospacedDigit()).lineLimit(1).minimumScaleFactor(0.7)
      }
      .foregroundStyle(paint.color(.foreground)).widgetAccentable()
      ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
        Text(line).font(.system(size: 13).monospacedDigit()).foregroundStyle(paint.color(.muted)).lineLimit(1).minimumScaleFactor(0.75)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .accessibilityElement(children: .combine)
  }
}

/// The line over the clock takes a text and one picture: the catalog icon is drawn into one.
@available(iOS 16.0, *)
struct SystemInlineView: View {
  let icon: String
  let text: String

  var body: some View {
    Label {
      Text(text)
    } icon: {
      Image(size: CGSize(width: 16, height: 16)) { context in
        context.stroke(
          CatalogIconShape(key: icon).path(in: CGRect(x: 1, y: 1, width: 14, height: 14)), with: .color(.white),
          style: StrokeStyle(lineWidth: 1.3, lineCap: .round, lineJoin: .round))
      }
      .renderingMode(.template)
    }
  }
}

/// What a system widget's container is filled with; an accessory sits on the system's own.
enum SystemBackdrop {
  @ViewBuilder static func view(scheme: ColorScheme, accessory: Bool) -> some View {
    if accessory { Color.clear } else { (scheme == .light ? PaletteScheme.light : PaletteScheme.dark).palette.background.swiftUI }
  }
}
