import SwiftUI

#if canImport(PushKitCore)
  import PushKitCore
#endif

extension View {
  /// The view as one element of a screen reader, said with `words`; with none the view keeps what its own parts say.
  @ViewBuilder func spoken(_ words: DrawSpoken?) -> some View {
    if let words {
      accessibilityElement(children: .ignore).accessibilityLabel(words.label).accessibilityValue(words.value)
    } else {
      self
    }
  }
}
