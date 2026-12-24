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
  private func image(format: DevicesGridFormat, size: LevelWidgetSize, frame: CGSize, devices: Int) throws -> (NSBitmapImageRep, LevelWidgetPlan) {
    let all = try widgetDevices()
    let picked = Array((all + all + all).prefix(devices))
    let plan = LevelWidgetPlan.make(kind: .grid, format: format, size: size, frame: frame, devices: picked.count)
    let view = devicesWidget(.grid, size, format: format, frame: frame, devices: picked).environment(\.colorScheme, .dark)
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

  @Test("the count of what does not fit is drawn under the last row, and the rows end above it; nothing is there when all fit")
  @MainActor
  func theCountSitsUnderTheRows() throws {
    for (size, frame) in [(LevelWidgetSize.medium, LevelFrame.phone390.medium), (.large, LevelFrame.phone390.large)] {
      for format in DevicesGridFormat.allCases {
        let capacity = LevelWidgetPlan.make(kind: .grid, format: format, size: size, frame: frame, devices: 100).capacity
        for (devices, said) in [(capacity, false), (capacity + 3, true)] {
          let (picture, plan) = try image(format: format, size: size, frame: frame, devices: devices)
          let strip = Int(((plan.grid.height - plan.grid.footerHeight) * Self.scale).rounded(.up))
          let columns = (strip..<picture.pixelsHigh).flatMap { y in (0..<picture.pixelsWide).filter { drawn(picture, $0, y) } }
          #expect(columns.isEmpty == !said, "\(size) \(format) \(devices) devices")
          guard said, let left = columns.min(), let right = columns.max() else { continue }
          // A short word in the middle, not the lower edge of a row that ran into the strip.
          #expect(Double(right - left) / Self.scale < 30, "\(size) \(format): \(left)...\(right)")
          #expect(abs(Double(left + right) / 2 / Self.scale - plan.grid.width / 2) < 2, "\(size) \(format): \(left)...\(right)")
        }
      }
    }
  }

  @Test("a lone Large Compact cell is exactly its slot: nothing stretches into the spare rows or the second column")
  @MainActor
  func aCellNeverStretches() throws {
    let frame = LevelFrame.phone390.large
    let (picture, plan) = try image(format: .narrow, size: .large, frame: frame, devices: 1)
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
    for (format, size, frame) in [
      (DevicesGridFormat.narrow, LevelWidgetSize.large, LevelFrame.phone390.large), (.wide, .medium, LevelFrame.phone390.medium),
      (.squares, .medium, LevelFrame.phone390.medium),
    ] {
      let (picture, plan) = try image(format: format, size: size, frame: frame, devices: 2)
      let found = try #require(extent(picture))
      #expect(Double(found.top) / Self.scale >= LevelGrid.marginTop - 0.5, "\(format) \(size): content at \(Double(found.top) / Self.scale)")
      var left = picture.pixelsWide
      for y in 0..<picture.pixelsHigh { for x in 0..<left where drawn(picture, x, y) { left = x; break } }
      #expect(Double(left) / Self.scale >= LevelGrid.marginSide - 0.5, "\(format) \(size): left edge at \(Double(left) / Self.scale)")
      #expect(plan.grid.cellWidth() * Double(plan.grid.columns) + LevelGrid.spacing * Double(plan.grid.columns - 1) + 2 * LevelGrid.marginSide == plan.grid.width)
    }
  }
}
