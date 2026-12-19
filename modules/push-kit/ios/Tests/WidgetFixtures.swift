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
  private static let all: [WidgetFamilyName] = [.systemSmall, .accessoryCircular, .accessoryRectangular, .accessoryInline]

  static let designs: [WidgetDesign] = [
    WidgetDesign(
      id: "fixture-front-door", name: "Front door", families: all, template: .deviceState,
      bindings: [WidgetDesign.primaryKey: WidgetBinding(deviceId: 1, cap: "lock")],
      style: WidgetStyle(category: "lock", icon: "lock"), tap: .primaryAction),
    WidgetDesign(
      id: "fixture-temperature", name: "Living room", families: all, template: .value,
      bindings: [WidgetDesign.primaryKey: WidgetBinding(deviceId: 2, path: "temperature")],
      style: WidgetStyle(category: "climate", icon: "thermometer"), format: WidgetFormat(unit: "°C", precision: 1),
      tap: .openDevice),
    WidgetDesign(
      id: "fixture-tank", name: "Tank", families: all, template: .gauge,
      bindings: [WidgetDesign.primaryKey: WidgetBinding(deviceId: 3, path: "level")],
      style: WidgetStyle(category: "sensor", icon: "droplet"), format: WidgetFormat(precision: 0),
      range: WidgetRange(min: .fixed(0), max: .device(WidgetBinding(deviceId: 3, path: "capacity"))), tap: .openDevice),
  ]

  static let source = FixtureWidgetValueSource([
    WidgetBinding(deviceId: 1, cap: "lock"): WidgetValue(value: .text("locked")),
    WidgetBinding(deviceId: 2, path: "temperature"): WidgetValue(
      value: .number(21.5), quantity: "temperature", display: WidgetValueDisplay(unit: "°C", precision: 1)),
    WidgetBinding(deviceId: 3, path: "level"): WidgetValue(value: .number(512), quantity: nil),
    WidgetBinding(deviceId: 3, path: "capacity"): WidgetValue(value: .number(1000), quantity: nil),
  ])
}
