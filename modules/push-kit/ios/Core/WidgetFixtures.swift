import Foundation

/// Designs and values the widget draws until the hub endpoint (`viewer.widgets`, `deviceTiles.readValues`) exists.
/// planning#1353: replaced by the hub client; nothing else reads this.
public enum WidgetFixtures {
  private static let all: [WidgetFamilyName] = [.systemSmall, .accessoryCircular, .accessoryRectangular, .accessoryInline]

  public static let designs: [WidgetDesign] = [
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

  public static let source = FixtureWidgetValueSource([
    WidgetBinding(deviceId: 1, cap: "lock"): WidgetValue(value: .text("locked")),
    WidgetBinding(deviceId: 2, path: "temperature"): WidgetValue(
      value: .number(21.5), quantity: "temperature", display: WidgetValueDisplay(unit: "°C", precision: 1)),
    WidgetBinding(deviceId: 3, path: "level"): WidgetValue(value: .number(640), quantity: nil),
    WidgetBinding(deviceId: 3, path: "capacity"): WidgetValue(value: .number(1000), quantity: nil),
  ])
}
