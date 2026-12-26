import XCTest

@testable import PushKitCore
@testable import WatchCore

/// The three formats of the Devices grid widget (planning#1572): one cell format each, the same at every widget size; a widget
/// already on a home screen never gets fewer places; what does not fit is counted, not cut in silence.
final class DevicesGridFormatTests: XCTestCase {
  /// The medium and the large frame of the smallest, the middle and the largest iPhone.
  private static let phones: [(medium: CGSize, large: CGSize)] = [
    (CGSize(width: 321, height: 148), CGSize(width: 321, height: 324)), (CGSize(width: 338, height: 158), CGSize(width: 338, height: 354)),
    (CGSize(width: 364, height: 170), CGSize(width: 364, height: 382)),
  ]

  private func plan(_ format: DevicesGridFormat, _ size: LevelWidgetSize, _ frame: CGSize = phones[1].medium, devices: Int = 99) -> LevelWidgetPlan {
    LevelWidgetPlan.make(kind: .grid, format: format, size: size, frame: frame, devices: devices)
  }

  private func nodes(_ draw: WidgetDraw) -> [WidgetDraw] {
    switch draw {
    case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return [draw] + children.flatMap(nodes)
    case .button(_, _, let face): return [draw] + nodes(face)
    case .slot(_, let inner): return [draw] + nodes(inner)
    default: return [draw]
    }
  }

  /// What a cell shows, in order: its icons (the device's, then its buttons') and its words.
  private func shown(_ draw: WidgetDraw) -> [String] {
    nodes(draw).compactMap { node in
      switch node {
      case .icon(let key, _, _): return "icon \(key)"
      case .text(let text, _, _, _, _, _, _): return "text \(text)"
      default: return nil
      }
    }
  }

  private func devices() throws -> [LevelDevice] {
    try ["light", "cover", "climate", "media", "lock", "plug", "sensor", "station"].map { try LevelInterpreterTests.device($0) }
  }

  private func draw(_ device: LevelDevice, _ plan: LevelWidgetPlan) throws -> WidgetDraw {
    try XCTUnwrap(LevelInterpreter.cells(plan, devices: [device], locale: Locale(identifier: "en_US"), languages: ["en"]).first).draw
  }

  // MARK: places

  func testEachFormatHasItsPlaces() {
    let places = DevicesGridFormat.allCases.map { [plan($0, .medium).capacity, plan($0, .large).capacity] }
    XCTAssertEqual(DevicesGridFormat.allCases, [.narrow, .wide, .squares])
    XCTAssertEqual(places, [[4, 8], [2, 4], [8, 16]])
  }

  func testTheCellIsTheSameShapeAtMediumAndLargeForEachFormat() throws {
    for format in DevicesGridFormat.allCases {
      for phone in Self.phones {
        let (medium, large) = (plan(format, .medium, phone.medium), plan(format, .large, phone.large))
        XCTAssertEqual(Set(medium.slots), Set(large.slots), "\(format)")
        XCTAssertEqual(medium.grid.columns, large.grid.columns, "\(format)")
        XCTAssertEqual(medium.grid.cellWidth(), large.grid.cellWidth(), "\(format)")
        XCTAssertEqual(medium.rowStyle, large.rowStyle, "\(format)")
        for device in try devices() {
          XCTAssertEqual(shown(try draw(device, medium)), shown(try draw(device, large)), "\(format) \(device.name) \(phone.medium.width)")
        }
      }
    }
  }

  // MARK: widgets already placed

  func testAStoredValueNeverYieldsFewerPlacesThanItHad() {
    // What each stored value held before the formats: 4 x 2 and 4 x 4 squares, 2 x 1 and 2 x 4 cells.
    let before: [(String, LevelWidgetSize, Int)] = [
      ("compact", .medium, 8), ("compact", .large, 16), ("extended", .medium, 2), ("extended", .large, 8),
    ]
    for (stored, size, places) in before {
      XCTAssertGreaterThanOrEqual(plan(DevicesGridFormat(stored: stored), size).capacity, places, "\(stored) \(size)")
    }
  }

