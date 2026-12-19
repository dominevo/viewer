import Foundation

@testable import PushKitCore

/// A source that answers from a table: test only, never compiled into an extension.
struct FixtureWidgetValueSource: WidgetValueSource {
  private let table: [WidgetBinding: WidgetValue]

  init(_ table: [WidgetBinding: WidgetValue]) { self.table = table }

  func values(for bindings: [WidgetBinding]) async -> [WidgetValue] {
    bindings.map { table[$0] ?? .missing(.noValue) }
  }
}

/// Designs and values the tests draw. Never compiled into an extension: a widget with no data shows nothing, not these.
enum WidgetFixtures {
  private static let all: [WidgetFamilyName] = [.small, .accessoryCircular, .accessoryRectangular, .accessoryInline]

  private static let door = WidgetBinding(key: "main", deviceId: 101, cap: "lock")
  private static let temperature = WidgetBinding(key: "main", deviceId: 102, path: "temperature")
  private static let level = WidgetBinding(key: "main", deviceId: 103, path: "level")
  private static let capacity = WidgetBinding(key: "max", deviceId: 103, path: "capacity")

  static let designs: [WidgetDesign] = [
    WidgetDesign(
      id: "fixture-front-door", name: "Front door", families: all, template: .deviceState, bindings: [door],
      style: WidgetStyle(category: "lock", icon: "lock"), tap: .primaryAction),
    WidgetDesign(
      id: "fixture-temperature", name: "Living room", families: all, template: .value, bindings: [temperature],
      style: WidgetStyle(category: "climate", icon: "thermometer"), format: WidgetFormat(unit: "°C", precision: 1),
      tap: .openDevice),
    WidgetDesign(
      id: "fixture-tank", name: "Tank", families: all, template: .gauge, bindings: [level, capacity],
      style: WidgetStyle(category: "sensor", icon: "droplet"), format: WidgetFormat(precision: 0),
      range: WidgetRange(min: .fixed(0), max: .device(capacity)), tap: .openDevice),
  ]

  static let source = FixtureWidgetValueSource([
    door: WidgetValue(value: .text("locked")),
    temperature: WidgetValue(
      value: .number(21.5), quantity: "temperature", display: WidgetValueDisplay(unit: "°C", precision: 1)),
    level: WidgetValue(value: .number(512), quantity: nil),
    capacity: WidgetValue(value: .number(1000), quantity: nil),
  ])

  /// The real v1 list the published schema accepts (`src/widgets/__tests__/write-widget-designs.spec.ts` parses the same
  /// file with `WidgetDesignListSchema`). Read from the source tree, so the Swift decoder and the schema share one fixture.
  static func publishedV1(file: StaticString = #filePath) throws -> Data {
    let url = URL(fileURLWithPath: "\(file)").deletingLastPathComponent().appendingPathComponent("Fixtures/widget-designs-v1.json")
    return try Data(contentsOf: url)
  }
}
