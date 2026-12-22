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

func levelDevice(_ name: String, values: [String: WidgetValue] = [:]) throws -> LevelDevice {
  let url = URL(fileURLWithPath: "\(#filePath)").deletingLastPathComponent().deletingLastPathComponent()
    .appendingPathComponent("Tests/Fixtures/levels/\(name).json")
  let root = try #require(try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
  func part(_ key: String) throws -> Data { try JSONSerialization.data(withJSONObject: try #require(root[key])) }
  return LevelDevice(
    design: try JSONDecoder.widget().decode(WidgetDesign.self, from: part("design")),
    tile: try #require(WatchTilesWire.decodeTile(root["tile"])), values: values,
    commands: try JSONDecoder().decode([String: WidgetCommand].self, from: part("commands")),
    controls: try JSONDecoder().decode([String: WidgetControl].self, from: part("controls")))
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

@MainActor
private func cell(_ device: LevelDevice, _ kind: LevelCell, width: Double, height: Double) -> some View {
  WidgetDrawView(draw: draw(device, kind, width: width, height: height)).frame(width: width, height: height, alignment: .top)
}

@MainActor
private func canvas<Content: View>(size: CGSize, scheme: ColorScheme, @ViewBuilder _ content: () -> Content) -> some View {
  let palette = (scheme == .light ? PaletteScheme.light : PaletteScheme.dark).palette
  return content().padding(.top, LevelGrid.marginTop).padding(.horizontal, LevelGrid.marginSide)
    .frame(width: size.width, height: size.height, alignment: .topLeading)
    .background(palette.surface.swiftUI).clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
    .environment(\.colorScheme, scheme)
}

/// The slots of a grid in reading order, rows packed across the columns.
@MainActor
private func gridView(_ grid: LevelGrid, _ items: [LevelPlacement], devices: [String: LevelDevice], scheme: ColorScheme) -> some View {
  var lines: [[LevelPlacement]] = []
  var used = 0
  for item in items {
    if lines.isEmpty || used + item.span > grid.columns { lines.append([]); used = 0 }
    lines[lines.count - 1].append(item)
    used += item.span
  }
  return canvas(size: CGSize(width: grid.width, height: grid.height), scheme: scheme) {
    VStack(alignment: .leading, spacing: LevelGrid.spacing) {
      ForEach(0..<min(lines.count, grid.rows), id: \.self) { row in
        HStack(alignment: .top, spacing: LevelGrid.spacing) {
          ForEach(0..<lines[row].count, id: \.self) { column in
            let item = lines[row][column]
            cell(devices[item.device]!, item.cell, width: grid.cellWidth(span: item.span), height: grid.cellHeight(item.cell))
          }
        }
      }
    }
  }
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

  @Test("the action strip sits on the cell's bottom padding, for a row and a small tile")
  @MainActor
  func stripIsPinnedToTheBottom() throws {
    let devices = try levelDevices()
    for frame in [LevelFrame.phone390, .phone375] {
      for (cell, grid, device) in [
        (LevelCell.row, frame.largeExtended, "light"), (.row, frame.mediumCompact, "light"), (.small, frame.mediumExtended, "light"),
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
    let devices = try levelDevices()
    for (scheme, tag) in [(ColorScheme.dark, "dark"), (.light, "light")] {
      for frame in LevelFrame.all {
        let grids: [(String, LevelGrid, Bool)] = [
          ("large-extended", frame.largeExtended, false), ("large-compact", frame.largeCompact, true),
          ("medium-compact", frame.mediumCompact, true), ("medium-extended", frame.mediumExtended, false),
        ]
        for (name, grid, compact) in grids {
          let view = gridView(grid, placements(grid, compact: compact), devices: devices, scheme: scheme)
          try writePNG(view, to: directory.appendingPathComponent("\(name)-\(frame.name)-\(tag).png"))
        }
        let pair = gridView(frame.mediumExtended, smallPair(), devices: devices, scheme: scheme)
        try writePNG(pair, to: directory.appendingPathComponent("medium-small-\(frame.name)-\(tag).png"))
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
  let x = image.pixelsWide / 2
  return (0..<image.pixelsHigh).reversed().first { y in
    guard let c = image.colorAt(x: x, y: y)?.usingColorSpace(.sRGB) else { return false }
    let red = c.redComponent * 255
    return red > 75 && red < 95
  }
}