  func testTheStoredValuesKeepTheirMeaning() {
    XCTAssertEqual(DevicesGridFormat(stored: "extended"), .narrow)
    XCTAssertEqual(DevicesGridFormat(stored: "compact"), .squares)
    XCTAssertEqual(DevicesGridFormat(stored: "wide"), .wide)
    XCTAssertEqual(DevicesGridFormat(stored: "another build's"), .narrow, "an unknown value is the default's format")
  }

  func testTheNewFormatIsNotADensityTheHubCanSend() {
    XCTAssertEqual(LevelWidgetDensity.allCases.map(\.rawValue), ["compact", "extended"])
    XCTAssertNil(LevelWidgetDensity(rawValue: "wide"))
    XCTAssertNil(LevelWidgetDensity(rawValue: "squares"))
  }

  // MARK: what a row says

  func testANarrowRowSaysTheStateAloneAndAWideOneItsReadingToo() throws {
    let light = try LevelInterpreterTests.device("light")
    for phone in Self.phones {
      let narrow = shown(try draw(light, plan(.narrow, .medium, phone.medium)))
      XCTAssertFalse(narrow.contains { $0.contains("%") }, "\(narrow)")
      XCTAssertTrue(narrow.contains("text \(light.tile.stateText)"), "\(narrow)")
      XCTAssertTrue(shown(try draw(light, plan(.wide, .medium, phone.medium))).contains { $0.contains("%") })
    }
  }

  func testANarrowRowWithNoControlsKeepsItsReading() throws {
    let station = try LevelInterpreterTests.device("station")
    for phone in Self.phones {
      for (size, frame) in [(LevelWidgetSize.medium, phone.medium), (.large, phone.large)] {
        for picked in [1, 99] {
          let narrow = shown(try draw(station, plan(.narrow, size, frame, devices: picked)))
          XCTAssertTrue(narrow.contains("text Dry · 7.2°"), "\(size) \(frame.width): \(narrow)")
        }
      }
    }
  }

  func testAReadingThatDoesNotFitLeavesTheStateOfARowWithNoControls() throws {
    let station = try LevelInterpreterTests.device("station") { tile in
      tile["stateText"] = ["key": "vocab:test", "params": [String: Any](), "text": "Heavy rain and wind"] as [String: Any]
    }
    XCTAssertTrue(shown(try draw(station, plan(.narrow, .medium, Self.phones[0].medium))).contains("text Heavy rain and wind"))
  }

  func testANarrowRowStillSpeaksTheReading() throws {
    let drawn = try draw(LevelInterpreterTests.device("light"), plan(.narrow, .medium))
    let spoken = nodes(drawn).compactMap { node -> String? in if case .stack(_, _, _, let box, _) = node { return box.accessibility } else { return nil } }
    XCTAssertTrue(spoken.contains { $0.contains("%") }, "\(spoken)")
  }

  func testAWideRowDrawsWhatTheListsRowDraws() throws {
    let list = LevelWidgetPlan.make(kind: .list, format: .narrow, size: .large, frame: Self.phones[1].large, devices: 4)
    let wide = plan(.wide, .large, Self.phones[1].large, devices: 4)
    XCTAssertEqual(list.slots, wide.slots)
    XCTAssertEqual(list.grid, wide.grid)
    for device in try devices() { XCTAssertEqual(shown(try draw(device, list)), shown(try draw(device, wide)), device.name) }
  }

  // MARK: the icon's room

  /// How far the icon tile sits below the cell's top edge: the cell's padding, then the tile centred in the head.
  private func iconInset(_ draw: WidgetDraw) throws -> Double {
    guard case .stack(_, _, _, let cell, let levels) = draw, case .stack(.row, _, _, let head, _)? = levels.first else { throw XCTSkip("no head") }
    return WidgetScaleMetrics.space(cell.pad) + ((head.height ?? LevelRowCell.tileSide) - LevelRowCell.tileSide) / 2
  }

