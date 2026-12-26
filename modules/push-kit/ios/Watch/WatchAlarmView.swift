import SwiftUI

#if canImport(PushKitCore)
  import PushKitCore
#endif
#if canImport(WatchCore)
  import WatchCore
#endif

// The alarm's buttons on the watch (planning#1550), right under the notification's text in the long look and on the
// notification's page. What each button is and where it stands are `WatchAlarm` and `AlarmButtons`; this file only paints them.

/// The buttons and, over them, the confirmation.
struct WatchAlarmSection: View {
  @ObservedObject var alarm: WatchAlarm

  var body: some View {
    if let buttons = alarm.buttons {
      WatchAlarmView(
        buttons: buttons, missed: alarm.missed, stoppedByLock: alarm.stoppedByLock, isPressable: alarm.isPressable, onTap: alarm.tap)
        .padding(.top, 4)
        .sheet(isPresented: Binding(get: { alarm.confirming != nil }, set: { if !$0 { alarm.cancel() } })) {
          if let record = alarm.confirming {
            ScrollView {
              WatchAlarmConfirmView(record: record, current: alarm.current, onConfirm: alarm.confirm, onCancel: alarm.cancel)
            }
          }
        }
    }
  }
}

/// The colours of a full-width or tiled alarm button, all from the shared palette.
private enum AlarmInk {
  static let fill = WatchPalette.color(WatchPalette.palette.surfaceHover)
  static let destructiveFill = WatchPalette.color(WatchPalette.palette.danger.mixed(over: WatchPalette.palette.background, amount: 0.42))
  static let destructive = WatchPalette.color(WatchPalette.palette.danger.mixed(over: WatchPalette.palette.foreground, amount: 0.3))
}

struct WatchAlarmView: View {
  let buttons: AlarmButtons
  /// Where the alarm stood then is not said of a missed notification: neither the mode it was in nor that it was disarmed.
  var missed = false
  var stoppedByLock: String?
  let isPressable: (String) -> Bool
  var languages: [String] = Locale.preferredLanguages
  var onTap: (String) -> Void = { _ in }

  @Environment(\.dynamicTypeSize) private var textSize

  private static let gap: CGFloat = 6
  /// From here on half the width is too little for the name of a mode, and the modes stand one under the other.
  private static let oneColumnFrom = DynamicTypeSize.xxLarge
  private let corner = RoundedRectangle(cornerRadius: 14, style: .continuous)

