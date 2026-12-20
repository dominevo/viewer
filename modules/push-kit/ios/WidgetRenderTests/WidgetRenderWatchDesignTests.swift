import Foundation
import SwiftUI
import Testing

@testable import PushKitCore
@testable import WatchCore
@testable import WidgetViews

// The watch design complication (planning#1410): one design offered in the four face families, drawn by the same host the
// complication uses (`WidgetDrawView` over `WidgetInterpreter`), into PNGs on a face-like backdrop. Skipped unless
// `WIDGET_RENDER_OUT` names a directory. The data is neutral.

private let sample = """
  {"version":2,"place":"watch","id":"watch-sample","name":"Living room","families":["accessoryCircular","accessoryRectangular","accessoryInline","accessoryCorner"],
   "sources":[{"key":"main","kind":"device","deviceId":102,"path":"temperature","format":{"unit":"°C","precision":1}}],
   "style":{"category":"climate","icon":"thermometer"},"tap":"open-app",
   "sizes":{
    "accessoryCircular":{"kind":"column","align":"center","children":[{"kind":"text","bind":"main.number","size":"l","weight":"semibold","shrink":true}]},
    "accessoryRectangular":{"kind":"column","children":[{"kind":"text","bind":"design.name","size":"s","ink":"muted"},{"kind":"value","bind":"main","size":"l","weight":"semibold"}]},
    "accessoryInline":{"kind":"value","bind":"main","size":"s"},
    "accessoryCorner":{"kind":"column","align":"center","children":[{"kind":"text","bind":"main.number","size":"m","weight":"semibold","shrink":true}]}}}
  """

private func face(_ size: WidgetSizeClass) -> CGSize {
  switch size {
  case .accessoryCircular: return CGSize(width: 76, height: 76)
  case .accessoryCorner: return CGSize(width: 76, height: 76)
  case .accessoryInline: return CGSize(width: 190, height: 24)
  default: return CGSize(width: 178, height: 76)
  }
}

private struct FaceFrame: View {
  let draw: WidgetDraw
  let size: WidgetSizeClass

  var body: some View {
    WidgetDrawView(draw: draw)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: WatchDesignList.centred(size) ? .center : .leading)
      .padding(size == .accessoryInline ? 0 : 4)
      .frame(width: face(size).width, height: face(size).height)
      .background(Color.black.opacity(0.85))
      .foregroundStyle(.white)
      .environment(\.colorScheme, .dark)
  }
}

@Suite("Watch design complication render")
struct WidgetRenderWatchDesignTests {
  @Test("the four face families render to a PNG", .enabled(if: ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] != nil))
  @MainActor
  func renderFamilies() throws {
    guard let path = ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] else { return }
    let directory = URL(fileURLWithPath: path, isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let design = try JSONDecoder.widget().decode(WidgetDesign.self, from: Data(sample.utf8))
    let reading = WidgetValue(value: .number(21.5), quantity: "temperature", display: WidgetValueDisplay(unit: "°C", precision: 1))
    let data = WidgetData(values: ["main": reading])
    let interpreter = WidgetInterpreter(design: design, data: data, locale: Locale(identifier: "en_US"), languages: ["en"])
    for size in [WidgetSizeClass.accessoryCircular, .accessoryRectangular, .accessoryInline, .accessoryCorner] {
      #expect(WatchDesignList.fits(design, family: size))
      try writePNG(FaceFrame(draw: interpreter.draw(size), size: size), to: directory.appendingPathComponent("watch-design-\(size.rawValue).png"))
    }
  }
}
