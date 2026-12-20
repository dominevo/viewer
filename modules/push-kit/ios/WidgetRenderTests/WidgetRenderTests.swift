import Foundation
import SwiftUI
import Testing

@testable import PushKitCore
@testable import WidgetViews

// The render harness (planning#1399): draws the Devices presets with the real SwiftUI host (`WidgetDrawView`, the file
// the widget extension compiles) into PNGs, light and dark, at the real widget point sizes. Skipped unless
// `WIDGET_RENDER_OUT` names a directory. The data is neutral; the point is the layout, not a site.

private let outputVariable = "WIDGET_RENDER_OUT"

private func fixtureJSON(_ name: String, file: StaticString = #filePath) throws -> String {
  let url = URL(fileURLWithPath: "\(file)").deletingLastPathComponent().deletingLastPathComponent()
    .appendingPathComponent("Tests/Fixtures/presets/\(name).json")
  return try String(contentsOf: url, encoding: .utf8)
}

private func points(_ size: WidgetSizeClass) -> CGSize {
  switch size {
  case .small: return CGSize(width: 170, height: 170)
  case .medium: return CGSize(width: 364, height: 170)
  default: return CGSize(width: 364, height: 382)
  }
}

private func command(_ id: Int, _ action: String, _ operand: WidgetOperand = .none, guarded: Bool = false) -> WidgetCommand {
  WidgetCommand(ref: .device(id), action: action, operand: operand, guarded: guarded)
}

private func button(_ id: String, icon: String? = nil, label: String? = nil, _ command: WidgetCommand) -> WidgetControlButton {
  WidgetControlButton(id: id, icon: icon, label: label, command: command)
}

/// The six neutral devices, cycled to `count` items, shaped as `WidgetTileItems` writes them.
private func items(_ count: Int) -> [WidgetItem] {
  let base: [WidgetItem] = [
    [
      "name": .text("Kitchen"), "stateText": .text("On · 60%"), "icon": .text("lightbulb"), "tone": .ink(.warning),
      "controls": .controls([
        .stepper(minus: button("minus", icon: "minus", command(1, "setLevel", .step(-1))), value: "60%", plus: button("plus", icon: "plus", command(1, "setLevel", .step(1))))
      ]),
      "primary": .command(command(1, "turnOff")), "extended": .flag(true), "guarded": .flag(false), "runnable": .flag(true),
    ],
    [
      "name": .text("Living blind"), "stateText": .text("Open"), "icon": .text("blinds"), "tone": .ink(.info),
      "controls": .controls([
        .buttons([
          button("up", icon: "chevron-up", command(2, "open")), button("stop", icon: "square", command(2, "stop")),
          button("down", icon: "chevron-down", command(2, "close")),
        ])
      ]),
      "primary": .command(command(2, "close")), "extended": .flag(true), "guarded": .flag(false), "runnable": .flag(true),
    ],
    [
      "name": .text("Hall thermostat"), "stateText": .text("20.8 °C"), "icon": .text("thermometer"), "tone": .ink(.danger),
      "controls": .controls([
        .stepper(minus: button("minus", icon: "minus", command(3, "setSetpoint", .step(-1))), value: "21.5 °C", plus: button("plus", icon: "plus", command(3, "setSetpoint", .step(1))))
      ]),
      "primary": .command(command(3, "turnOff")), "extended": .flag(true), "guarded": .flag(false), "runnable": .flag(true),
    ],
    [
      "name": .text("Front gate"), "stateText": .text("Closed"), "icon": .text("fence"), "tone": .ink(.success),
      "controls": .controls([
        .buttons([
          WidgetControlButton(id: "close", icon: nil, label: "Close", command: command(4, "close"), selected: true),
          button("open", label: "Open", command(4, "open", guarded: true)),
        ])
      ]),
      "primary": .command(command(4, "open", guarded: true)), "extended": .flag(true), "guarded": .flag(true), "runnable": .flag(true),
    ],
    [
      "name": .text("House alarm"), "stateText": .text("Armed away"), "icon": .text("shield-check"), "tone": .ink(.success),
      "controls": .controls([
        .chips(
          [
            button("home", label: "Home", command(5, "armHome", guarded: true)), button("away", label: "Away", command(5, "armAway", guarded: true)),
            button("off", label: "Off", command(5, "disarm", guarded: true)),
          ], selected: "away")
      ]),
      "primary": .command(command(5, "disarm", guarded: true)), "extended": .flag(true), "guarded": .flag(true), "runnable": .flag(true),
    ],
    [
      "name": .text("Desk lamp"), "stateText": .text("On"), "icon": .text("plug"), "tone": .ink(.info),
      "controls": .controls([.buttons([
        button("off", label: "Off", command(6, "turnOff")),
        WidgetControlButton(id: "on", icon: nil, label: "On", command: command(6, "turnOn"), selected: true),
      ])]),
      "primary": .command(command(6, "turnOff")), "extended": .flag(true), "guarded": .flag(false), "runnable": .flag(true),
    ],
  ]
  return (0..<count).map { base[$0 % base.count] }
}