  var body: some View {
    let order = buttons.watchOrder
    let tiles = buttons.tiles.filter { tile in
      if case .current = tile { return !missed }
      return true
    }
    VStack(alignment: .leading, spacing: Self.gap) {
      ForEach(order.first, id: \.identifier) { row($0) }
      if !tiles.isEmpty { modes(tiles, under: order.first.isEmpty ? nil : WatchAlarmText.otherModes(preferredLanguages: languages)) }
      ForEach(order.last, id: \.identifier) { row($0) }
      // A notification that already says why the alarm did not arm need not say that it is disarmed.
      if order.first.isEmpty, buttons.current == .disarmed, !buttons.isCurrentOutdated, !missed {
        standing(.disarmed) { rowFace($0, title: $1.detail ?? $1.title) }
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  // MARK: the modes

  @ViewBuilder private func modes(_ tiles: [AlarmButtons.Tile], under heading: String?) -> some View {
    if let heading {
      Text(heading).font(.caption2).foregroundStyle(WatchPalette.muted).padding(.top, 2).accessibilityAddTraits(.isHeader)
    }
    if textSize >= Self.oneColumnFrom {
      VStack(spacing: Self.gap) { ForEach(tiles) { tile($0) } }.fixedSize(horizontal: false, vertical: true)
    } else {
      Grid(horizontalSpacing: Self.gap, verticalSpacing: Self.gap) {
        ForEach(Array(stride(from: 0, to: tiles.count, by: 2)), id: \.self) { start in
          GridRow {
            tile(tiles[start])
            if start + 1 < tiles.count { tile(tiles[start + 1]) } else { Color.clear.gridCellUnsizedAxes([.horizontal, .vertical]) }
          }
        }
      }
      // The tiles of a row are as tall as the tallest, and no taller.
      .fixedSize(horizontal: false, vertical: true)
    }
    if let told = buttons.arms.first(where: { $0.identifier == stoppedByLock }) ?? buttons.tappedArm { notice(of: told) }
  }

  @ViewBuilder private func tile(_ tile: AlarmButtons.Tile) -> some View {
    switch tile {
    case .button(let record):
      let look = self.look(of: record)
      pressable(record, look: look) { tileFace(look, title: look.word ?? AlarmText.label(of: record, preferredLanguages: languages).title) }
    case .current(let mode):
      standing(.mode(mode)) { look, label in
        // The place of "current" is kept when the word goes, so a tap moves nothing.
        ZStack {
          tileFace(look, title: label.title, detail: label.detail ?? " ").opacity(label.detail == nil ? 0 : 1)
          if label.detail == nil { tileFace(look, title: label.title) }
        }
      }
    }
  }

  private func tileFace(_ look: Look, title: String, detail: String? = nil) -> some View {
    VStack(spacing: 2) {
      CatalogGlyph(key: look.glyph, side: 18).foregroundStyle(look.glyphInk)
      Text(title).font(.footnote.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.6)
      if let detail { Text(detail).font(.caption2).lineLimit(1).minimumScaleFactor(0.7) }
    }
    .foregroundStyle(look.ink)
    .padding(.horizontal, 4)
    .padding(.vertical, 6)
    .frame(maxWidth: .infinity, minHeight: 54, maxHeight: .infinity)
  }

  // MARK: the rows

  @ViewBuilder private func row(_ record: ButtonRecord) -> some View {
    let look = self.look(of: record)
    pressable(record, look: look) {
      rowFace(look, title: look.word ?? AlarmText.label(of: record, preferredLanguages: languages).title)
    }
    notice(of: record)
  }

  private func rowFace(_ look: Look, title: String) -> some View {
    HStack(spacing: 6) {
      CatalogGlyph(key: look.glyph, side: 16).foregroundStyle(look.glyphInk)
      Text(title).font(.footnote.weight(.semibold)).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
    }
    .foregroundStyle(look.ink)
    .padding(.horizontal, 10)
    .padding(.vertical, 6)
    .frame(maxWidth: .infinity, minHeight: 44)
  }

  // MARK: shared

  private struct Look {
    let fill: Color
    let ink: Color
    let glyph: String
    let glyphInk: Color
    /// In the place of the button's name while and after it is sent.
    var word: String?
  }

  private func look(of record: ButtonRecord) -> Look {
    let destructive = record.action.destructive
    let (fill, ink) = destructive ? (AlarmInk.destructiveFill, AlarmInk.destructive) : (AlarmInk.fill, WatchPalette.foreground)
    let phase = buttons.phase(of: record.identifier)
    let word = WatchAlarmText.short(phase, preferredLanguages: languages)
    switch phase {
    case .idle: return Look(fill: fill, ink: ink, glyph: WatchAlarmText.glyph(of: record), glyphInk: ink)
    case .sending: return Look(fill: AlarmInk.fill, ink: WatchPalette.foreground, glyph: "ellipsis", glyphInk: WatchPalette.foreground, word: word)
    case .sent: return Look(fill: AlarmInk.fill, ink: WatchPalette.success, glyph: "check", glyphInk: WatchPalette.success, word: word)
    case .unanswered: return Look(fill: fill, ink: ink, glyph: "circle-question-mark", glyphInk: WatchPalette.warning)
    case .failed:
      // Said why under it; a button the hub answered is not offered again and does not look it.
      let again = buttons.isPressable(record.identifier)
      return Look(
        fill: again ? fill : AlarmInk.fill, ink: again ? ink : WatchPalette.muted, glyph: "triangle-alert", glyphInk: WatchPalette.danger)
    }
  }

  /// Why nothing is certain, under the button and read there. Sending and sent are said on the button.
  private func reason(of record: ButtonRecord) -> String? {
    if stoppedByLock == record.identifier { return WatchAlarmText.locked(preferredLanguages: languages) }
    let phase = buttons.phase(of: record.identifier)
    guard WatchAlarmText.short(phase, preferredLanguages: languages) == nil else { return nil }
    return AlarmText.status(of: record, phase: phase, preferredLanguages: languages)
  }

  @ViewBuilder private func notice(of record: ButtonRecord) -> some View {
    if let reason = reason(of: record) {
      let warns = stoppedByLock == record.identifier || buttons.phase(of: record.identifier) == .unanswered
      Text(reason).font(.caption2).foregroundStyle(warns ? WatchPalette.warning : WatchPalette.danger)
        .fixedSize(horizontal: false, vertical: true)
    }
  }

  /// Where the alarm stands: an outline without a fill, and no button at all.
  private func standing(_ current: AlarmButtons.Current, @ViewBuilder face: (Look, AlarmText.Label) -> some View) -> some View {
    let label = AlarmText.label(of: current, outdated: buttons.isCurrentOutdated, preferredLanguages: languages)
    return face(Look(fill: .clear, ink: WatchPalette.muted, glyph: WatchAlarmText.glyph(of: current), glyphInk: WatchPalette.muted), label)
      .overlay(corner.strokeBorder(WatchPalette.color(WatchPalette.palette.neutralFill), lineWidth: 1))
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(label.title)
      .accessibilityValue(label.detail ?? "")
      .accessibilityAddTraits(buttons.isCurrentOutdated ? [] : .isSelected)
  }

  /// The one way an alarm button is pressed.
  private func pressable(_ record: ButtonRecord, look: Look, @ViewBuilder label: () -> some View) -> some View {
    let words = AlarmText.label(of: record, preferredLanguages: languages)
    let status = reason(of: record) == nil
      ? AlarmText.status(of: record, phase: buttons.phase(of: record.identifier), preferredLanguages: languages) : nil
    return Button {
      onTap(record.identifier)
    } label: {
      label().background(look.fill, in: corner).contentShape(corner)
    }
    .buttonStyle(AlarmPressStyle())
    .opacity(buttons.isDimmed(record.identifier) ? 0.45 : 1)
    .disabled(!isPressable(record.identifier))
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(words.detail.map { "\(words.title), \($0)" } ?? record.action.title ?? words.title)
    .accessibilityValue(status ?? "")
    .accessibilityAddTraits(.isButton)
  }
}

/// The press feedback alone: a disabled button is not dimmed by the system, the view decides that.
private struct AlarmPressStyle: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View { configuration.label.opacity(configuration.isPressed ? 0.6 : 1) }
}

/// The question before a button that requires an unlocked device.
struct WatchAlarmConfirmView: View {
  let record: ButtonRecord
  let current: AlarmButtons.Current?
  var languages: [String] = Locale.preferredLanguages
  var onConfirm: () -> Void = {}
  var onCancel: () -> Void = {}

  var body: some View {
    let words = WatchAlarmText.confirmation(of: record, current: current, preferredLanguages: languages)
    let destructive = record.action.destructive
    VStack(spacing: 6) {
      Text(words.question).font(.headline).foregroundStyle(WatchPalette.foreground).accessibilityAddTraits(.isHeader)
      if let state = words.state { Text(state).font(.caption2).foregroundStyle(WatchPalette.muted) }
      button(
        words.action, fill: destructive ? AlarmInk.destructiveFill : WatchPalette.primaryFill,
        ink: destructive ? AlarmInk.destructive : WatchPalette.primaryOn, action: onConfirm
      )
      .padding(.top, 6)
      button(words.cancel, fill: AlarmInk.fill, ink: WatchPalette.foreground, action: onCancel)
    }
    .multilineTextAlignment(.center)
    .fixedSize(horizontal: false, vertical: true)
    .frame(maxWidth: .infinity)
    .padding(.horizontal, 4)
  }

  private func button(_ title: String, fill: Color, ink: Color, action: @escaping () -> Void) -> some View {
    let corner = RoundedRectangle(cornerRadius: 14, style: .continuous)
    return Button(action: action) {
      Text(title).font(.footnote.weight(.semibold)).foregroundStyle(ink).padding(.horizontal, 10).padding(.vertical, 6)
        .frame(maxWidth: .infinity, minHeight: 44)
        .background(fill, in: corner)
        .contentShape(corner)
    }
    .buttonStyle(.plain)
  }
}
