import CoreText
import SwiftUI

#if canImport(PushKitCore)
  import PushKitCore
#endif
#if canImport(WatchCore)
  import WatchCore
#endif
#if canImport(WatchKit)
  import WatchKit
#endif

// The notification's buttons on the watch (planning#1635): the rule's actions first, then the mute and the review, two to a row,
// and under a line the smaller ways into the app. The long look and the notification's page draw this one view. Which button
// stands where and what became of a tap are `WatchActionGrid` and `WatchActions`; this file only paints them.

/// The grid and, over it, the confirmation.
struct WatchActionsSection: View {
  @ObservedObject var actions: WatchActions
  /// The review, the device and the notification's page, as far as they can be opened from here.
  let opens: Set<WatchNotificationChoice>
  let onOpen: (WatchNotificationChoice) -> Void

  var body: some View {
    WatchActionsView(
      buttons: actions.buttons, runs: actions.runs, isChoosingMute: actions.isChoosingMute, stoppedByLock: actions.stoppedByLock,
      leftToPhone: actions.leftToPhone, opens: opens, width: Self.width, isPressable: actions.isPressable, onTap: actions.tap,
      onChooseMute: actions.showMuteDurations, onOpen: onOpen
    )
    .sheet(isPresented: Binding(get: { actions.confirming != nil }, set: { if !$0 { actions.cancel() } })) {
      if let button = actions.confirming {
        ScrollView { WatchAlarmConfirmView(record: button, current: nil, onConfirm: actions.confirm, onCancel: actions.cancel) }
      }
    }
  }

  /// The width a row has: the screen without the margins of the long look and of the page.
  private static var width: CGFloat {
    #if os(watchOS)
      WKInterfaceDevice.current().screenBounds.width - 16
    #else
      168
    #endif
  }
}

struct WatchActionsView: View {
  let buttons: [ButtonRecord]
  let runs: WatchNotificationRuns
  var isChoosingMute = false
  var stoppedByLock: String?
  var leftToPhone = 0
  var opens: Set<WatchNotificationChoice> = []
  let width: CGFloat
  let isPressable: (String) -> Bool
  var languages: [String] = Locale.preferredLanguages
  var onTap: (String) -> Void = { _ in }
  var onChooseMute: (Bool) -> Void = { _ in }
  var onOpen: (WatchNotificationChoice) -> Void = { _ in }

  @Environment(\.dynamicTypeSize) private var textSize

  private static let gap: CGFloat = 6
  private static let inset: CGFloat = 6
  private let corner = RoundedRectangle(cornerRadius: 14, style: .continuous)

  /// As the alarm's modes: from here on half the width is too little for a name.
  private var isPaired: Bool { textSize < WatchAlarmView.oneColumnFrom }