/// What the extension puts on the widget: the interpreter's backdrop under the padded tree, in the scheme.
private struct Frame: View {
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
private func writePNG(_ view: some View, to url: URL) throws {
  let renderer = ImageRenderer(content: view)
  renderer.scale = 2
  guard let image = renderer.cgImage else { throw RenderError.noImage(url.lastPathComponent) }
  let rep = NSBitmapImageRep(cgImage: image)
  guard let png = rep.representation(using: .png, properties: [:]) else { throw RenderError.noImage(url.lastPathComponent) }
  try png.write(to: url)
}

private enum RenderError: Error { case noImage(String) }

private struct Case {
  let name: String
  let json: String
  let sizes: [WidgetSizeClass]
  let devices: Int
}

private func cases() throws -> [Case] {
  let single: [WidgetSizeClass] = [.small, .medium]
  let multi: [WidgetSizeClass] = [.medium, .large]
  var out: [Case] = []
  for density in ["compact", "extended"] {
    out.append(Case(name: "device-\(density)", json: try fixtureJSON("devices-single-\(density)"), sizes: single, devices: 1))
    out.append(Case(name: "grid-\(density)", json: try fixtureJSON("devices-grid-\(density)"), sizes: multi, devices: 16))
    out.append(Case(name: "list-\(density)", json: try fixtureJSON("devices-list-\(density)"), sizes: multi, devices: 16))
  }
  // The large extended grid in both packings: up to six devices is roomy (2x3), more is tight (2x4); the documents are the
  // generated ones, the fixtures above carry sixteen ids and so are tight.
  for (name, picked) in [("grid-extended-tight8", 8), ("grid-extended-roomy6", 6)] {
    let options = WidgetDevicesOptions(title: "Home", deviceIds: Array(1...picked), density: .extended)
    out.append(Case(name: name, json: WidgetDevicesPresets.document(kind: .grid, options: options), sizes: [.large], devices: picked))
  }
  return out
}

@Suite("Widget render")
struct WidgetRenderTests {
  @Test("every Devices preset renders to a PNG, light and dark", .enabled(if: ProcessInfo.processInfo.environment[outputVariable] != nil))
  @MainActor
  func renderPresets() throws {
    guard let path = ProcessInfo.processInfo.environment[outputVariable] else { return }
    let directory = URL(fileURLWithPath: path, isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    var written = 0
    for item in try cases() {
      let state = WidgetDecodeGuard()
      let decoder = JSONDecoder()
      decoder.userInfo[.widgetGuard] = state
      let design = try decoder.decode(WidgetDesign.self, from: Data(item.json.utf8))
      let data = WidgetData(records: ["hint": ["empty": .text("Choose devices")]], collections: ["d.items": items(item.devices)])
      for size in item.sizes {
        let interpreter = WidgetInterpreter(design: design, data: data, locale: Locale(identifier: "en_US"), languages: ["en"])
        let draw = interpreter.draw(size)
        for (scheme, label) in [(ColorScheme.light, "light"), (.dark, "dark")] {
          let file = directory.appendingPathComponent("\(item.name)-\(size.rawValue)-\(label).png")
          try writePNG(Frame(interpreter: interpreter, draw: draw, size: size, scheme: scheme), to: file)
          written += 1
        }
      }
    }
    #expect(written > 0)
  }
}
