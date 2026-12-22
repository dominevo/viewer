import Foundation
import Testing

@testable import PushKitCore

// How a LEVEL design (renderer version 2, planning#1417) is read: the hub's projector output decodes whole, the row size
// class exists, a node's `priority` / `keep` / `slot` are kept with the schema's strictness, and the controls carry their
// value binds. The fixtures are the projector's own output (`Tests/Fixtures/levels`), never hand-imagined.

/// The decoded fixture of one device: the design, and the command and control maps the same hub answer carries.
struct LevelFixture {
  let design: WidgetDesign
  let commands: [String: WidgetCommand]
  let controls: [String: WidgetControl]
  let tile: Any

  static func load(_ name: String, file: StaticString = #filePath) throws -> LevelFixture {
    let url = URL(fileURLWithPath: "\(file)").deletingLastPathComponent().appendingPathComponent("Fixtures/levels/\(name).json")
    let data = try Data(contentsOf: url)
    let root = try #require(try JSONSerialization.jsonObject(with: data) as? [String: Any])
    func part(_ key: String) throws -> Data { try JSONSerialization.data(withJSONObject: try #require(root[key])) }
    let decoder = JSONDecoder.widget()
    return LevelFixture(
      design: try decoder.decode(WidgetDesign.self, from: try part("design")),
      commands: try JSONDecoder().decode([String: WidgetCommand].self, from: try part("commands")),
      controls: try JSONDecoder().decode([String: WidgetControl].self, from: try part("controls")),
      tile: try #require(root["tile"]))
  }
}

@Suite("Widget level decoding")
struct WidgetLevelDecodeTests {
  private func design(_ tree: String, size: String = "row") throws -> WidgetDesign {
    let json = #"{"version":2,"id":"d","name":"Desk light","families":["row"],"sources":[],"sizes":{"\#(size)":\#(tree)}}"#
    return try JSONDecoder.widget().decode(WidgetDesign.self, from: Data(json.utf8))
  }

  @Test("every projector fixture decodes with a tree for each of its four sizes")
  func fixturesDecode() throws {
    for name in ["light", "cover", "plug", "lock", "sensor", "climate", "station"] {
      let fixture = try LevelFixture.load(name)
      #expect(fixture.design.families == [.s, .m, .l, .row], "\(name)")
      for size in [WidgetSizeClass.s, .m, .l, .row] {
        guard let tree = fixture.design.tree(for: size) else {
          Issue.record("\(name) has no \(size.rawValue) tree")
          continue
        }
        if case .unsupported = tree { Issue.record("\(name) \(size.rawValue) is a notice") }
      }
    }
  }

  @Test("the level-only text sizes are not a design's to send")
  func levelOnlySizesAreRefused() throws {
    #expect(throws: DecodingError.self) { try JSONDecoder().decode(WidgetSize.self, from: Data(#""title""#.utf8)) }
    #expect(try JSONDecoder().decode(WidgetSize.self, from: Data(#""xl""#.utf8)) == .xl)
  }

  @Test("the row size class is its own tree and has no generic twin")
  func rowSizeClass() throws {
    #expect(WidgetSizeClass.row.lookup == [.row])
    #expect(WidgetSizeClass.row.isAccessory == false)
    let fixture = try LevelFixture.load("light")
    #expect(fixture.design.tree(for: .row) != nil)
  }

  @Test("priority, keep and slot are read off the node")
  func nodeMeta() throws {
    let tree = #"{"kind":"row","children":[{"kind":"text","text":"a","slot":"name","keep":true},{"kind":"text","text":"b","priority":3}]}"#
    guard case .stack(_, _, _, _, let children)? = try design(tree).tree(for: .row) else { throw Failure.shape }
    #expect(children[0].meta == WidgetNodeMeta(priority: nil, keep: true, slot: .name))
    #expect(children[1].meta == WidgetNodeMeta(priority: 3, keep: false, slot: nil))
    #expect(children[1].untagged == .text(text: "b", bind: nil, style: WidgetTextStyle()))
  }

  @Test("a null priority or slot says nothing: the node is read, not the notice")
  func nullMetaIsAbsent() throws {
    let tree = #"{"kind":"row","children":[{"kind":"text","text":"a","priority":null},{"kind":"text","text":"b","slot":null,"priority":2}]}"#
    guard case .stack(_, _, _, _, let children)? = try design(tree).tree(for: .row) else { throw Failure.shape }
    #expect(children[0].meta == WidgetNodeMeta(priority: nil, keep: false, slot: nil))
    #expect(children[1].meta == WidgetNodeMeta(priority: 2, keep: false, slot: nil))
    #expect(children[0].untagged == .text(text: "a", bind: nil, style: WidgetTextStyle()))
  }

  @Test("a node with both priority and keep, a priority out of 0...255 or an unknown slot is the notice")
  func strictMeta() throws {
    for bad in [
      #"{"kind":"text","text":"a","priority":1,"keep":true}"#, #"{"kind":"text","text":"a","priority":256}"#,
      #"{"kind":"text","text":"a","priority":-1}"#, #"{"kind":"text","text":"a","slot":"banner"}"#,
    ] {
      let tree = try #require(try design(bad).tree(for: .row))
      #expect(tree == .unsupported("meta"), "\(bad)")
    }
  }

  @Test("a tagged tree is the tree that was read when written back")
  func metaRoundTrips() throws {
    let fixture = try LevelFixture.load("station")
    let again = try JSONDecoder.widget().decode(WidgetDesign.self, from: try JSONEncoder().encode(fixture.design))
    #expect(again.sizes == fixture.design.sizes)
  }

  @Test("tagging adds no node to the budget")
  func metaCostsNoNode() throws {
    let fixture = try LevelFixture.load("station")
    let plain = try #require(fixture.design.tree(for: .l))
    #expect(plain.count == plain.untagged.count)
  }

  @Test("a slider reads its value bind, chips and buttons their selected bind")
  func controlBinds() throws {
    let climate = try LevelFixture.load("climate")
    guard case .slider(let bind, let min, let max, let step, let buttonStep, let unit, let command)? = climate.controls["extra.setpoint"] else { throw Failure.shape }
    #expect(bind == "tile.secondary.setpoint.value")
    #expect([min, max, step] == [10, 30, 0.5])
    #expect(buttonStep == nil)
    #expect(unit == "°C")
    #expect(command.action == "setSetpoint")
    guard case .chips(let chips, _, let selectedBind)? = climate.controls["extra.modes"] else { throw Failure.shape }
    #expect(chips.map(\.id) == ["heat", "cool", "auto"])
    #expect(selectedBind == "tile.secondary.modes.current")
  }

  @Test("a slider with no value bind decodes, and the strip reads it as a placeholder")
  func sliderWithoutBind() throws {
    let json = #"{"kind":"slider","min":0,"max":100,"step":1,"unit":"%","command":{"ref":{"kind":"device","deviceId":101},"action":"setLevel"}}"#
    guard case .slider(let bind, _, _, _, _, _, _) = try JSONDecoder().decode(WidgetControl.self, from: Data(json.utf8)) else { throw Failure.shape }
    #expect(bind == nil)
  }

  @Test("a slider's button step is its own number, absent when the hub sends none")
  func sliderButtonStep() throws {
    let json = #"{"kind":"slider","valueBind":"tile.secondary.level.value","min":0,"max":100,"step":1,"buttonStep":10,"unit":"%","command":{"ref":{"kind":"device","deviceId":101},"action":"setLevel"}}"#
    guard case .slider(_, _, _, let step, let buttonStep, _, _) = try JSONDecoder().decode(WidgetControl.self, from: Data(json.utf8)) else { throw Failure.shape }
    #expect(step == 1)
    #expect(buttonStep == 10)
  }

  @Test("a command keeps the confirmation the hub names, a word this build does not know included")
  func commandConfirm() throws {
    let json = #"{"ref":{"kind":"device","deviceId":103},"action":"device.open","confirm":"unlock"}"#
    let command = try JSONDecoder().decode(WidgetCommand.self, from: Data(json.utf8))
    #expect(command.confirm == "unlock")
    #expect(try JSONDecoder().decode(WidgetCommand.self, from: try JSONEncoder().encode(command)) == command)
  }

  @Test("the renderer this build is accepts a design that asks for it and refuses one that asks for more")
  func rendererVersion() throws {
    #expect(WidgetDesign.rendererVersion == 2)
    func list(_ minRenderer: Int) -> WidgetDesignList? {
      let json = #"{"designs":[{"version":2,"id":"d","name":"D","families":["s"],"sources":[],"minRenderer":\#(minRenderer),"sizes":{"s":{"kind":"text","text":"x"}}}]}"#
      return WidgetDesignList.decode(Data(json.utf8))
    }
    #expect(list(2)?.designs.first?.tree(for: .s) != nil)
    #expect(list(3)?.designs.first?.tree(for: .s) == nil)
  }

  enum Failure: Error { case shape }
}
