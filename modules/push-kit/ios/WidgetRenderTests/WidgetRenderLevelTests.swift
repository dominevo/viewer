import Foundation
import SwiftUI
import Testing

@testable import PushKitCore
@testable import WatchCore
@testable import WidgetViews

// The level cells (planning#1417) through the real interpreter and the real host view, on the hub projector's own output.
// Written to `WIDGET_RENDER_OUT/levels`: each cell alone, and the mixed large grid (a wide strip over two-column rows).

private let en = Locale(identifier: "en_US")

/// A widget frame of an iPhone and the grids the mockups put in it (planning#1417). The 390 pt phone (338 x 354 Large, 338 x 158
/// Medium) is the approved one; the 375 pt and the Pro Max frames bracket the supported range.
struct LevelFrame {
  let name: String
  let large: CGSize
  let medium: CGSize

  static let phone390 = LevelFrame(name: "390", large: CGSize(width: 338, height: 354), medium: CGSize(width: 338, height: 158))
  static let phone375 = LevelFrame(name: "375", large: CGSize(width: 321, height: 324), medium: CGSize(width: 321, height: 148))
  static let proMax = LevelFrame(name: "430", large: CGSize(width: 364, height: 382), medium: CGSize(width: 364, height: 170))
  static let all = [phone390, phone375, proMax]

  var largeExtended: LevelGrid { LevelGrid(width: large.width, height: large.height, columns: 2, rows: 4) }
  var largeCompact: LevelGrid { LevelGrid(width: large.width, height: large.height, columns: 4, rows: 4) }
  var mediumCompact: LevelGrid { LevelGrid(width: medium.width, height: medium.height, columns: 4, rows: 2) }
  var mediumExtended: LevelGrid { LevelGrid(width: medium.width, height: medium.height, columns: 2, rows: 1) }
}

