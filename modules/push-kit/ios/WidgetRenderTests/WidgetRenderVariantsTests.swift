import Foundation
import SwiftUI
import Testing

@testable import PushKitCore
@testable import WatchCore
@testable import WidgetViews

// The gauge and sparkline variants and the value trend (planning#1412): each drawn through the real host
// (`WidgetDrawView` over `WidgetInterpreter`) into PNGs, dark and light, on the Home Screen families and the watch faces.
// Skipped unless `WIDGET_RENDER_OUT` names a directory. The data is neutral.

private let sources = """
  [{"key":"main","kind":"device","deviceId":102,"path":"temperature","format":{"unit":"°C","precision":1},
    "range":{"min":{"kind":"fixed","value":14},"max":{"kind":"fixed","value":23},"zones":[{"kind":"fixed","value":18},{"kind":"fixed","value":21}]},
    "trendWindow":"1h"}]
  """

private func document(place: String, family: String, tree: String) -> String {
  """
  {"version":2,"place":"\(place)","id":"variant","name":"Living room","families":["\(family)"],"sources":\(sources),
   "style":{"category":"climate","icon":"thermometer"},"tap":"open-app","sizes":{"\(family)":\(tree)}}
  """
}

private func gauge(_ style: String, marker: Bool = false, size: String = "xl", centre: String = "l", scale: String? = nil) -> String {
  let scaled = scale.map { #""scale":\#($0),"# } ?? ""
  return """
  {"kind":"gauge","bind":"main","style":"\(style)","size":"\(size)","marker":\(marker),\(scaled)
   "center":{"kind":"text","bind":"main.number","size":"\(centre)","weight":"semibold","shrink":true}}
  """
}

private func sparkline(_ style: String) -> String {
  """
  {"kind":"column","space":"s","children":[
    {"kind":"row","align":"baseline","space":"s","children":[
      {"kind":"value","bind":"main","size":"xl","weight":"semibold"},
      {"kind":"icon","bind":"main.trendIcon","size":"s","inkBind":"main.trendInk"},
      {"kind":"text","bind":"main.trend","size":"xs","inkBind":"main.trendInk","showIf":"main.hasTrend"}]},
    {"kind":"sparkline","bind":"main","style":"\(style)","size":"xl","ink":"primary"}]}
  """
}

private let reading = WidgetValue(
  value: .number(21.5), quantity: "temperature", display: WidgetValueDisplay(unit: "°C", precision: 1),
  series: [20.1, 19.4, 18.2, 19.0, 20.4, 22.8, 21.9, 20.7, 21.5, 23.0, 22.1, 21.5],
  trend: WidgetValueTrend(delta: 0.8, window: .h1, from: 20.7))

private struct Variant {
  let name: String
  let family: WidgetSizeClass
  let tree: String
}

private func variants() -> [Variant] {
  var all: [Variant] = []
  for style in ["ring", "full", "bar", "zones"] {
    all.append(Variant(name: "gauge-\(style)-small", family: .small, tree: gauge(style, marker: style == "ring")))
  }
  all.append(Variant(name: "gauge-ring-marker-small", family: .small, tree: gauge("ring", marker: true)))
  for style in ["line", "area", "extremes", "bars"] {
    all.append(Variant(name: "spark-\(style)-medium", family: .medium, tree: sparkline(style)))
  }
  let gradient = #"{"mode":"gradient","from":"info","mid":"warning","to":"danger"}"#
  let solid = #"{"mode":"value","from":"success","mid":"warning","to":"danger"}"#
  all.append(Variant(name: "gauge-ring-gradient-small", family: .small, tree: gauge("ring", marker: true, scale: gradient)))
  all.append(Variant(name: "gauge-full-value-small", family: .small, tree: gauge("full", scale: solid)))
  all.append(Variant(name: "gauge-bar-gradient-small", family: .small, tree: gauge("bar", scale: gradient)))
  all.append(Variant(name: "watch-ring", family: .accessoryCircular, tree: gauge("ring", marker: true, size: "l", centre: "s")))
  all.append(Variant(name: "watch-full", family: .accessoryCircular, tree: gauge("full", size: "l", centre: "s")))
  all.append(Variant(name: "watch-rectangular", family: .accessoryRectangular, tree: gauge("zones", size: "s")))
  return all
}

private func face(_ size: WidgetSizeClass) -> CGSize {
  size == .accessoryCircular ? CGSize(width: 76, height: 76) : CGSize(width: 178, height: 76)
}

private struct WatchFrame: View {
  let draw: WidgetDraw
  let size: WidgetSizeClass

  var body: some View {
    WidgetDrawView(draw: draw)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: WatchDesignList.centred(size) ? .center : .leading)
      .padding(4)
      .frame(width: face(size).width, height: face(size).height)
      .background(Color.black.opacity(0.85))
      .foregroundStyle(.white)
      .environment(\.colorScheme, .dark)
  }
}

@Suite("Widget variants render")
struct WidgetRenderVariantsTests {
  @Test("the gauge, sparkline and trend variants render to PNGs", .enabled(if: ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] != nil))
  @MainActor
  func renderVariants() throws {
    guard let path = ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] else { return }
    let directory = URL(fileURLWithPath: path, isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    for variant in variants() {
      let isWatch = variant.name.hasPrefix("watch")
      let design = try JSONDecoder.widget().decode(
        WidgetDesign.self, from: Data(document(place: isWatch ? "watch" : "home", family: variant.family.rawValue, tree: variant.tree).utf8))
      let interpreter = WidgetInterpreter(
        design: design, data: WidgetData(values: ["main": reading]), locale: Locale(identifier: "en_US"), languages: ["en"])
      let draw = interpreter.draw(variant.family)
      if isWatch {
        #expect(WatchDesignList.fits(design, family: variant.family))
        try writePNG(WatchFrame(draw: draw, size: variant.family), to: directory.appendingPathComponent("\(variant.name).png"))
      } else {
        for scheme in [ColorScheme.dark, .light] {
          try writePNG(
            Frame(interpreter: interpreter, draw: draw, size: variant.family, scheme: scheme),
            to: directory.appendingPathComponent("\(variant.name)-\(scheme == .dark ? "dark" : "light").png"))
        }
      }
    }
  }
}
