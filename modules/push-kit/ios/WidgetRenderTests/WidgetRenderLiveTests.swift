import AppKit
import Foundation
import SwiftUI
import Testing

@testable import PushKitCore
@testable import WidgetViews

// The Live Activity's layouts (planning#1596): the very views the extension shows, over stand-ins of the Lock Screen, the
// Island and the Watch. The PNGs are written only when WIDGET_RENDER_OUT is set; the size checks always run. The time bar is a
// stand-in here (`LiveBar`): the native one, which moves by itself, cannot be drawn off a device. All data is invented.

/// iOS cuts a card taller than this.
private let tallest: CGFloat = 160
/// The Lock Screen's card on a 393 pt wide iPhone, and on the narrowest one that runs iOS 18.
private let usual: CGFloat = 371
private let narrow: CGFloat = 351

private let now = Date()
private func ago(_ minutes: Double) -> Date { now.addingTimeInterval(-minutes * 60) }
private func ahead(_ minutes: Double) -> Date { now.addingTimeInterval(minutes * 60 + 10) }

private let washer = LiveItem(
  id: "1", title: "Lavatrice", subtitle: "Cotone 40° · Centrifuga", icon: "washing-machine", startedAt: ago(48), endsAt: ahead(42))
private let dryer = LiveItem(
  id: "2", title: "Asciugatrice", icon: "wind", startedAt: ago(37), note: "Non comunica la fine. Ultimo ciclo: 1 h 50 min.")
private let mower = LiveItem(id: "3", title: "Tosaerba", subtitle: "Taglio", icon: "tractor", startedAt: ago(30), fraction: 0.64)
private let done = LiveItem(
  id: "1", title: "Lavatrice", icon: "washing-machine", state: .done, startedAt: ago(100), endsAt: ago(10), note: "0,8 kWh")
private let overdue = LiveItem(id: "1", title: "Lavatrice", icon: "washing-machine", startedAt: ago(95), endsAt: ago(5))
private let long = LiveItem(
  id: "4", title: "Lavastoviglie della cucina al piano di sopra", subtitle: "Programma intensivo con asciugatura extra",
  icon: "washing-machine", startedAt: ago(20), endsAt: ahead(100), endIsEstimate: true)

private struct Case {
  let name: String
  let items: [LiveItem]
  var more = 0
  var hide = false
  var at = now
}

private let cases = [
  Case(name: "time", items: [washer]), Case(name: "elapsed", items: [dryer]), Case(name: "fraction", items: [mower]),
  Case(name: "done", items: [done]), Case(name: "waiting", items: [overdue], at: ago(33)), Case(name: "long", items: [long]),
  Case(name: "list", items: [washer, mower, dryer]), Case(name: "list-more", items: [long, mower, dryer], more: 2),
  Case(name: "hidden", items: [washer], hide: true),
]

private func paints(_ value: Case, _ palette: Palette) -> [LivePaint] {
  let document = LiveDocument(group: "devices", at: value.at, more: value.more, items: value.items, hideNames: value.hide)
  return value.items.map {
    LivePaint(look: LiveLook.make($0, document: document, now: now, isStale: false, preferredLanguages: ["it"]), palette: palette)
  }
}

@ViewBuilder
private func card(_ value: Case, _ palette: Palette) -> some View {
  let rows = paints(value, palette)
  if rows.count == 1 {
    LiveTimeCard(paint: rows[0], now: now)
  } else {
    LiveListCard(
      rows: rows, more: value.more > 0 ? LiveWords(languages: ["it"]).text("more", ["count": String(value.more)]) : nil,
      palette: palette, now: now)
  }
}

@MainActor
private func height(_ view: some View, width: CGFloat) -> CGFloat {
  NSHostingController(rootView: view.frame(width: width).fixedSize(horizontal: false, vertical: true)).view.fittingSize.height
}

/// The Island as the drawings show it: the parts in the regions iOS gives them. The regions' own margins are the system's.
private struct Island: View {
  let paint: LivePaint

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack(spacing: 0) {
        LiveCompactLeading(paint: paint)
        Spacer()
        LiveCompactTrailing(paint: paint, now: now)
      }
      .padding(.horizontal, 10).frame(width: 230, height: 36.67).background(.black, in: Capsule())
      LiveRing(paint: paint, now: now).frame(width: 36.67, height: 36.67).background(.black, in: Circle())
      VStack(spacing: 8) {
        HStack(alignment: .top) {
          LiveTile(paint: paint, side: 40).padding(.leading, 4)
          Spacer()
          LiveExpandedTrailing(paint: paint, now: now)
        }
        LiveExpandedBottom(paint: paint, now: now)
      }
      .padding(18).frame(width: usual).background(.black, in: RoundedRectangle(cornerRadius: 40, style: .continuous))
    }
  }
}

@MainActor
@Suite struct WidgetRenderLiveTests {
  @Test(arguments: [usual, narrow]) func everyCardFitsTheHeightIOSAllows(width: CGFloat) {
    for value in cases {
      #expect(height(card(value, .dark), width: width) <= tallest, "\(value.name)")
    }
    #expect(height(LiveUnreadableCard(palette: .dark), width: width) <= tallest)
  }

  @Test func theWatchCardFitsTheSmartStack() {
    for value in cases {
      let lead = LiveDocument(group: "g", at: value.at, items: value.items).lead
      guard let index = value.items.firstIndex(where: { $0 == lead }) else { continue }
      #expect(height(LiveSmallCard(paint: paints(value, .dark)[index], now: now), width: 172) <= 80.5, "\(value.name)")
    }
  }

  @Test func everyIconTheLooksChooseIsInTheCatalog() {
    for icon in ["check", "triangle-alert", "house"] { #expect(CatalogIcons.path(for: icon) != nil, "\(icon)") }
  }

  @Test func pictures() throws {
    guard let out = ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] else { return }
    let folder = URL(fileURLWithPath: out)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    for (scheme, palette) in [("dark", Palette.dark), ("light", Palette.light)] {
      let sheet = VStack(spacing: 12) {
        ForEach(cases.indices, id: \.self) { index in
          card(cases[index], palette).frame(width: usual)
            .background(palette.surface.swiftUI, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
        }
        LiveUnreadableCard(palette: palette).frame(width: usual)
          .background(palette.surface.swiftUI, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
      }
      .padding(14).background(Color(white: scheme == "dark" ? 0.25 : 0.75))
      try writePNG(sheet, to: folder.appendingPathComponent("live-lock-\(scheme).png"))
    }
    let islands = VStack(alignment: .leading, spacing: 24) {
      ForEach([0, 1, 2, 3, 4, 5, 8], id: \.self) { index in Island(paint: paints(cases[index], .dark)[0]) }
    }
    .padding(20).background(Color(white: 0.85))
    try writePNG(islands, to: folder.appendingPathComponent("live-island.png"))
    let watch = VStack(spacing: 10) {
      ForEach([0, 1, 2, 3, 4, 5, 8], id: \.self) { index in
        LiveSmallCard(paint: paints(cases[index], .dark)[0], now: now).frame(width: 194)
          .background(Color(white: 0.13), in: RoundedRectangle(cornerRadius: 20, style: .continuous))
      }
    }
    .padding(10).background(.black)
    try writePNG(watch, to: folder.appendingPathComponent("live-watch.png"))
  }
}
