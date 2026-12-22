import AppKit
import SwiftUI
import Testing

@testable import PushKitCore
@testable import WatchCore
@testable import WidgetViews

// The Devices grid's fixed slots and margin (planning#1417, #1430), proved on the real `LevelGridView` and a rendered image: a
// cell is exactly its slot, the spare space around it stays empty, and the grid starts 10 pt below the widget's top edge.

@Suite("Widget render grid layout")
struct WidgetRenderGridLayoutTests {
  private static let scale = 2.0

  @MainActor
  private func image(kind: LevelWidgetKind, density: LevelWidgetDensity, size: LevelWidgetSize, frame: CGSize, devices: Int) throws -> (NSBitmapImageRep, LevelWidgetPlan) {
    let all = try widgetDevices()
    let plan = LevelWidgetPlan.make(kind: kind, density: density, size: size, frame: frame, devices: devices)
    let view = devicesWidget(kind, density, size, frame: frame, devices: Array(all.prefix(devices))).environment(\.colorScheme, .dark)
    let renderer = ImageRenderer(content: view)
    renderer.scale = Self.scale
    return (NSBitmapImageRep(cgImage: try #require(renderer.cgImage)), plan)
  }

  private func drawn(_ image: NSBitmapImageRep, _ x: Int, _ y: Int) -> Bool {
    (image.colorAt(x: x, y: y)?.alphaComponent ?? 0) > 0.05
  }

  /// The first and last pixel row, and the last pixel column, that carry anything.
  private func extent(_ image: NSBitmapImageRep) -> (top: Int, bottom: Int, right: Int)? {
    var top: Int?
    var bottom = 0
    var right = 0
    for y in 0..<image.pixelsHigh {
      for x in 0..<image.pixelsWide where drawn(image, x, y) {
        top = top ?? y
        bottom = y
        right = max(right, x)
      }
    }
    return top.map { ($0, bottom, right) }
  }

  @Test("a lone Large extended cell is exactly its slot: nothing stretches into the spare rows or the second column")
  @MainActor
  func aCellNeverStretches() throws {
    let frame = LevelFrame.phone390.large
    let (picture, plan) = try image(kind: .grid, density: .extended, size: .large, frame: frame, devices: 1)
    let found = try #require(extent(picture))
    let slotBottom = LevelGrid.marginTop + plan.grid.cellHeight(.row)
    let slotRight = LevelGrid.marginSide + plan.grid.cellWidth()
    #expect(Double(found.bottom + 1) / Self.scale <= slotBottom + 0.5, "content ends at \(Double(found.bottom + 1) / Self.scale), slot at \(slotBottom)")
    #expect(Double(found.right + 1) / Self.scale <= slotRight + 0.5, "content ends at \(Double(found.right + 1) / Self.scale), slot at \(slotRight)")
    // The action strip is pinned to the slot's own bottom, so the content reaches it.
    #expect(Double(found.bottom + 1) / Self.scale >= slotBottom - 6, "content ends at \(Double(found.bottom + 1) / Self.scale), slot at \(slotBottom)")
  }

  @Test("the grid starts 10 pt below the widget's top edge and 12 pt in from its sides")
  @MainActor
  func theWidgetKeepsItsOwnMargin() throws {
    for (kind, density, size, frame) in [
      (LevelWidgetKind.grid, LevelWidgetDensity.extended, LevelWidgetSize.large, LevelFrame.phone390.large),
      (.grid, .compact, .medium, LevelFrame.phone390.medium),
    ] {
      let (picture, plan) = try image(kind: kind, density: density, size: size, frame: frame, devices: 4)
      let found = try #require(extent(picture))
      #expect(Double(found.top) / Self.scale >= LevelGrid.marginTop - 0.5, "\(density) \(size): content at \(Double(found.top) / Self.scale)")
      var left = picture.pixelsWide
      for y in 0..<picture.pixelsHigh { for x in 0..<left where drawn(picture, x, y) { left = x; break } }
      #expect(Double(left) / Self.scale >= LevelGrid.marginSide - 0.5, "\(density) \(size): left edge at \(Double(left) / Self.scale)")
      #expect(plan.grid.cellWidth() * Double(plan.grid.columns) + LevelGrid.spacing * Double(plan.grid.columns - 1) + 2 * LevelGrid.marginSide == plan.grid.width)
    }
  }
}
