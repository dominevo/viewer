import Foundation
import SwiftUI
import Testing

@testable import PushKitCore
@testable import WidgetViews

// The render helpers (planning#1399): the real SwiftUI host (`WidgetDrawView`, the file the widget extension compiles) into PNGs,
// light and dark. The level cells that use them are in `WidgetRenderLevelTests`.

func points(_ size: WidgetSizeClass) -> CGSize {
  switch size {
  case .small: return CGSize(width: 170, height: 170)
  case .medium: return CGSize(width: 364, height: 170)
  default: return CGSize(width: 364, height: 382)
  }
}

/// What the extension puts on the widget: the interpreter's backdrop under the padded tree, in the scheme.
struct Frame: View {
  let interpreter: WidgetInterpreter
  let draw: WidgetDraw
  let size: WidgetSizeClass
  let scheme: ColorScheme

  var body: some View {
    ZStack {
      WidgetBackdrop.view(interpreter: interpreter, draw: draw, scheme: scheme, accessory: false, sizeClass: size)
      WidgetDrawView(draw: draw).padding(14)
    }
    .frame(width: points(size).width, height: points(size).height)
    .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
    .environment(\.colorScheme, scheme)
  }
}

@MainActor
func writePNG(_ view: some View, to url: URL) throws {
  let renderer = ImageRenderer(content: view)
  renderer.scale = 2
  guard let image = renderer.cgImage else { throw RenderError.noImage(url.lastPathComponent) }
  let rep = NSBitmapImageRep(cgImage: image)
  guard let png = rep.representation(using: .png, properties: [:]) else { throw RenderError.noImage(url.lastPathComponent) }
  try png.write(to: url)
}

enum RenderError: Error { case noImage(String) }
