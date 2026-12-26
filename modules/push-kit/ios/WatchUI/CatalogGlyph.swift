import SwiftUI

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// A catalog icon (`CatalogIcons`, the same generated paths the notification controls draw) as a SwiftUI shape: the
/// 24-box path scaled to the frame and stroked 2 wide with round caps and joins, as lucide draws it. A key the catalog
/// does not have draws the neutral circle.
struct CatalogShape: Shape {
  let key: String

  func path(in rect: CGRect) -> Path {
    guard let path = CatalogIcons.path(for: key) ?? CatalogIcons.path(for: ControlIcon.neutralKey) else { return Path() }
    let scale = min(rect.width, rect.height) / 24
    return Path(path).applying(CGAffineTransform(scaleX: scale, y: scale))
  }
}

struct CatalogGlyph: View {
  let key: String
  var side: CGFloat = 22

  var body: some View {
    CatalogShape(key: key)
      .stroke(style: StrokeStyle(lineWidth: 2 * side / 24, lineCap: .round, lineJoin: .round))
      .frame(width: side, height: side)
      .accessibilityHidden(true)
  }
}

/// A title with a catalog icon in front, in the place of `Label(_, systemImage:)`.
struct CatalogLabel: View {
  let title: String
  let key: String
  var side: CGFloat = 16

  init(_ title: String, key: String, side: CGFloat = 16) {
    self.title = title
    self.key = key
    self.side = side
  }

  var body: some View {
    Label { Text(title) } icon: { CatalogGlyph(key: key, side: side) }
  }
}
