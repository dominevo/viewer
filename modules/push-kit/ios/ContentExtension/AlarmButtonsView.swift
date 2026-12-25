import SwiftUI

#if canImport(PushKitCore)
  import PushKitCore
#endif
#if canImport(UIKit)
  import UIKit
#endif
#if canImport(WidgetViews)
  // The render harness compiles this file as its own module; the extension compiles it next to `WidgetViews`.
  @testable import WidgetViews
#endif

// The alarm's buttons inside the expanded notification (planning#1550), under what the alarm lists: full-width rows, then one
// tile per mode, side by side. The mode the alarm is in, or Disarm on a disarmed alarm, is drawn there and cannot be pressed.
// The tapped one shows its outcome in place. What each button is, where it
// stands and every word are `AlarmButtons` and `AlarmText` (Core); this file only paints them.

@available(iOS 16.0, *)
struct AlarmButtonsView: View {
  let buttons: AlarmButtons
  var languages: [String] = Locale.preferredLanguages
  var onTap: (String) -> Void = { _ in }

  @Environment(\.colorScheme) private var colorScheme
  @Environment(\.dynamicTypeSize) private var typeSize

  static let gap: CGFloat = 8
  static let rowPadding: CGFloat = 14

  private var palette: Palette { (colorScheme == .light ? PaletteScheme.light : PaletteScheme.dark).palette }

  /// Points that follow the user's text size, by the table and up to the step of the answer block.
  private func pt(_ base: CGFloat) -> CGFloat {
    base * CGFloat(NotificationContentFitter.factor(min(typeSize, AskBlockView.largestTypeSize)))
  }

  private func font(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font { .system(size: pt(size), weight: weight) }

  private var corner: RoundedRectangle {
    RoundedRectangle(cornerRadius: NotificationContentView.cardCorner, style: .continuous)
  }

  var body: some View {
    VStack(alignment: .leading, spacing: Self.gap) {
      ForEach(buttons.rows, id: \.identifier) { row($0) }
      if !buttons.tiles.isEmpty { modes }
      if buttons.current == .disarmed { currentRow(.disarmed) }
      if buttons.movedToMenu {
        Text(AlarmText.movedToMenu(preferredLanguages: languages)).font(font(13)).foregroundStyle(palette.warningFill.swiftUI)
          .fixedSize(horizontal: false, vertical: true)
      }
    }
    .padding(.horizontal, CGFloat(PanelMargins.side))
    .padding(.top, CGFloat(PanelMargins.top))
    .padding(.bottom, CGFloat(PanelMargins.belowLastRow))
    .frame(maxWidth: .infinity, alignment: .topLeading)
    .fixedSize(horizontal: false, vertical: true)
  }

  // MARK: the modes

  private var heading: String {
    if case .mode? = buttons.current { return AlarmText.changeMode(preferredLanguages: languages) }
    return AlarmText.arm(preferredLanguages: languages)
  }

  @ViewBuilder private var modes: some View {
    Text(heading).font(font(13)).foregroundStyle(palette.foregroundMuted.swiftUI)
      .accessibilityAddTraits(.isHeader)
    HStack(alignment: .top, spacing: Self.gap) {
      ForEach(buttons.tiles) { tile in
        switch tile {
        case .button(let record): self.tile(record)
        case .current(let mode): currentTile(.mode(mode))
        }
      }
    }
    .fixedSize(horizontal: false, vertical: true)
    if let told = buttons.tappedArm, let status = status(of: told) {
      Text(status).font(font(13)).foregroundStyle(statusInk(buttons.phase(of: told.identifier)))
        .multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity)
        // Said as the button's own value.
        .accessibilityHidden(true)
    }
  }

  private func tile(_ record: ButtonRecord) -> some View {
    let look = self.look(of: record)
    return pressable(record, look: look) {
      tileFace(look, title: AlarmText.label(of: record, preferredLanguages: languages).title)
    }
  }

  private var namesCurrentMode: Bool {
    if case .mode = buttons.current { return true }
    return false
  }

