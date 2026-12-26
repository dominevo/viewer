import SwiftUI

#if canImport(PushKitCore)
  import PushKitCore
#endif

extension View {
  /// A text that says something else than it writes (`WidgetDraw.text`): nil says itself, "" is said by the text beside it.
  @ViewBuilder func said(_ words: String?) -> some View {
    if let words {
      accessibilityElement(children: .ignore).accessibilityLabel(words).accessibilityHidden(words.isEmpty)
    } else {
      self
    }
  }

  /// The view as one element of a screen reader, said with `words`; with none the view keeps what its own parts say.
  @ViewBuilder func spoken(_ words: DrawSpoken?) -> some View {
    if let words {
      accessibilityElement(children: .ignore).accessibilityLabel(words.label).accessibilityValue(words.value)
    } else {
      self
    }
  }
}
