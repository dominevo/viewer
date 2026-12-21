import Foundation
import Testing

@testable import PushKitCore

// The three Devices widgets as presets of the widget engine (planning#1399, phase 3): one document per kind and density,
// every size class a tree, nothing refused while decoding and nothing dropped by the bounds. What is asserted about the
// layout is what the interpreter draws from items shaped like the ones `WidgetTileItems` writes.

private let locale = Locale(identifier: "en_US")
private let en = ["en"]

private func presetURL(_ name: String, file: StaticString = #filePath) -> URL {
  URL(fileURLWithPath: "\(file)").deletingLastPathComponent().appendingPathComponent("Fixtures/presets/\(name).json")
}

private func fixtureOptions(_ density: DevicesDensity, title: String = "Home", devices: Int = 16) -> WidgetDevicesOptions {
  WidgetDevicesOptions(title: title, deviceIds: Array(1...devices), density: density)
}

private func decode(_ json: String) throws -> (WidgetDesign, WidgetDecodeGuard) {
  let state = WidgetDecodeGuard()
  let decoder = JSONDecoder()
  decoder.userInfo[.widgetGuard] = state
  return (try decoder.decode(WidgetDesign.self, from: Data(json.utf8)), state)
}

private func flat(_ draw: WidgetDraw) -> [WidgetDraw] {
  switch draw {
  case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return [draw] + children.flatMap(flat)
  case .slot(_, let child): return flat(child)
  case .gauge(_, _, _, _, let center): return [draw] + (center.map(flat) ?? [])
  case .button(_, _, let child): return [draw] + flat(child)
  default: return [draw]
  }
}

private func isNotice(_ draw: WidgetDraw) -> Bool { if case .notice = draw { return true } else { return false } }

private let kitchenCommand = WidgetCommand(ref: .device(1), action: "turnOff", operand: .none, guarded: false)

/// `count` items shaped as `WidgetTileItems` writes them: the Kitchen light with a stepper, one name per index.
private func items(_ count: Int, remote: Bool = false) -> [WidgetItem] {
  (1...count).map { index in
    let step = WidgetControlButton(id: "level.plus", icon: "plus", label: nil, command: kitchenCommand)
    return [
      "name": .text(index == 1 ? "Kitchen" : "Device \(index)"), "stateText": .text("On"), "icon": .text("lightbulb"),
      "tone": .ink(.warning), "controls": .controls([.stepper(minus: step, value: "60%", plus: step)]),
      "primary": .command(kitchenCommand), "extended": .flag(true), "guarded": .flag(false), "runnable": .flag(true),
      "remote": .flag(remote), "remoteTarget": .command(WidgetCommand(ref: .device(index), action: "remote.open")),
      "remoteLabel": .text("Remote"),
    ]
  }
}

private func draw(_ design: WidgetDesign, _ size: WidgetSizeClass, devices: Int, remote: Bool = false) -> WidgetDraw {
  let data = WidgetData(records: ["hint": ["empty": .text("Choose devices")]], collections: ["d.items": items(devices, remote: remote)])
  return WidgetInterpreter(design: design, data: data, locale: locale, languages: en).draw(size)
}

/// The cells a preset drew: one icon is drawn per device.
private func cells(_ draw: WidgetDraw) -> Int { flat(draw).filter { if case .icon = $0 { return true } else { return false } }.count }

private func sizes(_ kind: DevicesWidgetKind) -> [WidgetSizeClass] {
  kind == .single ? [.small, .medium, .large] : [.medium, .large]
}

@Suite("Devices presets")
struct WidgetDevicesPresetTests {
  @Test("every kind and density decodes with 0 refused and 0 dropped, and draws no notice at any size", arguments: DevicesWidgetKind.allCases)
  func everyKindEverySize(kind: DevicesWidgetKind) throws {
    for density in [DevicesDensity.compact, .extended] {
      let (design, state) = try decode(WidgetDevicesPresets.document(kind: kind, options: fixtureOptions(density)))
      #expect(state.refused == 0, "\(kind) \(density) is past the bounds while decoding")
      #expect(design.families == sizes(kind), "\(kind) \(density) offers the wrong families")
      for size in sizes(kind) {
        let tree = try #require(design.tree(for: size), "\(kind) \(density) has no tree for \(size)")
        var report = WidgetBoundsReport()
        _ = tree.bounded(report: &report)
        #expect(report.isEmpty, "\(kind) \(density) \(size) drops nodes: \(report)")
        #expect(tree.count <= WidgetBounds.maxNodes)
        #expect(!flat(draw(design, size, devices: 16)).contains(where: isNotice), "\(kind) \(density) \(size) draws a notice")
      }
    }
  }