  func testTheIconKeepsAwayFromTheTopEdgeAndSitsAtOneHeightInEveryRow() throws {
    for format in [DevicesGridFormat.narrow, .wide] {
      for (index, phone) in Self.phones.enumerated() {
        for (size, frame) in [(LevelWidgetSize.medium, phone.medium), (.large, phone.large)] {
          let plan = plan(format, size, frame, devices: 1)
          let insets = try devices().map { try iconInset(draw($0, plan)) }
          XCTAssertEqual(Set(insets).count, 1, "\(format) \(size): \(insets)")
          // The 375 pt phone's medium row (60 pt) has no more to give: its two levels and the button take the rest.
          XCTAssertGreaterThanOrEqual(try XCTUnwrap(insets.first), index == 0 && size == .medium ? 4 : 6, "\(format) \(size) \(frame.width)")
        }
      }
    }
  }

  /// The room under a row's buttons: the cell's padding, and the empty box after the foot when there is one.
  private func buttonInset(_ draw: WidgetDraw) throws -> Double {
    guard case .stack(_, _, _, let cell, let levels) = draw, let last = levels.last else { throw XCTSkip("no cell") }
    let pad = WidgetScaleMetrics.space(cell.pad)
    guard case .stack(_, _, _, let box, let children) = last, children.isEmpty else { return pad }
    return pad + (box.height ?? 0)
  }

  func testTheIconAndTheButtonsAreAsFarFromTheirEdges() throws {
    for format in [DevicesGridFormat.narrow, .wide] {
      for (index, phone) in Self.phones.enumerated() {
        for (size, frame) in [(LevelWidgetSize.medium, phone.medium), (.large, phone.large)] {
          for picked in [1, 99] {
            let plan = plan(format, size, frame, devices: picked)
            for device in try devices() {
              let row = try draw(device, plan)
              let (top, bottom) = (try iconInset(row), try buttonInset(row))
              let place = "\(format) \(size) \(frame.width) picked \(picked) \(device.name)"
              XCTAssertEqual(top, bottom, accuracy: 1, place)
              // The two margins, the icon and the buttons leave the slot some room between them.
              let button = plan.grid.unit < LevelCell.row.tightBelow ? 22.0 : 25
              XCTAssertGreaterThan(plan.grid.unit - top - bottom - LevelRowCell.tileSide - button, 2, place)
              // The name keeps its two lines, but in the 375 pt phone's medium row, which never had them.
              let names = nodes(row).compactMap { node -> Int? in
                if case .text(device.name, _, _, _, let lines, _, _) = node { return lines } else { return nil }
              }
              XCTAssertEqual(names, [index == 0 && size == .medium ? 1 : 2], place)
            }
          }
        }
      }
    }
  }

  func testTheListKeepsItsRow() throws {
    let list = LevelWidgetPlan.make(kind: .list, format: .narrow, size: .medium, frame: Self.phones[1].medium, devices: 2)
    XCTAssertEqual(list.rowStyle, .standard)
    for device in try devices() {
      let plain = LevelInterpreter.draw(
        device, cell: .row, width: list.grid.cellWidth(), height: list.grid.unit, locale: Locale(identifier: "en_US"), languages: ["en"])
      XCTAssertEqual(try draw(device, list), plain, device.name)
      guard case .stack(_, _, _, _, let levels) = plain, case .stack(_, _, _, let head, _)? = levels.first else { return XCTFail("no head") }
      XCTAssertNil(head.height, device.name)
    }
  }

