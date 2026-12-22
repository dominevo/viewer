import XCTest

@testable import PushKitCore
@testable import WatchCore

/// The level stepper (planning#1417): a slider is drawn as `-` / `+`, computed from the value it binds, clamped to its range,
/// stamped with the hub, and disabled when the hub sent no value. The deep link carries the confirmation word.
final class LevelStepperTests: XCTestCase {
  private func draw(_ device: LevelDevice, _ cell: LevelCell, width: Double = 170) -> WidgetDraw {
    LevelInterpreter.draw(device, cell: cell, width: width, height: nil, locale: Locale(identifier: "en_US"), languages: ["en"])
  }

  private func nodes(_ draw: WidgetDraw) -> [WidgetDraw] {
    switch draw {
    case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return [draw] + children.flatMap(nodes)
    case .button(_, _, let face): return [draw] + nodes(face)
    case .slot(_, let inner): return [draw] + nodes(inner)
    default: return [draw]
    }
  }

  /// The stepper's buttons, as `(icon, command)` in draw order.
  private func stepper(_ draw: WidgetDraw) -> [(String, WidgetCommand?)] {
    nodes(draw).compactMap { node in
      guard case .button(_, let command, let face) = node else { return nil }
      let icon = nodes(face).compactMap { if case .icon(let key, _, _) = $0 { return key } else { return nil } }.first
      return icon.flatMap { ["minus", "plus"].contains($0) ? ($0, command) : nil }
    }
  }

  private func level(_ value: Double?, cell: LevelCell = .row) throws -> [(String, WidgetCommand?)] {
    let device = try LevelInterpreterTests.device("light", slot: "hub-a") { tile in
      guard var secondary = tile["secondary"] as? [[String: Any]], !secondary.isEmpty else { return }
      secondary[0]["value"] = value ?? NSNull()
      tile["secondary"] = secondary
    }
    return stepper(draw(device, cell, width: cell == .row ? 364 : 170))
  }

  func testAStepperStepsFromTheValueByTheButtonStepAndStampsTheHub() throws {
    let found = try level(60)
    XCTAssertEqual(found.map { $0.0 }, ["minus", "plus"])
    XCTAssertEqual(found[0].1?.operand, .number(50))
    XCTAssertEqual(found[1].1?.operand, .number(70))
    XCTAssertEqual(found[0].1?.slot, "hub-a")
    XCTAssertEqual(found[0].1?.action, "setLevel")
  }

  func testAStepperClampsToTheRange() throws {
    XCTAssertEqual(try level(95)[1].1?.operand, .number(100))
    XCTAssertEqual(try level(4)[0].1?.operand, .number(0))
  }

  func testAStepperWithNoValueIsDisabledAndRunsNothing() throws {
    let found = try level(nil)
    XCTAssertEqual(found.count, 2)
    XCTAssertTrue(found.allSatisfy { $0.1 == nil })
  }

  func testASmallCellCarriesOneStepperAtMost() throws {
    XCTAssertEqual(try level(60, cell: .small).count, 2)
  }

  func testADeepLinkCarriesAKnownConfirmWordAndLeavesAnUnknownOneOut() throws {
    let ref = WidgetCommandRef.device(103)
    let known = WidgetCommand(ref: ref, action: "device.open", confirm: "garage-close")
    XCTAssertEqual(WidgetDeepLink.url(for: known, scheme: "app")?.query, "confirm=garage-close")
    let unknown = WidgetCommand(ref: ref, action: "device.open", confirm: "self-destruct")
    XCTAssertNil(WidgetDeepLink.url(for: unknown, scheme: "app")?.query)
  }

  func testEveryConfirmWordTheHubNamesHasADeepLinkWord() {
    XCTAssertEqual(LevelData.confirmWord(.garageClose), "garage-close")
    XCTAssertEqual(LevelData.confirmWord(.siren), "siren")
    XCTAssertNil(LevelData.confirmWord(.other))
  }
}