  var body: some View {
    let ways = [WatchNotificationChoice.device, .page].filter(opens.contains)
    let sections = [
      WatchActionGrid.actions(buttons),
      WatchActionGrid.second(buttons, choosing: isChoosingMute, review: opens.contains(.review)),
    ].filter { !$0.isEmpty }
    VStack(alignment: .leading, spacing: Self.gap) {
      ForEach(sections.indices, id: \.self) { grid(sections[$0]) }
      if leftToPhone > 0 {
        Text(WatchText.text(.otherActionsOnPhone, preferredLanguages: languages)).font(.caption2).foregroundStyle(WatchPalette.muted)
      }
      if !ways.isEmpty {
        if !sections.isEmpty || leftToPhone > 0 {
          WatchPalette.neutralFill.frame(height: 1).padding(.horizontal, 14).padding(.vertical, 2).accessibilityHidden(true)
        }
        // One word each, in one line that may shrink: they are side by side on the smallest watch too.
        rows(WatchActionGrid.rows(ways, paired: isPaired) { _ in true }) { way, _ in self.way(way) }
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding(.top, 2)
  }

  // MARK: the grid

  @ViewBuilder private func grid(_ items: [WatchActionGrid.Item]) -> some View {
    let accented = WatchActionGrid.accented(buttons)
    let grid = WatchActionGrid.rows(items, paired: isPaired) { fitsHalf(title(of: $0)) }
    ForEach(grid, id: \.first?.id) { row in
      rows([row]) { item, isHalf in cell(item, isHalf: isHalf, accented: item.id == accented) }
      ForEach(row) { notice(of: $0) }
    }
  }

  /// The cells of a row are as wide as each other and as tall as the tallest.
  private func rows<Element, Cell: View>(_ rows: [[Element]], @ViewBuilder cell: @escaping (Element, Bool) -> Cell) -> some View {
    ForEach(rows.indices, id: \.self) { index in
      HStack(spacing: Self.gap) {
        ForEach(rows[index].indices, id: \.self) { cell(rows[index][$0], rows[index].count > 1) }
      }
      .fixedSize(horizontal: false, vertical: true)
    }
  }

  private func fitsHalf(_ title: String) -> Bool {
    WatchActionGrid.fits(title, width: (width - Self.gap) / 2 - 2 * Self.inset, font: Self.font)
  }

  /// The font of a button's name, for measuring it.
  private static var font: CTFont {
    #if os(watchOS)
      let size = UIFont.preferredFont(forTextStyle: .footnote).pointSize
      return UIFont.systemFont(ofSize: size, weight: .semibold) as CTFont
    #else
      let size = NSFont.preferredFont(forTextStyle: .footnote).pointSize
      return NSFont.systemFont(ofSize: size, weight: .semibold) as CTFont
    #endif
  }

  // MARK: a button

  private func title(of item: WatchActionGrid.Item) -> String {
    switch item {
    case .button(let button): return button.action.title ?? ""
    case .mute: return MuteGroup.title(.open, preferredLanguages: languages)
    case .back: return MuteGroup.title(.back, preferredLanguages: languages)
    case .review: return ReviewText.text(.title, preferredLanguages: languages)
    }
  }

  private func glyph(of item: WatchActionGrid.Item) -> String {
    switch item {
    case .button(let button): return WatchNotificationOpen.glyph(of: button.action)
    case .mute: return WatchNotificationOpen.actionGlyph(for: .snooze)
    case .back: return "chevron-up"
    case .review: return "scan-search"
    }
  }

  private func phase(of item: WatchActionGrid.Item) -> WatchNotificationRuns.Phase {
    switch item {
    case .button(let button): return runs.phase(of: button.identifier)
    case .mute: return runs.mutePhase(of: buttons)
    case .back, .review: return .idle
    }
  }

  private func press(_ item: WatchActionGrid.Item) {
    switch item {
    case .button(let button): onTap(button.identifier)
    case .mute: onChooseMute(true)
    case .back: onChooseMute(false)
    case .review: onOpen(.review)
    }
  }

  private struct Look {
    var fill = AlarmInk.fill
    var ink = WatchPalette.foreground
    var glyph: String
    var glyphInk: Color?
  }

  private func look(of item: WatchActionGrid.Item, accented: Bool) -> Look {
    var look = Look(glyph: glyph(of: item))
    if case .button(let button) = item, button.action.destructive {
      (look.fill, look.ink) = (AlarmInk.destructiveFill, AlarmInk.destructive)
    } else if accented {
      (look.fill, look.ink) = (WatchPalette.primaryFill, WatchPalette.primaryOn)
    }
    let phase = phase(of: item)
    switch phase {
    case .idle: return look
    case .sending: return Look(glyph: "ellipsis")
    case .sent: return Look(ink: WatchPalette.success, glyph: "check")
    // On the accent the sign keeps the ink of the name.
    case .unanswered: (look.glyph, look.glyphInk) = ("circle-question-mark", accented ? nil : WatchPalette.warning)
    case .failed:
      (look.glyph, look.glyphInk) = ("triangle-alert", accented ? nil : WatchPalette.danger)
      // The hub answered: it is not offered again and does not look it.
      if case .button(let button) = item, !runs.isPressable(button.identifier) {
        look = Look(ink: WatchPalette.muted, glyph: "triangle-alert", glyphInk: WatchPalette.danger)
      }
    }
    return look
  }

  private func cell(_ item: WatchActionGrid.Item, isHalf: Bool, accented: Bool) -> some View {
    let look = look(of: item, accented: accented)
    let word = WatchAlarmText.short(phase(of: item), preferredLanguages: languages)
    let title = title(of: item)
    var pressable = true
    if case .button(let button) = item { pressable = isPressable(button.identifier) }
    return self.pressable(title, value: word ?? "", fill: look.fill, isPressable: pressable, action: { press(item) }) {
      // The name keeps its place under the word, so a tap moves nothing.
      ZStack {
        face(look, title: title, isHalf: isHalf).opacity(word == nil ? 1 : 0)
        if let word { face(look, title: word, isHalf: isHalf) }
      }
    }
  }

  /// Half a row: the icon over the name. A whole one: beside it.
  @ViewBuilder private func face(_ look: Look, title: String, isHalf: Bool) -> some View {
    let icon = CatalogGlyph(key: look.glyph, side: isHalf ? 18 : 16).foregroundStyle(look.glyphInk ?? look.ink)
    let name = Text(title).font(.footnote.weight(.semibold))
    Group {
      if isHalf {
        VStack(spacing: 2) {
          icon
          name.lineLimit(2).minimumScaleFactor(0.75).multilineTextAlignment(.center)
        }
      } else {
        HStack(spacing: 6) {
          icon
          name.multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
        }
      }
    }
    .foregroundStyle(look.ink)
    .padding(.horizontal, isHalf ? Self.inset : 10)
    .padding(.vertical, 6)
    .frame(maxWidth: .infinity, minHeight: isHalf ? 54 : 44, maxHeight: .infinity)
  }

  /// Why nothing is certain, under the button's row; for "Mute", of the duration it hides.
  @ViewBuilder private func notice(of item: WatchActionGrid.Item) -> some View {
    let button: ButtonRecord? = {
      switch item {
      case .button(let button): return button
      case .mute: return buttons.first { MuteGroup.isDuration($0.action) && reason(of: $0) != nil }
      case .back, .review: return nil
      }
    }()
    if let button, let reason = reason(of: button) {
      let warns = stoppedByLock == button.identifier || runs.phase(of: button.identifier) == .unanswered
      Text(reason).font(.caption2).foregroundStyle(warns ? WatchPalette.warning : WatchPalette.danger)
        .fixedSize(horizontal: false, vertical: true)
    }
  }

  private func reason(of button: ButtonRecord) -> String? {
    if stoppedByLock == button.identifier { return WatchAlarmText.locked(preferredLanguages: languages) }
    return WatchActionText.reason(of: button, phase: runs.phase(of: button.identifier), preferredLanguages: languages)
  }

  // MARK: into the app

  private func name(of way: WatchNotificationChoice) -> String {
    WatchText.text(way == .device ? .device : .notification, preferredLanguages: languages)
  }

  private func way(_ way: WatchNotificationChoice) -> some View {
    let spoken = WatchText.text(way == .device ? .openDevice : .openNotification, preferredLanguages: languages)
    return pressable(spoken, value: "", fill: WatchPalette.surface, isPressable: true, action: { onOpen(way) }) {
      Text(name(of: way)).font(.caption2).foregroundStyle(WatchPalette.muted).lineLimit(1).minimumScaleFactor(0.75)
        .padding(.horizontal, Self.inset)
        .frame(maxWidth: .infinity, minHeight: 38, maxHeight: .infinity)
    }
  }

  /// The one way a button here is pressed.
  private func pressable(
    _ spoken: String, value: String, fill: Color, isPressable: Bool, action: @escaping () -> Void, @ViewBuilder label: () -> some View
  ) -> some View {
    Button(action: action) { label().background(fill, in: corner).contentShape(corner) }
      .buttonStyle(AlarmPressStyle())
      .disabled(!isPressable)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(spoken)
      .accessibilityValue(value)
      .accessibilityAddTraits(.isButton)
  }
}
