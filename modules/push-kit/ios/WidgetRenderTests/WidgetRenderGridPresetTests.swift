import AppKit
import SwiftUI
import Testing

@testable import PushKitCore
@testable import WatchCore
@testable import WidgetViews

// The saved grids on the real `LevelGridView` (planning#1431): a mixed grid per size and density, with a wide cell, a custom label
// and an empty slot, drawn through the same `GridLayoutDraw` the widget extension runs. Written to `WIDGET_RENDER_OUT/gridlayouts`.

private let en = Locale(identifier: "en_US")

private struct Mixed {
  let name: String
  let family: GridLayoutFamily
  let density: LevelWidgetDensity
  /// (slot, span, fixture, label)
  let cells: [(Int, Int, String, String?)]
  var title: String?
}

/// Neutral mixed grids: the empty slots are the ones no cell names.
private let mixedGrids: [Mixed] = [
  Mixed(name: "medium-extended", family: .medium, density: .extended, cells: [(0, 1, "light", "Porch")]),
  Mixed(name: "medium-extended-wide", family: .medium, density: .extended, cells: [(0, 2, "station", "Weather")]),
  Mixed(
    name: "large-extended", family: .large, density: .extended,
    cells: [(0, 2, "station", "Weather"), (2, 1, "light", "Porch"), (4, 1, "plug", nil), (5, 1, "lock", nil), (7, 1, "sensor", nil)]),
  Mixed(
    name: "medium-compact", family: .medium, density: .compact,
    cells: [(0, 2, "light", "Porch"), (2, 1, "plug", nil), (4, 1, "lock", nil), (6, 1, "sensor", nil), (7, 1, "climate", "Bedroom")]),
  Mixed(
    name: "large-compact", family: .large, density: .compact,
    cells: [(0, 2, "light", "Porch"), (2, 1, "plug", nil), (3, 1, "lock", nil), (5, 1, "sensor", nil), (8, 2, "climate", "Bedroom"), (10, 1, "cover", nil), (14, 1, "station", nil)]),
]

@MainActor
private func render(_ grid: Mixed, size: LevelWidgetSize, frame: CGSize) throws -> (view: LevelGridView, cells: [LevelGridCell], plan: GridLayoutPlan, layout: SavedGrid, devices: [LevelDevice]) {
  var devices: [String: LevelDevice] = [:]
  for name in Set(grid.cells.map { $0.2 }) { devices[name] = try levelDevice(name, values: name == "station" ? levelStationValues : [:]) }
  let cells: [[String: Any]] = try grid.cells.map { slot, span, name, label in
    guard case .device(let id) = try #require(devices[name]).tile.ref else { throw RenderError.noImage(name) }
    var cell: [String: Any] = ["slot": slot, "span": span, "deviceId": id]
    if let label { cell["label"] = label }
    return cell
  }
  let record: [String: Any] = ["id": "grp_mixed", "name": "Mixed", "family": grid.family.rawValue, "density": grid.density.rawValue, "cells": cells, "title": grid.title ?? ""]
  let layout = try #require(GridLayoutWire.decode(record)).layout
  let plan = try #require(GridLayoutPlanner.plan(layout, size: size, frame: frame))
  let drawn = GridLayoutDraw.cells(plan, devices: Array(devices.values), locale: en, languages: ["en"])
  return (LevelGridView(grid: plan.grid, cells: drawn.cells, hidden: 0, title: plan.title), drawn.cells, plan, layout, Array(devices.values))
}

@Suite("Widget render saved grids")
struct WidgetRenderGridPresetTests {
  private static let frames: [(LevelWidgetSize, CGSize)] = [(.medium, LevelFrame.phone390.medium), (.large, LevelFrame.phone390.large)]

  @Test("every mixed grid keeps its empty slots and draws each cell at its own slot")
  @MainActor
  func placesEveryCell() throws {
    for grid in mixedGrids {
      let (size, frame) = grid.family == .medium ? Self.frames[0] : Self.frames[1]
      let (_, cells, plan, layout, _) = try render(grid, size: size, frame: frame)
      #expect(cells.count == grid.cells.count, "\(grid.name): \(cells.count) cells drawn")
      #expect(cells.map(\.origin) == plan.placements.map { Optional($0.origin) }, "\(grid.name)")
      for cell in cells {
        let slots = layout.slots
        #expect(try #require(cell.origin).column + cell.span <= slots.columns, "\(grid.name): a wide cell stays inside its row")
      }
    }
  }

  @Test("a custom label replaces the device name and the name stays without one")
  @MainActor
  func theLabelIsTheCellsName() throws {
    let grid = mixedGrids[3]
    let (_, cells, _, _, _) = try render(grid, size: .medium, frame: LevelFrame.phone390.medium)
    let texts = cells.map { String(describing: $0.draw) }
    #expect(texts[0].contains("Porch"))
    #expect(texts[4].contains("Bedroom"))
    #expect(!texts[1].contains("Porch"))
  }

