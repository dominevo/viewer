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

// The answer block of an expanded notification (planning#1504): one question at a time, the choice marked the moment it
// is tapped, the way on, and the end with what was asked. Everything read on screen is the hub's text; this file composes
// no sentence. The only words of its own are the ones VoiceOver speaks for a mark, which has no text on screen.

/// What VoiceOver says for a mark. Resolved by the host from the native string table, so the view holds no language.
struct AskWords: Equatable {
  let right: String
  let wrong: String
  let rightAnswer: String
  let chosen: String

  static func native(preferredLanguages: [String] = Locale.preferredLanguages) -> AskWords {
    func word(_ key: String) -> String { NativeText.text(key, [:], preferredLanguages: preferredLanguages) }
    return AskWords(right: word("ask.right"), wrong: word("ask.wrong"), rightAnswer: word("ask.rightAnswer"), chosen: word("ask.chosen"))
  }

  func word(for mark: AskState.Mark) -> String {
    switch mark {
    case .right: return right
    case .wrong: return wrong
    case .answer: return rightAnswer
    case .plain: return chosen
    case .idle, .dimmed: return ""
    }
  }
}

@available(iOS 16.0, *)
struct AskBlockView: View {
  var state: AskState
  let words: AskWords
  /// The block is the lower half of the header's card (planning#1818): no card of its own, a line where the two meet.
  var joined = false
  /// The block's state is still being read: its card is there, holding the place, and nothing on it is drawn or tapped.
  var concealed = false
  var onChoose: (String) -> Void = { _ in }
  var onAdvance: () -> Void = {}
  var onOpen: () -> Void = {}

  @Environment(\.colorScheme) private var colorScheme
  @Environment(\.dynamicTypeSize) private var typeSize
  @Environment(\.displayScale) private var displayScale

  /// The largest text step the block follows: past it a choice no longer fits its row next to the others.
  static let largestTypeSize = DynamicTypeSize.accessibility2
  static let rowCorner: CGFloat = 10
  static let padding: CGFloat = 14
  static let gap: CGFloat = 8

  private var palette: Palette { (colorScheme == .light ? PaletteScheme.light : PaletteScheme.dark).palette }

  /// Points that follow the user's text size, by the table the content area uses (bounded).
  private func pt(_ base: CGFloat) -> CGFloat {
    base * CGFloat(NotificationContentFitter.factor(min(typeSize, Self.largestTypeSize)))
  }