  private func tileFace(_ look: Look, title: String, detail: String? = nil) -> some View {
    VStack(spacing: 6) {
      glyph(look, side: 22)
      VStack(spacing: 1) {
        Text(title).font(font(14, .semibold)).foregroundStyle(look.ink).lineLimit(2)
        // Beside a current tile every tile keeps that second line, so icons and names stay level.
        if let detail { Text(detail).font(font(12)).foregroundStyle(look.ink).lineLimit(1) }
        else if namesCurrentMode { Text(verbatim: " ").font(font(12)).lineLimit(1) }
      }
      .multilineTextAlignment(.center)
      .minimumScaleFactor(0.6)
    }
    .padding(.horizontal, 6)
    .padding(.vertical, 10)
    .frame(maxWidth: .infinity, minHeight: pt(68), maxHeight: .infinity)
  }

  // MARK: the rows

  private func row(_ record: ButtonRecord) -> some View {
    let look = self.look(of: record)
    let label = AlarmText.label(of: record, preferredLanguages: languages)
    let status = self.status(of: record)
    return pressable(record, look: look) {
      rowFace(
        look, title: label.title, detail: status ?? label.detail,
        detailInk: status == nil ? palette.foregroundMuted.swiftUI : statusInk(buttons.phase(of: record.identifier)))
    }
  }

  private func rowFace(_ look: Look, title: String, detail: String?, detailInk: Color) -> some View {
    HStack(spacing: 12) {
      glyph(look, side: 18)
      VStack(alignment: .leading, spacing: 1) {
        Text(title).font(font(16, .semibold)).foregroundStyle(look.ink)
        if let detail { Text(detail).font(font(13)).foregroundStyle(detailInk) }
      }
      .multilineTextAlignment(.leading)
      .fixedSize(horizontal: false, vertical: true)
      .frame(maxWidth: .infinity, alignment: .leading)
    }
    .padding(.horizontal, Self.rowPadding)
    .padding(.vertical, 6)
    // Two lines fit it, so a status under a one-line button does not move what is below.
    .frame(maxWidth: .infinity, minHeight: pt(52), alignment: .leading)
  }

  // MARK: where the alarm stands

  private func currentTile(_ current: AlarmButtons.Current) -> some View {
    let label = AlarmText.label(of: current, outdated: buttons.isCurrentOutdated, preferredLanguages: languages)
    return standing(label) { tileFace(currentLook(current), title: label.title, detail: label.detail) }
  }

  private func currentRow(_ current: AlarmButtons.Current) -> some View {
    let label = AlarmText.label(of: current, outdated: buttons.isCurrentOutdated, preferredLanguages: languages)
    return standing(label) {
      rowFace(currentLook(current), title: label.title, detail: label.detail, detailInk: palette.foregroundMuted.swiftUI)
    }
  }

  private func currentLook(_ current: AlarmButtons.Current) -> Look {
    let ink = palette.foregroundMuted.swiftUI
    return Look(fill: .clear, ink: ink, glyphInk: ink, symbol: AlarmText.symbol(of: current), outlined: false)
  }

  /// An outline without a fill, so it does not read as one of the buttons beside it. It is no button at all: nothing to press.
  private func standing(_ label: AlarmText.Label, @ViewBuilder face: () -> some View) -> some View {
    face()
      .overlay(corner.strokeBorder(palette.border.swiftUI, lineWidth: 1))
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(label.title)
      .accessibilityValue(label.detail ?? "")
      .accessibilityAddTraits(buttons.isCurrentOutdated ? [] : .isSelected)
  }

  // MARK: shared

  private struct Look {
    let fill: Color
    let ink: Color
    let glyphInk: Color
    let symbol: String
    let outlined: Bool
  }