func levelDevice(
  _ name: String, values: [String: WidgetValue] = [:], label: String? = nil, tile edit: ((inout [String: Any]) -> Void)? = nil
) throws -> LevelDevice {
  let url = URL(fileURLWithPath: "\(#filePath)").deletingLastPathComponent().deletingLastPathComponent()
    .appendingPathComponent("Tests/Fixtures/levels/\(name).json")
  var root = try #require(try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
  if let edit, var tile = root["tile"] as? [String: Any] {
    edit(&tile)
    root["tile"] = tile
  }
  func part(_ key: String) throws -> Data { try JSONSerialization.data(withJSONObject: try #require(root[key])) }
  return LevelDevice(
    design: try JSONDecoder.widget().decode(WidgetDesign.self, from: part("design")),
    tile: try #require(WatchTilesWire.decodeTile(root["tile"])), values: values,
    commands: try JSONDecoder().decode([String: WidgetCommand].self, from: part("commands")),
    controls: try JSONDecoder().decode([String: WidgetControl].self, from: part("controls")), label: label)
}

private func number(_ value: Double, _ unit: String, _ precision: Int = 0) -> WidgetValue {
  WidgetValue(value: .number(value), display: WidgetValueDisplay(unit: unit, precision: precision))
}

let levelStationValues: [String: WidgetValue] = [
  "windSpeed": number(0, " m/s", 1), "windGust": number(0, " m/s", 1), "rainRate": number(0, " mm", 1), "rainDaily": number(0, " mm", 1),
  "pressure": number(989, " hPa"), "stationHumidity": number(91, "%"), "uv": number(0, ""), "solarRadiation": number(0, " W/m²"),
]


func levelDevices() throws -> [String: LevelDevice] {
  var out: [String: LevelDevice] = [:]
  for name in ["light", "plug", "lock", "cover", "sensor", "climate"] { out[name] = try levelDevice(name) }
  out["station"] = try levelDevice("station", values: levelStationValues)
  return out
}

/// One cell of a grid: what it is, how many columns it spans.
struct LevelPlacement {
  let device: String
  let cell: LevelCell
  let span: Int
}

/// The Medium extended widget with two Small tiles instead of the wide cell.
func smallPair() -> [LevelPlacement] { ["light", "cover"].map { LevelPlacement(device: $0, cell: .small, span: 1) } }

/// What each mockup grid puts in its slots.
func placements(_ grid: LevelGrid, compact: Bool) -> [LevelPlacement] {
  let devices = ["light", "plug", "lock", "cover", "sensor", "climate"]
  if grid.rows == 1 { return [LevelPlacement(device: "station", cell: .mediumFull, span: 2)] }
  var out = grid.rows > 2 ? [LevelPlacement(device: "station", cell: .mediumStrip, span: grid.columns)] : []
  out += devices.map { name in
    let tap = compact && name != "light" && name != "cover"
    return LevelPlacement(device: name, cell: tap ? .tap : .row, span: compact && !tap ? 2 : 1)
  }
  return out
}

@MainActor
func draw(_ device: LevelDevice, _ cell: LevelCell, width: Double, height: Double) -> WidgetDraw {
  LevelInterpreter.draw(device, cell: cell, width: width, height: height, locale: en, languages: ["en"])
}

/// The height the cell's content wants at `width`, measured by laying the real host view out unconstrained vertically.
@MainActor
func naturalHeight(_ draw: WidgetDraw, width: Double) -> Double {
  let view = WidgetDrawView(draw: draw).frame(width: width).fixedSize(horizontal: false, vertical: true)
  return Double(NSHostingView(rootView: view).fittingSize.height)
}

/// The neutral devices the Devices widget renders, by the name the widget shows.
@MainActor
func widgetDevices() throws -> [LevelDevice] {
  [("light", "Kitchen"), ("plug", "Room 2"), ("cover", "Living room blind"), ("station", "Weather"), ("lock", "Garage"), ("sensor", "Hall"), ("climate", "Bedroom"),
    ("light", "Office"), ("plug", "Room 3")]
    .map { try? levelDevice($0.0, label: $0.1) }.compactMap { $0 }
}

/// The six devices of the long-names drawing (planning#1422), by the names it uses. `drawn` paints them in the tones the drawing
/// ASSUMED (a light and a heating thermostat in warning, an open cover in info) so the picture can be laid beside it; without
/// it each keeps the tone its fixture carries, which is the hub's own table.
@MainActor
func namedDevices(drawn: Bool) throws -> [LevelDevice] {
  func state(_ word: String, _ text: String, tone: String, primary: (id: String, label: String)?) -> (inout [String: Any]) -> Void {
    { tile in
      tile["state"] = word
      tile["tone"] = tone
      tile["lit"] = false
      tile["stateText"] = ["key": "vocab:test.\(text)", "params": [String: Any](), "text": text] as [String: Any]
      tile["value"] = NSNull()
      if let primary, var own = tile["primary"] as? [String: Any] {
        own["id"] = primary.id
        own["label"] = ["key": "vocab:test.\(primary.label)", "params": [String: Any](), "text": primary.label] as [String: Any]
        tile["primary"] = own
      }
    }
  }
  func tone(_ name: String) -> ((inout [String: Any]) -> Void)? { drawn ? { $0["tone"] = name } : nil }
  return [
    try levelDevice("cover", label: "Living room blind", tile: tone("info")),
    try levelDevice("light", label: "Kitchen ceiling light", tile: tone("warning")),
    try levelDevice("plug", label: "Bedroom floor lamp left"),
    try levelDevice("cover", label: "Garage door", tile: state("closed", "Closed", tone: "muted", primary: ("open", "Open"))),
    try levelDevice("climate", label: "Hallway thermostat", tile: tone("warning")),
    // The hub sends an unknown tile with no primary and both directions as a pair (planning#1465); the drawing kept one button.
    try levelDevice("plug", label: "Laundry room plug") { tile in
      state("unknown", "Unknown", tone: "muted", primary: nil)(&tile)
      guard !drawn else { return }
      tile["primary"] = NSNull()
      tile["pair"] = [("turnOn", "Turn on"), ("turnOff", "Turn off")].map { id, label in
        [
          "id": id, "label": ["key": "vocab:test.\(label)", "params": [String: Any](), "text": label] as [String: Any], "confirm": NSNull(),
          "needsInput": false, "local": false,
        ] as [String: Any]
      }
    },
  ]
}

/// The eight rows of a Large frame that carry the most controls a row can (planning#1422): the six of the drawing in the hub's
/// tones, then an alarm whose state is unknown (four directions) and a player with its volume. `italian` gives every state
/// the longer word of that language; the names stay the neutral English ones the tree's private-data guard asks for.
@MainActor
func controlDevices(italian: Bool) throws -> [LevelDevice] {
  func words(_ text: String) -> [String: Any] { ["key": "vocab:test.\(text)", "params": [String: Any](), "text": text] }
  func said(_ state: String, pair: [String] = []) -> (inout [String: Any]) -> Void {
    { tile in
      guard italian else { return }
      tile["stateText"] = words(state)
      guard !pair.isEmpty, let sent = tile["pair"] as? [[String: Any]] else { return }
      tile["pair"] = zip(sent, pair).map { entry, label in entry.merging(["label": words(label)]) { $1 } }
    }
  }
  func closed(_ tile: inout [String: Any]) {
    tile["state"] = "closed"
    tile["tone"] = "muted"
    tile["lit"] = false
    tile["stateText"] = words("Closed")
    tile["value"] = NSNull()
  }
  func unknownPlug(_ tile: inout [String: Any]) {
    tile["state"] = "unknown"
    tile["tone"] = "muted"
    tile["lit"] = false
    tile["stateText"] = words("Unknown")
    tile["value"] = NSNull()
    tile["primary"] = NSNull()
    tile["pair"] = [("turnOn", "Turn on"), ("turnOff", "Turn off")].map { id, label in
      ["id": id, "label": words(label), "confirm": NSNull(), "needsInput": false, "local": false] as [String: Any]
    }
  }
  return [
    try levelDevice("cover", label: "Living room blind", tile: said("Aperta")),
    try levelDevice("light", label: "Kitchen ceiling light", tile: said("Accesa")),
    try levelDevice("plug", label: "Bedroom floor lamp left", tile: said("Spenta")),
    try levelDevice("cover", label: "Garage door") { closed(&$0); said("Chiusa")(&$0) },
    try levelDevice("climate", label: "Hallway thermostat", tile: said("Riscaldamento")),
    try levelDevice("plug", label: "Laundry room plug") { unknownPlug(&$0); said("Sconosciuto", pair: ["Accendi", "Spegni"])(&$0) },
    try levelDevice("alarm", label: "House alarm", tile: said("Sconosciuto")),
    try levelDevice("media", label: "Hall speaker", tile: said("In riproduzione")),
  ]
}

/// A thermostat that is heating and one that is switched off, for the rows that choose between its primary and its stepper.
@MainActor
func thermostats(italian: Bool) throws -> [LevelDevice] {
  func words(_ text: String) -> [String: Any] { ["key": "vocab:test.\(text)", "params": [String: Any](), "text": text] }
  return [
    try levelDevice("climate", label: "Hallway thermostat") { if italian { $0["stateText"] = words("Riscaldamento") } },
    try levelDevice("climate", label: "Bedroom thermostat") { tile in
      tile["state"] = "off"
      tile["tone"] = "muted"
      tile["lit"] = false
      tile["stateText"] = words(italian ? "Spento" : "Off")
      tile["primary"] = ["id": "turnOn", "label": words(italian ? "Accendi" : "Turn on"), "confirm": NSNull(), "needsInput": false, "local": false] as [String: Any]
    },
  ]
}

/// What a Devices widget shows at one size and format, by the calls the widget makes: the plan, the interpreter's cells, then the
/// production grid view.
@MainActor
func devicesWidget(
  _ kind: LevelWidgetKind, _ size: LevelWidgetSize, format: DevicesGridFormat = .narrow, frame: CGSize, devices: [LevelDevice]
) -> LevelGridView {
  let plan = LevelWidgetPlan.make(kind: kind, format: format, size: size, frame: frame, devices: devices.count)
  return LevelGridView(
    grid: plan.grid, cells: LevelInterpreter.cells(plan, devices: devices, locale: en, languages: ["en"]), hidden: plan.hidden)
}

@Suite("Widget render levels")
struct WidgetRenderLevelTests {
  @Test("every cell of every mockup grid fits its slot at the real widget frames")
  @MainActor
  func naturalContentFitsTheSlot() throws {
    let devices = try levelDevices()
    for frame in LevelFrame.all {
      let grids: [(String, LevelGrid, Bool)] = [
        ("large-extended", frame.largeExtended, false), ("large-compact", frame.largeCompact, true),
        ("medium-compact", frame.mediumCompact, true), ("medium-extended", frame.mediumExtended, false),
      ]
      for (name, grid, compact) in grids {
        for item in placements(grid, compact: compact) {
          let width = grid.cellWidth(span: item.span)
          let natural = naturalHeight(draw(devices[item.device]!, item.cell, width: width, height: grid.cellHeight(item.cell)), width: width)
          print("[levels] frame \(frame.name) \(name) \(item.device) \(item.cell): natural \(natural) slot \(grid.cellHeight(item.cell))")
          #expect(natural <= grid.cellHeight(item.cell) + 0.01, "\(frame.name) \(name) \(item.device) \(item.cell): \(natural) > \(grid.cellHeight(item.cell))")
        }
      }
      for item in smallPair() + [LevelPlacement(device: "climate", cell: .small, span: 1), LevelPlacement(device: "sensor", cell: .small, span: 1)] {
        let grid = frame.mediumExtended
        let width = grid.cellWidth()
        let natural = naturalHeight(draw(devices[item.device]!, item.cell, width: width, height: grid.cellHeight(item.cell)), width: width)
        #expect(natural <= grid.cellHeight(item.cell) + 0.01, "\(frame.name) small \(item.device): \(natural)")
      }
    }
  }

  @Test("a long name on two lines still fits its slot, in every cell that takes one, at the real widget frames")
  @MainActor
  func longNamesFitTheSlot() throws {
    let sets = [
      try namedDevices(drawn: false), try namedDevices(drawn: true), try controlDevices(italian: false), try controlDevices(italian: true),
      try thermostats(italian: false), try thermostats(italian: true),
    ]
    for devices in sets {
      for device in devices {
        for frame in LevelFrame.all {
          let slots: [(LevelCell, LevelGrid, Int)] = [
            (.row, frame.largeExtended, 1), (.row, frame.largeCompact, 2), (.row, frame.mediumCompact, 2), (.tap, frame.largeCompact, 1),
            (.tap, frame.mediumCompact, 1), (.small, frame.mediumExtended, 1),
          ]
          for (cell, grid, span) in slots {
            let width = grid.cellWidth(span: span)
            let slot = grid.cellHeight(cell)
            let natural = naturalHeight(draw(device, cell, width: width, height: slot), width: width)
            #expect(natural <= slot + 0.01, "\(frame.name) \(cell) \(device.name): \(natural) > \(slot)")
          }
        }
      }
    }
  }

  @Test("every cell of every Devices grid format fits its slot, with and without the count under the rows")
  @MainActor
  func everyFormatFitsItsSlot() throws {
    let devices = try widgetDevices() + namedDevices(drawn: false) + controlDevices(italian: false) + controlDevices(italian: true)
      + thermostats(italian: true)
    for frame in LevelFrame.all {
      for (size, box) in [(LevelWidgetSize.medium, frame.medium), (.large, frame.large)] {
        for format in DevicesGridFormat.allCases {
          for picked in [1, 100] {
            let plan = LevelWidgetPlan.make(kind: .grid, format: format, size: size, frame: box, devices: picked)
            #expect((plan.hidden > 0) == (picked == 100))
            let cell = try #require(plan.slots.first)
            let slot = plan.grid.cellHeight(cell)
            let width = plan.grid.cellWidth()
            for device in devices {
              let one = LevelInterpreter.draw(
                device, cell: cell, width: width, height: slot, rowStyle: plan.rowStyle, locale: en, languages: ["en"])
              let natural = naturalHeight(one, width: width)
              #expect(natural <= slot + 0.01, "\(frame.name) \(size) \(format) picked \(picked) \(device.name): \(natural) > \(slot)")
            }
          }
        }
      }
    }
  }

  @Test("the action strip sits on the cell's bottom padding, for a row and a small tile")
  @MainActor
  func stripIsPinnedToTheBottom() throws {
    let devices = try levelDevices()
    for frame in [LevelFrame.phone390, .phone375] {
      for (cell, grid, device) in [
        (LevelCell.row, frame.largeExtended, "plug"), (.row, frame.mediumCompact, "plug"), (.small, frame.mediumExtended, "plug"),
      ] {
        let width = grid.cellWidth(span: cell == .row && grid.columns == 4 ? 2 : 1)
        let slot = grid.cellHeight(cell)
        let image = try snapshot(draw(devices[device]!, cell, width: width, height: slot), width: width, height: slot)
        let lowest = try #require(lowestButtonPixel(image), "\(frame.name) \(cell): no button found")
        let gap = slot - Double(lowest + 1) / 2
        let pad = slot < cell.tightBelow ? 2.0 : 4.0
        #expect(abs(gap - pad) <= 1.5, "\(frame.name) \(cell) slot \(slot): bottom gap \(gap), padding \(pad)")
      }
    }
  }

  @Test("the real frames give the mockup's row heights")
  func unitsFollowTheFrame() {
    let phone = LevelFrame.phone390
    #expect(abs(phone.largeExtended.unit - 77.5) < 0.01)
    #expect(abs(phone.mediumCompact.unit - 65) < 0.01)
    #expect(abs(phone.mediumExtended.unit - 138) < 0.01)
  }

  @Test("the level cells and the grids render", .enabled(if: ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] != nil))
  @MainActor
  func render() throws {
    guard let path = ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] else { return }
    let directory = URL(fileURLWithPath: path, isDirectory: true).appendingPathComponent("levels", isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    try FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil).forEach { try FileManager.default.removeItem(at: $0) }
    let devices = try widgetDevices()
    let frames: [(String, LevelWidgetSize, CGSize)] = [("medium", .medium, LevelFrame.phone390.medium), ("large", .large, LevelFrame.phone390.large)]
    for (scheme, tag) in [(ColorScheme.dark, "dark"), (.light, "light")] {
      let palette = (scheme == .light ? PaletteScheme.light : PaletteScheme.dark).palette
      for (sizeName, size, frame) in frames {
        for format in DevicesGridFormat.allCases {
          // As many devices as the format has places, then three more: the second picture says "+3" (planning#1572).
          let places = LevelWidgetPlan.make(kind: .grid, format: format, size: size, frame: frame, devices: 100).capacity
          let many = devices + devices + devices
          for (count, name) in [(places, "full"), (places + 3, "more")] {
            let view = devicesWidget(.grid, size, format: format, frame: frame, devices: Array(many.prefix(count)))
              .background(palette.surface.swiftUI).clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
              .environment(\.colorScheme, scheme)
            try writePNG(view, to: directory.appendingPathComponent("devices-\(sizeName)-\(format)-\(name)-\(tag).png"))
          }
        }
        let device = devicesWidget(.device, size, frame: frame, devices: Array(devices.prefix(1)))
          .background(palette.surface.swiftUI).clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
          .environment(\.colorScheme, scheme)
        try writePNG(device, to: directory.appendingPathComponent("device-\(sizeName)-\(tag).png"))
        let read = try levelDevice("light", values: ["power": number(12, " W"), "signal": number(78, "%")], label: "Kitchen")
        let withValues = devicesWidget(.device, size, frame: frame, devices: [read])
          .background(palette.surface.swiftUI).clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
          .environment(\.colorScheme, scheme)
        try writePNG(withValues, to: directory.appendingPathComponent("device-\(sizeName)-values-\(tag).png"))
        // The long names of the drawing (planning#1422): in the hub's own tones, and in the tones the drawing assumed.
        for (drawnTones, set) in [(false, "hub"), (true, "drawn")] {
          let named = try namedDevices(drawn: drawnTones)
          for format in DevicesGridFormat.allCases {
            let view = devicesWidget(.grid, size, format: format, frame: frame, devices: named)
              .background(palette.surface.swiftUI).clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
              .environment(\.colorScheme, scheme)
            try writePNG(view, to: directory.appendingPathComponent("names-\(set)-\(sizeName)-\(format)-\(tag).png"))
          }
        }
        if size == .large {
          for (italian, language) in [(false, "en"), (true, "it")] {
            let view = devicesWidget(.grid, size, format: .narrow, frame: frame, devices: try controlDevices(italian: italian))
              .background(palette.surface.swiftUI).clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
              .environment(\.colorScheme, scheme)
            try writePNG(view, to: directory.appendingPathComponent("names-hub-controls-\(language)-large-narrow-\(tag).png"))
            // The same thermostats in the grid's cell and in the list's row: the room decides which controls each draws.
            let pair = try thermostats(italian: italian)
            for (kind, name) in [(LevelWidgetKind.grid, "grid"), (.list, "list")] {
              let view = devicesWidget(kind, size, frame: frame, devices: pair + (try controlDevices(italian: italian)).prefix(2))
                .background(palette.surface.swiftUI).clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
                .environment(\.colorScheme, scheme)
              try writePNG(view, to: directory.appendingPathComponent("thermostats-\(name)-\(language)-large-\(tag).png"))
            }
          }
        }
        let two = devicesWidget(.device, size, frame: frame, devices: [try levelDevice("light-two", label: "Kitchen")])
          .background(palette.surface.swiftUI).clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
          .environment(\.colorScheme, scheme)
        try writePNG(two, to: directory.appendingPathComponent("device-\(sizeName)-two-steppers-\(tag).png"))
      }
    }
  }
}

/// The cell alone in its slot, rendered at 2x.
@MainActor
private func snapshot(_ draw: WidgetDraw, width: Double, height: Double) throws -> NSBitmapImageRep {
  let view = WidgetDrawView(draw: draw).frame(width: width, height: height, alignment: .top)
    .background((PaletteScheme.dark.palette.surface).swiftUI).environment(\.colorScheme, .dark)
  let renderer = ImageRenderer(content: view)
  renderer.scale = 2
  return NSBitmapImageRep(cgImage: try #require(renderer.cgImage))
}

/// The lowest pixel row (in image pixels) at the cell's centre column that is the button fill, or nil. The renderer's colour
/// management shifts the palette's values, so the fill is told from the face (54) and the ink (250) by its band.
private func lowestButtonPixel(_ image: NSBitmapImageRep) -> Int? {
  // A row's buttons sit at the right of its state line, so every column is read: the lowest neutral pixel is a button's.
  return (0..<image.pixelsHigh).reversed().first { y in
    (0..<image.pixelsWide).contains { x in
      guard let c = image.colorAt(x: x, y: y)?.usingColorSpace(.sRGB) else { return false }
      let red = c.redComponent * 255
      return red > 75 && red < 95
    }
  }
}