  private func font(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font { .system(size: pt(size), weight: weight) }

  var body: some View {
    Group {
      switch state.phase {
      case .step(let step): card { stepBody(step).opacity(concealed ? 0 : 1) }
      case .end(let end): endBody(end).opacity(concealed ? 0 : 1)
      }
    }
    .allowsHitTesting(!concealed)
    .accessibilityHidden(concealed)
    .frame(maxWidth: .infinity, alignment: .topLeading)
    .fixedSize(horizontal: false, vertical: true)
  }

  /// The card of the content area: the same raised surface step and corner. Joined to the header it is the lower half of
  /// ONE card: the header draws the upper corners over the same surface, the line between them is inset like the text.
  private func card(@ViewBuilder _ content: () -> some View) -> some View {
    let corner = NotificationContentView.cardCorner
    return VStack(spacing: 0) {
      if joined {
        // The line of the content area's own divider: the neutral fill, one device pixel.
        Rectangle().fill(palette.neutralFill.swiftUI).frame(height: 1 / max(displayScale, 1)).padding(.horizontal, Self.padding)
          .accessibilityHidden(true)
      }
      content().padding(Self.padding)
    }
    .frame(maxWidth: .infinity, alignment: .topLeading)
    .background(palette.surfaceHover.swiftUI)
    .clipShape(
      UnevenRoundedRectangle(
        topLeadingRadius: joined ? 0 : corner, bottomLeadingRadius: corner, bottomTrailingRadius: corner,
        topTrailingRadius: joined ? 0 : corner, style: .continuous))
  }

  // MARK: a step

  private func stepBody(_ step: AskState.Step) -> some View {
    VStack(alignment: .leading, spacing: Self.gap) {
      VStack(alignment: .leading, spacing: 2) {
        HStack(alignment: .firstTextBaseline, spacing: Self.gap) {
          Text(step.prompt).font(font(14)).foregroundStyle(palette.foregroundMuted.swiftUI)
            .frame(maxWidth: .infinity, alignment: .leading)
          if let progress = step.progress {
            Text(progress).font(font(14)).foregroundStyle(palette.foregroundMuted.swiftUI).lineLimit(1)
          }
        }
        Text(step.subject).font(font(26, .bold)).foregroundStyle(palette.foreground.swiftUI)
          .fixedSize(horizontal: false, vertical: true)
          .accessibilityAddTraits(.isHeader)
      }
      .padding(.bottom, 4)
      ForEach(step.choices) { choice in choiceRow(choice, answered: step.isAnswered) }
      // Only once the step is answered: an unanswered question ends under its last choice, with no empty band
      // (planning#1818). The card grows once, with the answer; the host follows its height.
      if step.isAnswered { footer(step) }
    }
  }

  private func choiceRow(_ choice: AskState.Choice, answered: Bool) -> some View {
    let look = self.look(of: choice.mark)
    return Button {
      onChoose(choice.id)
    } label: {
      HStack(spacing: Self.gap) {
        Text(choice.text).font(font(16, .semibold)).foregroundStyle(look.ink)
          .multilineTextAlignment(.leading)
          .fixedSize(horizontal: false, vertical: true)
          .frame(maxWidth: .infinity, alignment: .leading)
        // The glyph's place is held from the start: marking an answer moves nothing.
        CatalogIconView(key: look.glyph ?? "check", side: pt(18)).foregroundStyle(look.ink).opacity(look.glyph == nil ? 0 : 1)
      }
      .padding(.horizontal, Self.padding)
      .padding(.vertical, 6)
      .frame(maxWidth: .infinity, minHeight: pt(44), alignment: .leading)
      .background(look.fill)
      .clipShape(RoundedRectangle(cornerRadius: Self.rowCorner, style: .continuous))
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    // Not `disabled`: that would wash out the mark. An answered step just takes no more taps.
    .allowsHitTesting(!answered)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(choice.text)
    .accessibilityValue(words.word(for: choice.mark))
    .accessibilityAddTraits(choice.mark == .right || choice.mark == .wrong || choice.mark == .plain ? [.isButton, .isSelected] : .isButton)
  }

  private struct Look {
    let fill: Color
    let ink: Color
    let glyph: String?
  }

  private func look(of mark: AskState.Mark) -> Look {
    let well = palette.surface
    func tinted(_ tone: PaletteColor) -> Color { tone.mixed(over: well, amount: colorScheme == .light ? 0.16 : 0.28).swiftUI }
    switch mark {
    case .idle: return Look(fill: well.swiftUI, ink: palette.foreground.swiftUI, glyph: nil)
    case .dimmed: return Look(fill: well.swiftUI, ink: palette.foregroundSubtle.swiftUI, glyph: nil)
    case .right: return Look(fill: tinted(palette.success), ink: palette.successFill.swiftUI, glyph: "check")
    case .wrong: return Look(fill: tinted(palette.danger), ink: palette.dangerFill.swiftUI, glyph: "x")
    case .answer: return Look(fill: well.swiftUI, ink: palette.successFill.swiftUI, glyph: "check")
    case .plain: return Look(fill: tinted(palette.primary), ink: palette.foreground.swiftUI, glyph: nil)
    }
  }

  /// The reveal and the way on, laid out with the answer.
  private func footer(_ step: AskState.Step) -> some View {
    HStack(alignment: .center, spacing: Self.gap) {
      Text(step.reveal ?? "").font(font(15)).foregroundStyle(palette.foreground.swiftUI)
        .multilineTextAlignment(.leading)
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityHidden(step.reveal == nil)
      Button(action: onAdvance) {
        Text(step.advanceLabel).font(font(15, .bold)).foregroundStyle(palette.primaryOn.swiftUI).lineLimit(1)
          .padding(.horizontal, 16)
          .frame(minHeight: pt(38))
          .background(palette.primaryFill.swiftUI)
          .clipShape(RoundedRectangle(cornerRadius: Self.rowCorner, style: .continuous))
      }
      .buttonStyle(.plain)
    }
    .padding(.top, 4)
  }

  // MARK: the end

  private func endBody(_ end: AskState.End) -> some View {
    VStack(spacing: Self.gap) {
      card {
        VStack(alignment: .leading, spacing: 0) {
          Text(end.title).font(font(20, .bold)).foregroundStyle(palette.foreground.swiftUI)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.bottom, 6)
            .accessibilityAddTraits(.isHeader)
          ForEach(Array(end.rows.enumerated()), id: \.element.id) { index, row in
            if index > 0 { Rectangle().fill(palette.neutralFill.swiftUI).frame(height: 1) }
            endRow(row)
          }
          if let open = end.openLabel, joined { openButton(open, fill: palette.surface, corner: Self.rowCorner).padding(.top, Self.gap) }
        }
      }
      if let open = end.openLabel, !joined { openButton(open, fill: palette.surfaceHover, corner: NotificationContentView.cardCorner) }
    }
  }

  /// The way into the app after the last step. On the header's card it is a row of that card, like a choice; on its own
  /// it is a card under the result.
  private func openButton(_ label: String, fill: PaletteColor, corner: CGFloat) -> some View {
    Button(action: onOpen) {
      Text(label).font(font(16, .bold)).foregroundStyle(palette.foreground.swiftUI)
        .multilineTextAlignment(.center)
        .padding(.horizontal, Self.padding)
        .frame(maxWidth: .infinity, minHeight: pt(44))
        .background(fill.swiftUI)
        .clipShape(RoundedRectangle(cornerRadius: corner, style: .continuous))
        .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
  }

  private func endRow(_ row: AskState.Row) -> some View {
    let look = self.look(of: row.mark)
    return HStack(alignment: .center, spacing: 10) {
      if let glyph = look.glyph { CatalogIconView(key: glyph, side: pt(16)).foregroundStyle(look.ink) }
      Text(row.subject).font(font(16)).foregroundStyle(palette.foreground.swiftUI)
        .multilineTextAlignment(.leading)
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
      Text(row.answer).font(font(15)).foregroundStyle(palette.foregroundMuted.swiftUI)
        .multilineTextAlignment(.trailing)
        .fixedSize(horizontal: false, vertical: true)
    }
    .padding(.vertical, 6)
    .frame(minHeight: pt(38))
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("\(row.subject), \(row.answer)")
    .accessibilityValue(words.word(for: row.mark))
  }
}

#if canImport(UIKit)
  /// The UIKit side of the block: a transparent hosting controller that takes each new state and answers its height for a
  /// width. The view controller reserves that height; the system sizes the extension, this controller never does.
  @available(iOS 16.0, *)
  @MainActor
  final class AskBlockHost: UIHostingController<AskBlockView> {
    init(state: AskState, words: AskWords, onChoose: @escaping (String) -> Void, onAdvance: @escaping () -> Void, onOpen: @escaping () -> Void) {
      super.init(rootView: AskBlockView(state: state, words: words, onChoose: onChoose, onAdvance: onAdvance, onOpen: onOpen))
      view.backgroundColor = .clear
      sizingOptions = []
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("not used") }

    func show(_ state: AskState) {
      guard state != rootView.state else { return }
      redraw { $0.state = state }
    }

    /// The block shares the header's card, or stands on its own: its height changes with it.
    func join(_ joined: Bool) {
      guard joined != rootView.joined else { return }
      redraw { $0.joined = joined }
    }

    /// The place is held and nothing is drawn on it yet.
    func conceal(_ concealed: Bool) {
      guard concealed != rootView.concealed else { return }
      redraw { $0.concealed = concealed }
    }

    private func redraw(_ change: (inout AskBlockView) -> Void) {
      var next = rootView
      change(&next)
      rootView = next
    }

    func height(for width: CGFloat) -> CGFloat {
      guard width > 0 else { return 0 }
      return ceil(sizeThatFits(in: CGSize(width: width, height: .greatestFiniteMagnitude)).height)
    }
  }
#endif
