import Foundation
import Testing

@testable import PushKitCore

// The engine words the Devices widgets need (planning#1399, phase 1): a list in columns that shares its height, a node
// shown by a flag, the ink on a tone, a button that carries a command from the data, and the controls leaf.

private let locale = Locale(identifier: "en_US")

private func node(_ json: String) throws -> WidgetNode {
  try JSONDecoder.widget().decode(WidgetNode.self, from: Data(json.utf8))
}

private func design(_ tree: WidgetNode, accent: String? = nil) -> WidgetDesign {
  WidgetDesign(
    id: "t", name: "T", families: [.medium], sources: [], sizes: [.medium: tree], style: WidgetStyle(colorRole: accent))
}

private func draw(_ tree: WidgetNode, _ data: WidgetData, accent: String? = nil) -> WidgetDraw {
  WidgetInterpreter(design: design(tree, accent: accent), data: data, locale: locale, languages: ["en"]).draw(.medium)
}

private func items(_ names: [String], extra: WidgetItem = [:]) -> [WidgetItem] {
  names.map { ["name": .text($0)].merging(extra) { _, new in new } }
}

private func texts(_ draw: WidgetDraw) -> [String] {
  switch draw {
  case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return children.flatMap(texts)
  case .slot(_, let child), .button(_, _, let child): return texts(child)
  case .text(let value, _, _, _, _, _): return [value]
  default: return []
  }
}

private let kitchen = WidgetCommand(
  deviceId: 7, ref: .device(7), action: "turnOn", operand: .none, guarded: false)

@Suite("Devices widget words")
struct WidgetDevicesWordsTests {
  // MARK: list cols / even

