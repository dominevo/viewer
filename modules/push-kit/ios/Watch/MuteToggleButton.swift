import SwiftUI

/// The look of an action button of a notification: a glyph and a title in a full-width capsule.
struct NotificationActionLabel<Glyph: View>: View {
  let title: String
  @ViewBuilder let glyph: () -> Glyph

  var body: some View {
    HStack(spacing: 6) {
      glyph()
      Text(title).font(.footnote.weight(.semibold)).lineLimit(2)
    }
    .foregroundStyle(WatchPalette.neutralOn)
    .frame(maxWidth: .infinity, minHeight: 40)
    .background(WatchPalette.neutralFill, in: Capsule())
    .contentShape(Capsule())
  }
}

/// "Mute" while the durations are hidden, "Back" while they are shown (`MuteGroup`). It only changes the list.
struct MuteToggleButton: View {
  let choosing: Bool
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      NotificationActionLabel(title: MuteGroup.title(choosing ? .back : .open)) {
        CatalogGlyph(key: choosing ? "chevron-up" : WatchNotificationOpen.actionGlyph(for: .snooze), side: 16)
      }
    }
    .buttonStyle(.plain)
  }
}