  @Test("how many devices each size shows", arguments: [
    (DevicesWidgetKind.single, WidgetSizeClass.small, DevicesDensity.extended, 8, 1),
    (.single, .medium, .extended, 8, 1),
    (.single, .small, .compact, 8, 1),
    (.grid, .medium, .extended, 8, 2),
    (.grid, .large, .extended, 6, 6),
    (.grid, .large, .extended, 8, 8),
    (.grid, .medium, .compact, 16, 8),
    (.grid, .large, .compact, 16, 16),
    (.list, .medium, .extended, 8, 2),
    (.list, .large, .extended, 8, 6),
    (.list, .medium, .compact, 8, 2),
    (.list, .large, .compact, 8, 6),
  ])
  func shown(kind: DevicesWidgetKind, size: WidgetSizeClass, density: DevicesDensity, picked: Int, expected: Int) throws {
    let options = fixtureOptions(density, devices: picked)
    let (design, _) = try decode(WidgetDevicesPresets.document(kind: kind, options: options))
    #expect(cells(draw(design, size, devices: 16)) == expected)
  }

  @Test("the grid is two columns when it carries controls and four when it is compact")
  func gridColumns() throws {
    for (density, size, columns) in [(DevicesDensity.extended, WidgetSizeClass.large, 2), (.compact, .large, 4), (.compact, .medium, 4)] {
      let (design, _) = try decode(WidgetDevicesPresets.document(kind: .grid, options: fixtureOptions(density)))
      let drawn = draw(design, size, devices: 16)
      let grid = flat(drawn).first { if case .grid = $0 { return true } else { return false } }
      guard case .grid(let cols, _, let box, _)? = grid else {
        Issue.record("the grid draws no grid")
        return
      }
      #expect(cols == columns)
      #expect(box.even)
    }
  }

  @Test("the accent inks the title but never tints the widget: the default background is the system one")
  func neutralBackground() throws {
    for kind in DevicesWidgetKind.allCases {
      let (design, _) = try decode(WidgetDevicesPresets.document(kind: kind, options: fixtureOptions(.extended)))
      let data = WidgetData(records: [:], collections: ["d.items": items(4)])
      let interpreter = WidgetInterpreter(design: design, data: data, locale: locale, languages: en)
      #expect(!interpreter.tintsContainer, "\(kind) tints its container")
      #expect(interpreter.backdropFill(in: PaletteScheme.light.palette, size: sizes(kind)[0]) == nil)
    }
  }