  @Test("a list with cols 2 and six items draws a 2-column grid of six cells, and counts the template once")
  func listColumns() throws {
    let tree = try node(
      #"{"kind":"list","of":"main.items","cols":2,"even":true,"limit":8,"item":{"kind":"text","bind":"$.name"}}"#)
    #expect(tree.count == 2)
    let data = WidgetData(collections: ["main.items": items(["A", "B", "C", "D", "E", "F"])])
    guard case .grid(let cols, _, let box, let children) = draw(tree, data) else {
      Issue.record("a list with cols draws a grid")
      return
    }
    #expect(cols == 2)
    #expect(children.count == 6)
    #expect(box.even)
  }

  @Test("a list without cols keeps drawing a stack, and even rides on its box")
  func listWithoutColumns() throws {
    let tree = try node(#"{"kind":"list","of":"main.items","even":true,"limit":8,"item":{"kind":"text","bind":"$.name"}}"#)
    let data = WidgetData(collections: ["main.items": items(["A", "B"])])
    guard case .stack(_, _, _, let box, let children) = draw(tree, data) else {
      Issue.record("not a stack")
      return
    }
    #expect(children.count == 2)
    #expect(box.even)
  }

  @Test("cols is clamped to the grid bound and survives a round trip")
  func colsClampedAndEncoded() throws {
    let tree = try node(#"{"kind":"list","of":"a.b","cols":99,"even":true,"item":{"kind":"spacer"}}"#)
    guard case .list(_, _, _, _, let cols, let even, _, _, _, _) = tree else {
      Issue.record("not a list")
      return
    }
    #expect(cols == WidgetBounds.maxGridCols)
    #expect(even)
    let back = try JSONDecoder.widget().decode(WidgetNode.self, from: JSONEncoder().encode(tree))
    #expect(back == tree)
  }

  @Test("the overflow mark takes the last cell of a grid list")
  func overflowInGrid() throws {
    let tree = try node(
      #"{"kind":"list","of":"main.items","cols":2,"limit":4,"item":{"kind":"text","bind":"$.name"},"overflow":{"kind":"text","bind":"$.moreText"}}"#
    )
    let data = WidgetData(collections: ["main.items": items(["A", "B", "C", "D", "E", "F"])])
    #expect(texts(draw(tree, data)) == ["A", "B", "C", "+3"])
  }

  // MARK: limit

  @Test("a list keeps a limit of sixteen and clamps seventeen")
  func listLimitSixteen() throws {
    #expect(WidgetBounds.maxListLimit == 16)
    for (asked, kept) in [(16, 16), (17, 16)] {
      let tree = try node(#"{"kind":"list","of":"a.b","limit":\#(asked),"item":{"kind":"spacer"}}"#)
      guard case .list(_, _, _, let limit, _, _, _, _, _, _) = tree else {
        Issue.record("not a list")
        return
      }
      #expect(limit == kept)
    }
  }

  // MARK: showIf

  @Test("a node whose showIf flag is false is dropped from the draw, one whose flag is true stays")
  func showIf() throws {
    let tree = try node(
      """
      {"kind":"list","of":"main.items","limit":4,"item":{"kind":"column","children":[
        {"kind":"text","bind":"$.name"},
        {"kind":"row","showIf":"$.extended","children":[{"kind":"text","text":"controls"}]}]}}
      """)
    let rows: [WidgetItem] = [
      ["name": .text("Kitchen"), "extended": .flag(true)],
      ["name": .text("Hall"), "extended": .flag(false)],
      ["name": .text("Gate")],
    ]
    let shown = texts(draw(tree, WidgetData(collections: ["main.items": rows])))
    #expect(shown == ["Kitchen", "controls", "Hall", "Gate"])
  }

  @Test("showIf survives a round trip")
  func showIfRoundTrips() throws {
    let tree = try node(#"{"kind":"column","showIf":"$.extended","children":[]}"#)
    let back = try JSONDecoder.widget().decode(WidgetNode.self, from: JSONEncoder().encode(tree))
    #expect(back == tree)
  }

  // MARK: toneOn / accentOn

  @Test("toneOn is the ink the palette pairs with the item's tone, in both schemes")
  func toneOn() throws {
    let tree = try node(#"{"kind":"list","of":"main.items","item":{"kind":"text","text":"On","ink":"toneOn"}}"#)
    let data = WidgetData(collections: ["main.items": [["tone": .ink(.success)]]])
    guard case .stack(_, _, _, _, let children) = draw(tree, data), case .text(_, _, _, let ink, _, _)? = children.first else {
      Issue.record("no text drawn")
      return
    }
    #expect(ink == .onFill(.success, muted: false))
    for scheme in [PaletteScheme.light, PaletteScheme.dark] {
      let palette = scheme.palette
      #expect(PaletteRole.success.fillPair(in: palette).on == palette.successOn)
    }
  }

  @Test("toneOn without a tone falls to the accent's ink, and accentOn is the accent's ink")
  func accentOn() throws {
    let tone = try node(#"{"kind":"text","text":"x","ink":"toneOn"}"#)
    let accent = try node(#"{"kind":"text","text":"x","ink":"accentOn"}"#)
    for tree in [tone, accent] {
      guard case .text(_, _, _, let ink, _, _) = draw(tree, WidgetData(), accent: "warning") else {
        Issue.record("not a text")
        return
      }
      #expect(ink == .onFill(.warning, muted: false))
    }
  }

  // MARK: button bind and commands

  @Test("a device button carries the command of the item it is bound to")
  func boundButtonCarriesCommand() throws {
    let tree = try node(
      """
      {"kind":"list","of":"main.items","item":{"kind":"button","action":"device.run","bind":"$.primary",
        "child":{"kind":"text","bind":"$.name"}}}
      """)
    let data = WidgetData(collections: ["main.items": [["name": .text("Kitchen"), "primary": .command(kitchen)]]])
    guard case .stack(_, _, _, _, let children) = draw(tree, data), case .button(let action, let command, _)? = children.first else {
      Issue.record("no button drawn")
      return
    }
    #expect(action == .deviceRun)
    #expect(command == kitchen)
  }

  @Test("a device button whose item carries no command draws with none: it never invents one")
  func buttonWithoutCommand() throws {
    let tree = try node(
      #"{"kind":"list","of":"main.items","item":{"kind":"button","action":"device.open","bind":"$.primary","child":{"kind":"spacer"}}}"#)
    let data = WidgetData(collections: ["main.items": [["name": .text("Kitchen")]]])
    guard case .stack(_, _, _, _, let children) = draw(tree, data), case .button(let action, let command, _)? = children.first else {
      Issue.record("no button drawn")
      return
    }
    #expect(action == .deviceOpen)
    #expect(command == nil)
  }

  @Test("an unknown action, and a device action with no bind, decode to unsupported; a calendar action drops its bind")
  func buttonDecoding() throws {
    #expect(try node(#"{"kind":"button","action":"device.fly","bind":"$.p","child":{"kind":"spacer"}}"#) == .unsupported("button"))
    #expect(try node(#"{"kind":"button","action":"device.run","child":{"kind":"spacer"}}"#) == .unsupported("button"))
    let calendar = try node(#"{"kind":"button","action":"calendar.next","bind":"$.p","child":{"kind":"spacer"}}"#)
    #expect(calendar == .button(action: .calendarNext, bind: nil, child: .spacer))
  }

  @Test("a button written back is the button that was read")
  func buttonRoundTrips() throws {
    let tree = try node(#"{"kind":"button","action":"device.run","bind":"$.primary","child":{"kind":"spacer"}}"#)
    let back = try JSONDecoder.widget().decode(WidgetNode.self, from: JSONEncoder().encode(tree))
    #expect(back == tree)
  }

  @Test("a command reads from the hub's JSON: every operand, a device ref and an action ref")
  func commandWire() throws {
    let json = """
      [{"deviceId":7,"ref":{"kind":"device","deviceId":7},"action":"setSetpoint","operand":{"kind":"step","value":1},"guarded":false},
       {"deviceId":9,"ref":{"kind":"action","actionId":"alarm-away"},"action":"setMode","operand":{"kind":"text","value":"away"},"guarded":true},
       {"deviceId":7,"ref":{"kind":"device","deviceId":7},"action":"setLevel","operand":{"kind":"number","value":40.5}},
       {"deviceId":7,"ref":{"kind":"device","deviceId":7},"action":"stop"}]
      """
    let commands = try JSONDecoder().decode([WidgetCommand].self, from: Data(json.utf8))
    #expect(commands.map(\.operand) == [.step(1), .text("away"), .number(40.5), .none])
    #expect(commands.map(\.guarded) == [false, true, false, false])
    #expect(commands[1].ref == .action("alarm-away"))
    let back = try JSONDecoder().decode([WidgetCommand].self, from: JSONEncoder().encode(commands))
    #expect(back == commands)
  }

  @Test("a value the hub answers can carry a command, read through the bind path")
  func valueCarriesCommand() throws {
    let wire = """
      {"value":"on","command":{"deviceId":7,"ref":{"kind":"device","deviceId":7},"action":"turnOff","operand":{"kind":"none"},"guarded":false}}
      """
    let value = try JSONDecoder().decode(WidgetValue.self, from: Data(wire.utf8))
    #expect(value.command?.action == "turnOff")
    let source = WidgetSource(key: "main", kind: .device, deviceId: 7)
    let tree = try node(#"{"kind":"button","action":"device.run","bind":"main.command","child":{"kind":"spacer"}}"#)
    let design = WidgetDesign(id: "t", name: "T", families: [.medium], sources: [source], sizes: [.medium: tree])
    let drawn = WidgetInterpreter(design: design, data: WidgetData(values: ["main": value]), locale: locale, languages: ["en"])
      .draw(.medium)
    guard case .button(_, let command, _) = drawn else {
      Issue.record("no button")
      return
    }
    #expect(command?.deviceId == 7)
  }

  // MARK: controls leaf

  private func chip(_ id: String, _ label: String) -> WidgetControlButton {
    WidgetControlButton(
      id: id, icon: nil, label: label,
      command: WidgetCommand(deviceId: 9, ref: .device(9), action: "setMode", operand: .text(id), guarded: false))
  }

  @Test("a modes control with current 'home' draws three chips, one selected")
  func modesChips() throws {
    let modes: [WidgetControl] = [.chips([chip("away", "Away"), chip("home", "Home"), chip("night", "Night")], selected: "home")]
    let data = WidgetData(collections: ["main.items": [["controls": .controls(modes), "tone": .ink(.info)]]])
    let list = try node(#"{"kind":"list","of":"main.items","item":{"kind":"controls","bind":"$.controls","size":"s"}}"#)
    guard case .stack(_, _, _, _, let children) = draw(list, data), case .controls(let controls, _, let tone, let toneOn)? = children.first,
      case .chips(let chips)? = controls.first
    else {
      Issue.record("no controls drawn")
      return
    }
    #expect(chips.map(\.label) == ["Away", "Home", "Night"])
    #expect(chips.map(\.selected) == [false, true, false])
    #expect(tone == .role(.info))
    #expect(toneOn == .onFill(.info, muted: false))
  }

  @Test("a stepper and a button strip resolve their icons from the catalog and keep their commands")
  func stepperAndButtons() throws {
    let up = WidgetControlButton(id: "up", icon: "chevron-up", label: nil, command: kitchen)
    let minus = WidgetControlButton(id: "minus", icon: "minus", label: nil, command: kitchen)
    let plus = WidgetControlButton(id: "plus", icon: "plus", label: nil, command: kitchen)
    let controls: [WidgetControl] = [.buttons([up]), .stepper(minus: minus, value: "21.5", plus: plus)]
    let list = try node(#"{"kind":"list","of":"main.items","item":{"kind":"controls","bind":"$.controls"}}"#)
    let data = WidgetData(collections: ["main.items": [["controls": .controls(controls)]]])
    guard case .stack(_, _, _, _, let children) = draw(list, data), case .controls(let drawn, _, _, _)? = children.first else {
      Issue.record("no controls drawn")
      return
    }
    guard case .buttons(let strip) = drawn[0], case .stepper(let low, let value, let high) = drawn[1] else {
      Issue.record("wrong shapes")
      return
    }
    #expect(strip.first?.icon == "chevron-up")
    #expect(strip.first?.command == kitchen)
    #expect(value == "21.5")
    #expect(low.icon == "minus" && high.icon == "plus")
  }

  @Test("a controls leaf bound to something that is not controls draws nothing and says so")
  func controlsItCannotDraw() throws {
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent("controls-\(UUID().uuidString)", isDirectory: true)
    let store = PushKitLogStore(directory: dir, maxEntries: 50, flushInterval: 60)
    let log = PushKitLog(subsystem: "test", source: "test", store: store)
    let list = try node(#"{"kind":"list","of":"main.items","item":{"kind":"controls","bind":"$.controls"}}"#)
    let data = WidgetData(collections: ["main.items": [["controls": .text("not controls")]]])
    let drawn = WidgetInterpreter(design: design(list), data: data, locale: locale, languages: ["en"], log: log).draw(.medium)
    guard case .stack(_, _, _, _, let children) = drawn, case .controls(let controls, _, _, _)? = children.first else {
      Issue.record("no controls leaf")
      return
    }
    #expect(controls.isEmpty)
    store.flush()
    #expect(store.readLogs(source: "test").count == 1)
  }

  @Test("a wide device row (icon, name and state, spacer, controls) stays within the bounds with nothing dropped")
  func wideRowFits() throws {
    let json = """
      {"kind":"column","space":"s","children":[
       {"kind":"text","bind":"design.name"},
       {"kind":"list","of":"main.items","limit":6,"even":true,"space":"s","item":{"kind":"row","space":"m","align":"center","children":[
         {"kind":"icon","bind":"$.icon","ink":"tone"},
         {"kind":"column","grow":true,"children":[{"kind":"text","bind":"$.name"},{"kind":"text","bind":"$.stateText"}]},
         {"kind":"spacer"},
         {"kind":"controls","bind":"$.controls","showIf":"$.extended"}]}}]}
      """
    let guardState = WidgetDecodeGuard()
    let decoder = JSONDecoder()
    decoder.userInfo[.widgetGuard] = guardState
    let tree = try decoder.decode(WidgetNode.self, from: Data(json.utf8))
    #expect(guardState.refused == 0)
    var report = WidgetBoundsReport()
    _ = tree.bounded(report: &report)
    #expect(report.isEmpty)
    #expect(Self.depth(tree) <= 6)
    if case .unsupported = tree { Issue.record("the row did not decode") }
  }

  static func depth(_ tree: WidgetNode) -> Int {
    switch tree {
    case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return 1 + (children.map(depth).max() ?? 0)
    case .list(_, _, _, _, _, _, _, let item, let overflow, let empty):
      return 1 + ([item, overflow, empty].compactMap { $0 }.map(depth).max() ?? 0)
    case .gauge(_, _, _, _, let center): return 1 + (center.map(depth) ?? 0)
    case .button(_, _, let child): return 1 + depth(child)
    default: return 1
    }
  }
}