  @Test("a cell with no live tile leaves its slot empty and the others stay put")
  @MainActor
  func aMissingDeviceLeavesItsSlot() throws {
    let grid = mixedGrids[2]
    let (_, _, plan, layout, devices) = try render(grid, size: .large, frame: LevelFrame.phone390.large)
    let kept = devices.filter { device in
      if case .device(let id) = device.tile.ref { return id == plan.placements[2].cell.deviceId }
      return false
    }
    let drawn = GridLayoutDraw.cells(plan, devices: kept, locale: en, languages: ["en"])
    #expect(drawn.cells.count == 1)
    #expect(drawn.dropped == layout.cells.count - 1)
    #expect(drawn.cells.first?.origin == plan.placements[2].origin)
  }

  @Test("the mixed grids render", .enabled(if: ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] != nil))
  @MainActor
  func renderPNGs() throws {
    guard let path = ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] else { return }
    let directory = URL(fileURLWithPath: path, isDirectory: true).appendingPathComponent("gridlayouts", isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    for (scheme, tag) in [(ColorScheme.dark, "dark"), (.light, "light")] {
      let palette = (scheme == .light ? PaletteScheme.light : PaletteScheme.dark).palette
      let titled = mixedGrids.map { Mixed(name: "\($0.name)-title", family: $0.family, density: $0.density, cells: $0.cells, title: "Ground floor") }
      for grid in mixedGrids + titled {
        let (size, frame) = grid.family == .medium ? Self.frames[0] : Self.frames[1]
        let view = try render(grid, size: size, frame: frame).view
          .background(palette.surface.swiftUI).clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
          .environment(\.colorScheme, scheme)
        try writePNG(view, to: directory.appendingPathComponent("\(grid.name)-\(tag).png"))
      }
      // The shortest rows a phone gives: the 375 pt phone, and a wide cell with nothing but its header.
      let short = mixedGrids + titled + ["", "Ground floor"].map { title in
        Mixed(
          name: "large-extended-strips\(title.isEmpty ? "" : "-title")", family: .large, density: .extended,
          cells: [(0, 2, "light", "Porch"), (2, 2, "climate", "Bedroom"), (4, 1, "plug", "The plug behind the kitchen table"), (5, 1, "lock", nil)], title: title)
      }
      for grid in short {
        let frame = grid.family == .medium ? LevelFrame.phone375.medium : LevelFrame.phone375.large
        let view = try render(grid, size: grid.family.size, frame: frame).view
          .background(palette.surface.swiftUI).clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
          .environment(\.colorScheme, scheme)
        try writePNG(view, to: directory.appendingPathComponent("\(grid.name)-375-\(tag).png"))
      }
    }
  }
}

@Suite("Widget render placed rows")
struct WidgetRenderPlacedRowsTests {
  @MainActor
  private func cell(span: Int, at origin: LevelGridOrigin) throws -> LevelGridCell {
    let device = try levelDevice("light")
    return LevelGridCell(
      cell: span == 2 ? .row : .tap, span: span,
      draw: LevelInterpreter.draw(device, cell: span == 2 ? .row : .tap, width: 100, height: 60, locale: en, languages: ["en"]), origin: origin)
  }

  @Test("a blank slot keeps its place between two cells")
  @MainActor
  func blankSlotKeepsItsPlace() throws {
    let cells = [try cell(span: 1, at: LevelGridOrigin(column: 0, row: 0)), try cell(span: 1, at: LevelGridOrigin(column: 2, row: 0))]
    let row = LevelGridView.placedColumns(cells, columns: 4, row: 0)
    #expect(row.map(\.column) == [0, 1, 2, 3])
    #expect(row.map { $0.cell != nil } == [true, false, true, false])
  }

  @Test("a wide cell takes its own column pair and the next cell keeps its column")
  @MainActor
  func wideCellTakesItsColumnPair() throws {
    let cells = [try cell(span: 2, at: LevelGridOrigin(column: 0, row: 0)), try cell(span: 1, at: LevelGridOrigin(column: 3, row: 0))]
    let row = LevelGridView.placedColumns(cells, columns: 4, row: 0)
    #expect(row.map(\.column) == [0, 2, 3])
    #expect(row.map { $0.cell?.span } == [2, nil, 1])
  }

  @Test("a row with no cell is all blanks")
  @MainActor
  func emptyRow() throws {
    let cells = [try cell(span: 1, at: LevelGridOrigin(column: 0, row: 0))]
    #expect(LevelGridView.placedColumns(cells, columns: 4, row: 1).allSatisfy { $0.cell == nil })
  }
}