  @Test("an extended grid cell keeps its head and controls together: nothing in it stretches")
  func controlsTogether() throws {
    let (grid, _) = try decode(WidgetDevicesPresets.document(kind: .grid, options: fixtureOptions(.extended)))
    for size in [WidgetSizeClass.medium, .large] {
      let cell = flat(draw(grid, size, devices: 4)).compactMap { node -> [WidgetDraw]? in
        if case .stack(.column, _, _, let box, let children) = node, box.stretch, children.contains(where: {
          if case .controls = $0 { return true } else { return false }
        }) { return children }
        return nil
      }.first
      let kinds = try #require(cell).map { node -> String in
        switch node {
        case .spacer: return "spacer"
        case .controls: return "controls"
        default: return "head"
        }
      }
      #expect(kinds == ["head", "controls"], "\(size)")
    }
  }

  @Test("an even list is sized by its slot capacity, not by the devices it holds", arguments: [1, 4, 6])
  func slotCapacity(devices: Int) throws {
    let (grid, _) = try decode(WidgetDevicesPresets.document(kind: .grid, options: fixtureOptions(.extended, devices: 8)))
    let drawn = draw(grid, .large, devices: devices)
    guard case .grid(let cols, _, let box, let children)? = flat(drawn).first(where: { if case .grid = $0 { return true } else { return false } })
    else {
      Issue.record("the grid draws no grid")
      return
    }
    #expect(children.count == devices)
    #expect(box.slots == 8)
    #expect(DrawBox.slotRows(slots: try #require(box.slots), cols: cols) == 4)
  }

  @Test("the list rows are slots too: 3 devices in a large list still divide the height by 6")
  func listSlots() throws {
    let (list, _) = try decode(WidgetDevicesPresets.document(kind: .list, options: fixtureOptions(.extended)))
    let drawn = draw(list, .large, devices: 3)
    guard case .stack(_, _, _, let box, let children)? = flat(drawn).first(where: {
      if case .stack(_, _, _, let box, _) = $0 { return box.even } else { return false }
    }) else {
      Issue.record("the list draws no even stack")
      return
    }
    #expect(children.count == 3)
    #expect(box.slots == 6)
  }

  @Test("slot rows round up: 6 slots in 2 columns are 3 rows, 5 are 3 too, 1 column is one row per slot")
  func slotRows() {
    #expect(DrawBox.slotRows(slots: 6, cols: 2) == 3)
    #expect(DrawBox.slotRows(slots: 5, cols: 2) == 3)
    #expect(DrawBox.slotRows(slots: 6, cols: 1) == 6)
    #expect(DrawBox.slotRows(slots: 16, cols: 4) == 4)
  }

  @Test("Extended draws the controls strip, Compact never does")
  func controlsOnlyWhenExtended() throws {
    for kind in DevicesWidgetKind.allCases {
      for (density, has) in [(DevicesDensity.extended, true), (.compact, false)] {
        let (design, _) = try decode(WidgetDevicesPresets.document(kind: kind, options: fixtureOptions(density)))
        let drawn = flat(draw(design, sizes(kind)[0], devices: 8))
        #expect(drawn.contains { if case .controls = $0 { return true } else { return false } } == has, "\(kind) \(density)")
      }
    }
  }

  @Test("a cell runs the device's primary action when tapped")
  func tapRunsThePrimary() throws {
    for kind in DevicesWidgetKind.allCases {
      let (design, _) = try decode(WidgetDevicesPresets.document(kind: kind, options: fixtureOptions(.compact)))
      let buttons = flat(draw(design, sizes(kind)[0], devices: 4)).compactMap { node -> WidgetCommand? in
        if case .button(.deviceRun, let command, _) = node { return command } else { return nil }
      }
      #expect(!buttons.isEmpty && buttons.allSatisfy { $0 == kitchenCommand }, "\(kind)")
    }
  }

  @Test("a device whose tile offers a remote draws a Remote button that opens its remote; one without draws none")
  func remoteButton() throws {
    for kind in DevicesWidgetKind.allCases {
      for density in DevicesDensity.allCases {
        let (design, _) = try decode(WidgetDevicesPresets.document(kind: kind, options: fixtureOptions(density)))
        for size in sizes(kind) {
          func remotes(_ remote: Bool) -> [WidgetCommand] {
            flat(draw(design, size, devices: 4, remote: remote)).compactMap { node -> WidgetCommand? in
              if case .button(.deviceRemote, let command, _) = node { return command } else { return nil }
            }
          }
          let drawn = remotes(true)
          #expect(!drawn.isEmpty, "\(kind) \(density) \(size) draws no Remote button")
          #expect(drawn.allSatisfy { if case .device = $0.ref { return true } else { return false } }, "\(kind) \(density) \(size)")
          #expect(remotes(false).isEmpty, "\(kind) \(density) \(size) draws a Remote button for a device with no remote")
        }
      }
    }
  }

  @Test("the Remote button's glyph is in the native catalogue")
  func remoteGlyphExists() {
    #expect(CatalogIcons.paths[WidgetDevicesPresets.remoteGlyph] != nil)
  }

  @Test("an empty title leaves out the header; a title is drawn")
  func titleHeader() throws {
    for kind in DevicesWidgetKind.allCases {
      let titled = try decode(WidgetDevicesPresets.document(kind: kind, options: fixtureOptions(.extended, title: "Home"))).0
      let untitled = try decode(WidgetDevicesPresets.document(kind: kind, options: fixtureOptions(.extended, title: ""))).0
      #expect(WidgetDevicesPresets.document(kind: kind, options: fixtureOptions(.extended, title: "")).contains("design.name") == false)
      let size = sizes(kind)[1]
      func headers(_ design: WidgetDesign) -> Int {
        flat(draw(design, size, devices: 4)).filter { if case .text("Home", _, _, _, _, _) = $0 { return true } else { return false } }.count
      }
      #expect(headers(titled) == 1, "\(kind)")
      #expect(headers(untitled) == 0, "\(kind)")
    }
  }

  @Test("no devices picked draws the hint, with nothing else")
  func noDevices() throws {
    for kind in DevicesWidgetKind.allCases {
      let (design, _) = try decode(WidgetDevicesPresets.document(kind: kind, options: fixtureOptions(.extended, devices: 1)))
      let data = WidgetData(records: ["hint": ["empty": .text("Choose devices")]], collections: ["d.items": []])
      let drawn = WidgetInterpreter(design: design, data: data, locale: locale, languages: en).draw(sizes(kind)[0])
      let words = flat(drawn).compactMap { if case .text(let value, _, _, _, _, _) = $0 { return value } else { return nil } }
      #expect(words.contains("Choose devices"), "\(kind)")
      #expect(cells(drawn) == 0)
    }
  }

  @Test("the accent is the design's accent role, and the source reads exactly the picked devices")
  func accentAndSource() throws {
    let options = WidgetDevicesOptions(title: "Home", deviceIds: [4, 9], density: .extended, accent: .success)
    let design = WidgetDevicesPresets.design(kind: .grid, options: options)
    #expect(design.style.colorRole == "success")
    #expect(design.name == "Home")
    let source = try #require(design.sources.first)
    #expect(source.kind == .deviceTiles)
    #expect(source.deviceIds == [4, 9])
  }

  @Test("the fixture files are the documents the presets write", arguments: DevicesWidgetKind.allCases)
  func fixturesMatch(kind: DevicesWidgetKind) throws {
    for density in [DevicesDensity.compact, .extended] {
      let name = "devices-\(kind.rawValue)-\(density.rawValue)"
      let written = try JSONSerialization.jsonObject(with: Data(WidgetDevicesPresets.document(kind: kind, options: fixtureOptions(density)).utf8))
      let stored = try JSONSerialization.jsonObject(with: Data(contentsOf: presetURL(name)))
      #expect(NSDictionary(dictionary: written as? [String: Any] ?? [:]).isEqual(to: stored as? [String: Any] ?? [:]), "\(name) drifted from the preset")
    }
  }
}
