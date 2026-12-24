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

private let kitchen = WidgetCommand(ref: .device(7), action: "turnOn", operand: .none, guarded: false)

private func fixtureStore() -> PushKitLogStore {
  let dir = FileManager.default.temporaryDirectory.appendingPathComponent("words-\(UUID().uuidString)", isDirectory: true)
  return PushKitLogStore(directory: dir, maxEntries: 50, flushInterval: 60)
}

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
    #expect(ink == .onTone(.success))
    for scheme in [PaletteScheme.light, PaletteScheme.dark] {
      let palette = scheme.palette
      #expect(PaletteRole.success.tonePair(in: palette).on == palette.successOn)
      // The chip's fill is the tone's ink: the amber, which wants the dark glyph in both schemes.
      #expect(PaletteRole.primary.tonePair(in: palette).on == palette.primaryToneOn)
      #expect(PaletteRole.primary.tonePair(in: palette).fill == palette.primary)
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
      #expect(ink == .onTone(.warning))
    }
  }

  /// The chip is filled with the accent itself, so its label is the ink made for that fill, not the one of the app's buttons.
  @Test("a selected chip with no tone of its own is readable on the accent, in both schemes")
  func selectedChipOnTheAccent() throws {
    let modes: [WidgetControl] = [.chips([chip("home", "Home")], selected: "home")]
    let data = WidgetData(collections: ["main.items": [["controls": .controls(modes)]]])
    let list = try node(#"{"kind":"list","of":"main.items","item":{"kind":"controls","bind":"$.controls","size":"s"}}"#)
    guard case .stack(_, _, _, _, let children) = draw(list, data), case .controls(_, _, let tone, let toneOn)? = children.first else {
      Issue.record("no controls drawn")
      return
    }
    guard case .role(let fill) = tone, case .onTone(let on) = toneOn else {
      Issue.record("the chip is not a tone pair: \(tone) \(toneOn)")
      return
    }
    #expect(fill == .primary && on == .primary)
    for scheme in [PaletteScheme.light, PaletteScheme.dark] {
      let palette = scheme.palette
      #expect(contrast(fill.color(in: palette), on.tonePair(in: palette).on) >= 4.5)
    }
  }

  /// WCAG contrast of two opaque colours.
  private func contrast(_ first: PaletteColor, _ second: PaletteColor) -> Double {
    let levels = [first, second].map { color -> Double in
      let linear = [color.red, color.green, color.blue].map { $0 <= 0.04045 ? $0 / 12.92 : pow(($0 + 0.055) / 1.055, 2.4) }
      return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
    }.sorted()
    return (levels[1] + 0.05) / (levels[0] + 0.05)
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
      [{"ref":{"kind":"device","deviceId":7},"action":"setSetpoint","operand":{"kind":"step","value":1},"guarded":false},
       {"ref":{"kind":"action","actionId":"alarm-away"},"action":"setMode","operand":{"kind":"text","value":"away"},"guarded":true},
       {"ref":{"kind":"device","deviceId":7},"action":"setLevel","operand":{"kind":"number","value":40.5}},
       {"ref":{"kind":"device","deviceId":7},"action":"stop"}]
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
      {"value":"on","command":{"ref":{"kind":"device","deviceId":7},"action":"turnOff","operand":{"kind":"none"},"guarded":false}}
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
    #expect(command?.ref == .device(7))
  }

  @Test("a value with a malformed command (unknown ref kind) keeps its reading and drops the command")
  func malformedCommandKeepsReading() throws {
    let wire = """
      {"value":"on","command":{"ref":{"kind":"bogus","deviceId":7},"action":"turnOff"}}
      """
    let value = try JSONDecoder().decode(WidgetValue.self, from: Data(wire.utf8))
    #expect(value.value == .text("on"))
    #expect(value.command == nil)
  }

  @Test("a device.open bound to an action ref is refused: inert, logged once however often it is drawn")
  func openWithActionRefIsRefused() throws {
    let store = fixtureStore()
    let log = PushKitLog(subsystem: "test", source: "test", store: store)
    let alarm = WidgetCommand(ref: .action("alarm-away"), action: "setMode", operand: .text("away"), guarded: true)
    let tree = try node(
      #"{"kind":"list","of":"main.items","item":{"kind":"button","action":"device.open","bind":"$.primary","child":{"kind":"spacer"}}}"#)
    let data = WidgetData(collections: ["main.items": [["primary": .command(alarm)]]])
    let id = "open-\(UUID().uuidString)"
    let design = WidgetDesign(id: id, name: "T", families: [.medium], sources: [], sizes: [.medium: tree])
    for _ in 0..<3 {
      let drawn = WidgetInterpreter(design: design, data: data, locale: locale, languages: ["en"], log: log).draw(.medium)
      guard case .stack(_, _, _, _, let children) = drawn, case .button(_, let command, _)? = children.first else {
        Issue.record("no button")
        return
      }
      #expect(command == nil)
    }
    store.flush()
    #expect(store.readLogs(source: "test").count == 1)
  }

  // MARK: showIf on the root, once-only notices

  @Test("a root whose showIf flag is not true draws nothing")
  func rootShowIf() throws {
    let tree = try node(#"{"kind":"column","showIf":"design.lit","children":[{"kind":"text","text":"hello"}]}"#)
    guard case .stack(_, _, _, _, let children) = draw(tree, WidgetData()) else {
      Issue.record("not a stack")
      return
    }
    #expect(children.isEmpty)
    // The same root with the flag true (a lit design) draws its children.
    let lit = WidgetDesign(
      id: "t", name: "T", families: [.medium], sources: [], sizes: [.medium: tree], style: WidgetStyle(colorRole: "warning"))
    guard case .stack(_, _, _, _, let shown) = WidgetInterpreter(design: lit, data: WidgetData(), locale: locale, languages: ["en"])
      .draw(.medium)
    else {
      Issue.record("not a stack")
      return
    }
    #expect(texts(.stack(axis: .column, space: .none, align: .start, box: DrawBox(), children: shown)) == ["hello"])
  }

  @Test("a device button with no command is noted once per design id and action")
  func unboundButtonNoticeOnce() {
    let store = fixtureStore()
    let log = PushKitLog(subsystem: "test", source: "test", store: store)
    let id = "unbound-\(UUID().uuidString)"
    for _ in 0..<5 { WidgetNotices.deviceButtonUnbound(designId: id, action: .deviceRun, log: log) }
    WidgetNotices.deviceButtonUnbound(designId: id, action: .deviceOpen, log: log)
    store.flush()
    #expect(store.readLogs(source: "test").count == 2)
  }

  @Test("a design cut to the bounds warns once per design id and size class, however often it is read")
  func boundsWarningOncePerDesign() {
    let store = fixtureStore()
    let log = PushKitLog(subsystem: "test", source: "test", store: store)
    var node = WidgetNode.text(text: "leaf", bind: nil, style: WidgetTextStyle())
    for _ in 1..<10 { node = .stack(axis: .column, space: .none, align: .start, box: WidgetBox(), children: [node]) }
    let id = "cut-\(UUID().uuidString)"
    for _ in 0..<3 { _ = WidgetDesign(id: id, name: "T", families: [.small], sources: [], sizes: [.small: node], log: log) }
    store.flush()
    #expect(store.readLogs(source: "test").count == 1)
  }

  // MARK: controls Codable

  @Test("controls survive a round trip, each shape")
  func controlsRoundTrip() throws {
    let a = WidgetControlButton(id: "up", icon: "chevron-up", label: nil, command: kitchen)
    let b = WidgetControlButton(id: "home", icon: nil, label: "Home", command: nil)
    let controls: [WidgetControl] = [
      .buttons([a]), .stepper(minus: a, value: "21.5", plus: a), .chips([b], selected: "home"), .chips([b], selected: nil),
    ]
    let list = WidgetControlList(controls: controls)
    let back = try JSONDecoder().decode(WidgetControlList.self, from: JSONEncoder().encode(list))
    #expect(back.controls == controls)
  }

  @Test("the hub's controls JSON reads: buttons, stepper and chips, with their commands")
  func controlsWire() throws {
    let json = """
      [{"kind":"buttons","buttons":[{"id":"up","icon":"chevron-up","command":{"ref":{"kind":"device","deviceId":3},"action":"setPosition","operand":{"kind":"number","value":100}}}]},
       {"kind":"stepper","minus":{"id":"m","icon":"minus"},"value":"21.5","plus":{"id":"p","icon":"plus"}},
       {"kind":"chips","chips":[{"id":"home","label":"Home"}],"selected":"home"}]
      """
    let list = try JSONDecoder().decode(WidgetControlList.self, from: Data(json.utf8))
    #expect(list.controls.count == 3)
    guard case .buttons(let buttons) = list.controls[0] else {
      Issue.record("not buttons")
      return
    }
    #expect(buttons.first?.command?.operand == .number(100))
  }

  @Test("an unknown control kind, or an unreadable item, drops that control and keeps the others")
  func controlsAreLenient() throws {
    let json = """
      [{"kind":"slider","value":3},
       {"kind":"buttons","buttons":[{"label":"no id"}]},
       {"kind":"stepper","minus":{"id":"m"},"plus":{"id":"p"}},
       {"kind":"chips","chips":[{"id":"home","label":"Home"}],"selected":"home"}]
      """
    let list = try JSONDecoder().decode(WidgetControlList.self, from: Data(json.utf8))
    #expect(list.controls == [.chips([WidgetControlButton(id: "home", icon: nil, label: "Home", command: nil)], selected: "home")])
  }

  // MARK: controls leaf

  private func chip(_ id: String, _ label: String) -> WidgetControlButton {
    WidgetControlButton(
      id: id, icon: nil, label: label,
      command: WidgetCommand(ref: .device(9), action: "setMode", operand: .text(id), guarded: false))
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
    #expect(toneOn == .onTone(.info))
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

  @Test("a hub slider whose value nobody read is not drawn; its siblings and a read slider are")
  func unreadSliderIsOmitted() throws {
    let command = WidgetCommand(ref: .device(101), action: "setLevel", operand: .none, guarded: false)
    let slider = WidgetControl.slider(valueBind: "$.level", min: 0, max: 100, step: 1, buttonStep: nil, unit: "%", command: command)
    let up = WidgetControlButton(id: "up", icon: "chevron-up", label: nil, command: command)
    let list = try node(#"{"kind":"list","of":"main.items","item":{"kind":"controls","bind":"$.controls"}}"#)
    func strip(_ item: WidgetItem, _ controls: [WidgetControl]) -> [DrawControl]? {
      var item = item
      item["controls"] = .controls(controls)
      guard case .stack(_, _, _, _, let children) = draw(list, WidgetData(collections: ["main.items": [item]])),
        case .controls(let drawn, _, _, _)? = children.first
      else { return nil }
      return drawn
    }
    #expect(strip([:], [slider]) == [], "a design whose only control is the unread slider still draws, with nothing in it")
    #expect(strip([:], [.buttons([up]), slider]).map(\.count) == 1, "the buttons stay")
    let read = strip(["level": .number(40)], [slider])
    guard case .stepper(_, let value, _)? = read?.first else { Issue.record("a read slider is a stepper"); return }
    #expect(value == "40 %")
  }

  @Test("a controls leaf bound to something that is not controls draws nothing and says so")
  func controlsItCannotDraw() throws {
    let store = fixtureStore()
    let log = PushKitLog(subsystem: "test", source: "test", store: store)
    let list = try node(#"{"kind":"list","of":"main.items","item":{"kind":"controls","bind":"$.controls"}}"#)
    let data = WidgetData(collections: ["main.items": [["controls": .text("not controls")]]])
    let unique = WidgetDesign(
      id: "controls-\(UUID().uuidString)", name: "T", families: [.medium], sources: [], sizes: [.medium: list])
    var drawn = WidgetInterpreter(design: unique, data: data, locale: locale, languages: ["en"], log: log).draw(.medium)
    // Drawn again (every widget refresh resolves the tree again), the same refusal is not written twice.
    drawn = WidgetInterpreter(design: unique, data: data, locale: locale, languages: ["en"], log: log).draw(.medium)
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
    case .gauge(_, _, _, _, let center, _, _): return 1 + (center.map(depth) ?? 0)
    case .button(_, _, let child): return 1 + depth(child)
    default: return 1
    }
  }
}