  private func look(of record: ButtonRecord) -> Look {
    let raised = palette.surfaceHover
    let destructive = record.action.destructive
    let ownFill = destructive ? palette.danger.mixed(over: palette.surface, amount: colorScheme == .light ? 0.12 : 0.18) : raised
    let ownInk = (destructive ? palette.dangerFill : palette.foreground).swiftUI
    func own(_ symbol: String, _ glyph: Color? = nil) -> Look {
      Look(fill: ownFill.swiftUI, ink: ownInk, glyphInk: glyph ?? ownInk, symbol: symbol, outlined: false)
    }
    // Said why, and not offered again (`AlarmButtons`): the reason stays readable, the button does not look pressable.
    func over(_ symbol: String, _ glyph: Color) -> Look {
      guard !buttons.isPressable(record.identifier) else { return own(symbol, glyph) }
      return Look(
        fill: raised.swiftUI.opacity(0.45), ink: palette.foregroundMuted.swiftUI, glyphInk: glyph, symbol: symbol, outlined: false)
    }
    func chosen(_ symbol: String) -> Look {
      // The accent does not read as small text on the light surface.
      Look(
        fill: raised.swiftUI, ink: (colorScheme == .light ? palette.foreground : palette.primary).swiftUI,
        glyphInk: palette.primary.swiftUI, symbol: symbol, outlined: true)
    }
    switch buttons.phase(of: record.identifier) {
    case .idle: return own(AlarmText.symbol(of: record))
    case .sending: return chosen("ellipsis")
    case .sent: return chosen("checkmark")
    case .unanswered: return over("questionmark.circle", palette.warningFill.swiftUI)
    case .failed: return over("exclamationmark.triangle", palette.dangerFill.swiftUI)
    }
  }

  private func statusInk(_ phase: AlarmButtons.Phase) -> Color {
    switch phase {
    case .idle, .sending, .sent: return palette.foregroundMuted.swiftUI
    case .unanswered: return palette.warningFill.swiftUI
    case .failed: return palette.dangerFill.swiftUI
    }
  }

  private func status(of record: ButtonRecord) -> String? {
    AlarmText.status(of: record, phase: buttons.phase(of: record.identifier), preferredLanguages: languages)
  }

  private func glyph(_ look: Look, side: CGFloat) -> some View {
    Image(systemName: look.symbol).font(font(side)).foregroundStyle(look.glyphInk).frame(width: pt(side + 6), height: pt(side + 4))
  }

  private func pressable(_ record: ButtonRecord, look: Look, @ViewBuilder label: () -> some View) -> some View {
    let words = AlarmText.label(of: record, preferredLanguages: languages)
    return Button {
      onTap(record.identifier)
    } label: {
      label()
        .background(look.fill)
        .clipShape(corner)
        .overlay(corner.strokeBorder(palette.primary.swiftUI, lineWidth: look.outlined ? 1 : 0))
        .contentShape(corner)
    }
    .buttonStyle(AlarmPressStyle())
    .opacity(buttons.isDimmed(record.identifier) ? 0.45 : 1)
    .disabled(!buttons.isPressable(record.identifier))
    .accessibilityElement(children: .ignore)
    // The hub's whole title ("Arm away") where the tile shows one word; a named device is said with its name.
    .accessibilityLabel(words.detail.map { "\(words.title), \($0)" } ?? record.action.title ?? words.title)
    .accessibilityValue(status(of: record) ?? "")
    .accessibilityAddTraits(.isButton)
  }
}

/// The press feedback of the notification's cells; no dimming of its own when disabled, the view decides that.
private struct AlarmPressStyle: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View { configuration.label.opacity(configuration.isPressed ? 0.6 : 1) }
}

#if canImport(UIKit)
  /// The UIKit side: a transparent hosting controller that takes each new state and answers its height for a width.
  @available(iOS 16.0, *)
  @MainActor
  final class AlarmButtonsHost: UIHostingController<AlarmButtonsView> {
    init(buttons: AlarmButtons, onTap: @escaping (String) -> Void) {
      super.init(rootView: AlarmButtonsView(buttons: buttons, onTap: onTap))
      view.backgroundColor = .clear
      sizingOptions = []
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("not used") }

    func show(_ buttons: AlarmButtons) { rootView = AlarmButtonsView(buttons: buttons, onTap: rootView.onTap) }

    func height(for width: CGFloat) -> CGFloat {
      guard width > 0 else { return 0 }
      return ceil(sizeThatFits(in: CGSize(width: width, height: .greatestFiniteMagnitude)).height)
    }
  }
#endif