  /// A saved grid's two-wide cell (planning#1617): the icon as far from the top edge as the buttons from the bottom one, at every
  /// frame, with and without a title, and the name on as many lines as the plain row gave it.
  func testASavedGridsRowKeepsItsContentOffBothEdges() throws {
    for (density, family) in [(LevelWidgetDensity.compact, GridLayoutFamily.medium), (.compact, .large), (.extended, .large)] {
      for phone in Self.phones {
        for title in [nil, "Ground floor"] {
          for device in try devices() {
            guard case .device(let id) = device.tile.ref else { return XCTFail("no device") }
            let span = density == .compact ? 2 : 1
            let layout = SavedGrid(
              id: "g", name: "g", title: title, family: family, density: density, cells: [GridLayoutCell(slot: 0, span: span, deviceId: id, label: nil)], raw: [:])
            let plan = try XCTUnwrap(GridLayoutPlanner.plan(layout, size: family.size, frame: family == .medium ? phone.medium : phone.large))
            let row = try XCTUnwrap(GridLayoutDraw.cells(plan, devices: [device], locale: Locale(identifier: "en_US"), languages: ["en"]).cells.first).draw
            let (top, bottom) = (try iconInset(row), try buttonInset(row))
            let place = "\(density) \(family) \(phone.large.width) \(title ?? "-") \(device.name)"
            XCTAssertEqual(top, bottom, accuracy: 1, place)
            XCTAssertGreaterThanOrEqual(top, plan.grid.unit > 60 ? 5 : 4, place)
            let names = nodes(row).compactMap { node -> Int? in
              if case .text(device.name, _, _, _, let lines, _, _) = node { return lines } else { return nil }
            }
            XCTAssertEqual(names, [LevelRowCell.nameLines(height: plan.grid.unit, LevelMetrics(tight: plan.grid.unit < LevelCell.row.tightBelow))], place)
          }
        }
      }
    }
  }

  /// The full-width strip of a Large grid shares its spare height above and below its content, whatever the device has to say.
  func testASavedGridsStripSharesItsSpareHeight() throws {
    for device in try devices() {
      let draw = LevelInterpreter.draw(device, cell: .mediumStrip, width: 314, height: 72.5, rowStyle: .wide, locale: Locale(identifier: "en_US"), languages: ["en"])
      guard case .stack(.column, _, _, _, let parts) = draw, parts.count == 3, case .stack(.column, _, _, _, let content) = parts[1] else {
        return XCTFail(device.name)
      }
      XCTAssertEqual([parts[0], parts[2]], [.spacer, .spacer], device.name)
      XCTAssertFalse(content.isEmpty, device.name)
    }
  }

  // MARK: more devices than places

  func testWhatDoesNotFitIsCounted() {
    XCTAssertEqual(plan(.wide, .medium, devices: 2).hidden, 0)
    XCTAssertEqual(plan(.wide, .medium, devices: 5).hidden, 3)
    XCTAssertEqual(plan(.wide, .medium, devices: 5).slots.count, 2)
    XCTAssertEqual(plan(.squares, .large, devices: 20).hidden, 4)
    XCTAssertEqual(LevelWidgetPlan.make(kind: .list, format: .narrow, size: .medium, frame: Self.phones[1].medium, devices: 5).hidden, 0, "the list is as it was")
    XCTAssertEqual(LevelWidgetPlan.make(kind: .list, format: .narrow, size: .medium, frame: Self.phones[1].medium, devices: 5).grid.footer, 0)
  }

  func testTheCountTakesNoControlFromADevice() throws {
    for format in DevicesGridFormat.allCases {
      for phone in Self.phones {
        let (full, over) = (plan(format, .medium, phone.medium, devices: 1), plan(format, .medium, phone.medium))
        XCTAssertGreaterThan(over.hidden, 0)
        XCTAssertLessThan(over.grid.unit, full.grid.unit)
        let bottom = LevelGrid.marginTop + Double(over.grid.rows) * over.grid.unit + LevelGrid.spacing * Double(over.grid.rows - 1)
        XCTAssertEqual(bottom, over.grid.height - over.grid.footerHeight, accuracy: 0.01)
        for device in try devices() { XCTAssertEqual(shown(try draw(device, over)), shown(try draw(device, full)), "\(format) \(device.name)") }
      }
    }
  }

  func testTheCountsWords() {
    XCTAssertEqual(WidgetText.devicesMore(3, preferredLanguages: ["it"]), "Altri dispositivi non mostrati: 3")
    XCTAssertEqual(WidgetText.devicesMore(3, preferredLanguages: ["en"]), "More devices not shown: 3")
  }
}
