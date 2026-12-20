import Foundation
import Testing

@testable import PushKitCore

// The widget variants (planning#1412, phase 1): the gauge and sparkline styles, the design's place, the user-picked
// zone thresholds and the trend. The data is neutral.

private let en = ["en"]
private let locale = Locale(identifier: "en_US")

private func decode(_ json: String) throws -> WidgetDesign {
  try JSONDecoder.widget().decode(WidgetDesign.self, from: Data(json.utf8))
}

private func node(_ json: String) throws -> WidgetNode {
  try JSONDecoder.widget().decode(WidgetNode.self, from: Data(json.utf8))
}

private func document(place: String? = "home", sources: String = "[]", tree: String = #"{"kind":"spacer"}"#) -> String {
  let placed = place.map { #""place":"\#($0)","# } ?? ""
  return #"{"version":2,\#(placed)"id":"v","name":"V","families":["small"],"sources":\#(sources),"sizes":{"small":\#(tree)}}"#
}

private let temperature =
  #"[{"key":"main","kind":"device","deviceId":1,"path":"temperature","format":{"unit":"°C","precision":1},"#
  + #""range":{"min":{"kind":"fixed","value":14},"max":{"kind":"fixed","value":23},"#
  + #""zones":[{"kind":"fixed","value":18},{"kind":"fixed","value":21}]}}]"#

private func reading(series: [Double]? = nil, trend: WidgetValueTrend? = nil) -> WidgetValue {
  WidgetValue(
    value: .number(21.5), quantity: "temperature", display: WidgetValueDisplay(unit: "°C", precision: 1), series: series, trend: trend)
}

private func interpreter(_ design: WidgetDesign, _ value: WidgetValue?) -> WidgetInterpreter {
  WidgetInterpreter(design: design, data: WidgetData(values: value.map { ["main": $0] } ?? [:]), locale: locale, languages: en)
}

private func flatten(_ draw: WidgetDraw) -> [WidgetDraw] {
  switch draw {
  case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return [draw] + children.flatMap(flatten)
  case .slot(_, let child): return flatten(child)
  case .gauge(_, _, _, _, let center): return [draw] + (center.map(flatten) ?? [])
  case .button(_, _, let child): return [draw] + flatten(child)
  default: return [draw]
  }
}

private func texts(_ draw: WidgetDraw) -> [String] {
  flatten(draw).compactMap { if case .text(let value, _, _, _, _, _) = $0 { return value } else { return nil } }
}

@Suite("Widget variants: the model")
struct WidgetVariantModelTests {
  @Test("the gauge styles and the marker round trip; a style this build does not know is the ring")
  func gaugeStyles() throws {
    for style in [WidgetGaugeStyle.ring, .bar, .full, .zones] {
      let read = try node(#"{"kind":"gauge","bind":"main","style":"\#(style.rawValue)","marker":true}"#)
      guard case .gauge(_, let got, _, _, _, let marker, _) = read else { Issue.record("not a gauge"); return }
      #expect(got == style)
      #expect(marker)
      let back = try JSONDecoder().decode(WidgetNode.self, from: JSONEncoder().encode(read))
      #expect(back == read)
    }
    guard case .gauge(_, let unknown, _, _, _, let marker, _) = try node(#"{"kind":"gauge","bind":"main","style":"spiral"}"#) else {
      Issue.record("not a gauge"); return
    }
    #expect(unknown == .ring)
    #expect(!marker)
  }

  @Test("the sparkline styles round trip; a style this build does not know is the line")
  func sparklineStyles() throws {
    for style in [WidgetSparklineStyle.line, .area, .extremes, .bars] {
      let read = try node(#"{"kind":"sparkline","bind":"main","style":"\#(style.rawValue)"}"#)
      guard case .sparkline(_, _, _, let got) = read else { Issue.record("not a sparkline"); return }
      #expect(got == style)
      #expect(try JSONDecoder().decode(WidgetNode.self, from: JSONEncoder().encode(read)) == read)
    }
    guard case .sparkline(_, _, _, let unknown) = try node(#"{"kind":"sparkline","bind":"main","style":"pie"}"#) else {
      Issue.record("not a sparkline"); return
    }
    #expect(unknown == .line)
  }

  @Test("the place is part of the design and survives a round trip", arguments: [WidgetPlace.home, .lock, .watch])
  func place(place: WidgetPlace) throws {
    let design = try decode(document(place: place.rawValue))
    #expect(design.place == place)
    #expect(try JSONDecoder.widget().decode(WidgetDesign.self, from: JSONEncoder().encode(design)) == design)
  }

  @Test("a design without a place, or with a place this build does not know, stays in the list as a refused notice")
  func noPlaceIsRefused() throws {
    let json = #"{"designs":[\#(document(place: nil)),\#(document(place: "tv")),\#(document(place: "lock"))]}"#
    let list = try #require(WidgetDesignList.decode(Data(json.utf8)))
    #expect(list.designs.count == 3)
    #expect(list.designs.map(\.sizes.isEmpty) == [true, true, false])
    #expect(list.designs.map(\.id) == ["v", "v", "v"])
  }

  @Test("a missing place and an unknown place are told apart")
  func placeRefusalReasons() throws {
    func refusal(_ place: String?) throws -> WidgetDesignRefusal? {
      do { _ = try JSONDecoder.widget().decode(WidgetDesign.self, from: Data(document(place: place).utf8)) } catch let error as WidgetDesignRefusal { return error }
      return nil
    }
    #expect(try refusal(nil) == .noPlace)
    #expect(try refusal("tv") == .unknownPlace("tv"))
    #expect(WidgetDesignRefusal.noPlace.reason != WidgetDesignRefusal.unknownPlace("tv").reason)
  }

  @Test("zone thresholds keep the order they were written in, ends fixed or from another source")
  func zonesKeepOrder() throws {
    let source = #"[{"key":"main","kind":"device","range":{"min":{"kind":"fixed","value":0},"zones":[{"kind":"source","key":"hi"},{"kind":"fixed","value":3}]}}]"#
    let range = try #require(try decode(document(sources: source)).sources.first?.range)
    #expect(range.zones == [.source("hi"), .fixed(3)])
  }

  @Test("a zone list with one end this build cannot read is no zone list at all")
  func unreadableZoneEnd() throws {
    let source = #"[{"key":"main","kind":"device","range":{"zones":[{"kind":"fixed","value":3},{"kind":"curve"}]}}]"#
    #expect(try decode(document(sources: source)).sources.first?.range?.zones == nil)
  }

  @Test("a source carries the trend window; a window this build does not know is none")
  func trendWindow() throws {
    for window in [WidgetTrendWindow.m15, .h1, .h3, .h24] {
      let source = #"[{"key":"main","kind":"device","trendWindow":"\#(window.rawValue)"}]"#
      let read = try decode(document(sources: source)).sources.first
      #expect(read?.trendWindow == window)
    }
    let unknown = #"[{"key":"main","kind":"device","trendWindow":"2d"}]"#
    #expect(try decode(document(sources: unknown)).sources.first?.trendWindow == nil)
  }

  @Test("a value reads the hub's trend, and a trend it cannot read is absent, never a zero")
  func valueTrend() throws {
    let ok = try JSONDecoder().decode(WidgetValue.self, from: Data(#"{"value":21.5,"trend":{"delta":0.8,"window":"1h","from":20.7}}"#.utf8))
    #expect(ok.trend == WidgetValueTrend(delta: 0.8, window: .h1, from: 20.7))
    let bad = try JSONDecoder().decode(WidgetValue.self, from: Data(#"{"value":21.5,"trend":{"delta":0.8,"window":"9y","from":20.7}}"#.utf8))
    #expect(bad.trend == nil)
    #expect(try JSONDecoder().decode(WidgetValue.self, from: Data(#"{"value":21.5}"#.utf8)).trend == nil)
  }
}

@Suite("Widget variants: the interpreter")
struct WidgetVariantInterpreterTests {
  private func design(_ tree: String) throws -> WidgetDesign { try decode(document(sources: temperature, tree: tree)) }

  private func draw(_ tree: String, _ value: WidgetValue? = reading()) throws -> [WidgetDraw] {
    flatten(interpreter(try design(tree), value).draw(.small))
  }

  @Test("min and max read the range ends in the display unit; an end that cannot be read is the dash")
  func rangeEndsAsText() throws {
    let tree = #"{"kind":"row","children":[{"kind":"text","bind":"main.min"},{"kind":"text","bind":"main.max"}]}"#
    #expect(try draw(tree).compactMap { if case .text(let t, _, _, _, _, _) = $0 { return t } else { return nil } } == ["14.0", "23.0"])
    let open = #"[{"key":"main","kind":"device","range":{"min":{"kind":"source","key":"gone"},"max":{"kind":"fixed","value":23}}}]"#
    let found = interpreter(try decode(document(sources: open, tree: tree)), reading()).draw(.small)
    #expect(texts(found) == [WidgetFormatter.dash, "23.0"])
  }

  @Test("zones split the range at the thresholds: 14..23 with [18, 21] is info, success, danger")
  func zonesFromThresholds() throws {
    let nodes = try draw(#"{"kind":"gauge","bind":"main","style":"zones"}"#)
    guard case .gauge(_, let look, _, _, _)? = nodes.first(where: { if case .gauge = $0 { return true } else { return false } }) else {
      Issue.record("no gauge"); return
    }
    #expect(look.style == .zones)
    #expect(look.zones.map(\.role) == [.info, .success, .danger])
    let starts: [Double] = [0, 4.0 / 9, 7.0 / 9]
    #expect(look.zones.map(\.from) == starts)
    let ends: [Double] = [4.0 / 9, 7.0 / 9, 1]
    #expect(look.zones.map(\.to) == ends)
  }

  @Test("a threshold outside the range is clamped to its edge")
  func zonesClamp() throws {
    let wide = #"[{"key":"main","kind":"device","range":{"min":{"kind":"fixed","value":14},"max":{"kind":"fixed","value":23},"zones":[{"kind":"fixed","value":5},{"kind":"fixed","value":99}]}}]"#
    let drawn = flatten(interpreter(try decode(document(sources: wide, tree: #"{"kind":"gauge","bind":"main","style":"zones"}"#)), reading()).draw(.small))
    guard case .gauge(_, let look, _, _, _)? = drawn.first else { Issue.record("no gauge"); return }
    #expect(look.zones.map(\.from) == [0, 0, 1])
    #expect(look.zones.map(\.to) == [0, 1, 1])
  }

  @Test("a threshold that cannot be read leaves the gauge with no zones, never a guessed split")
  func zonesNeedEveryThreshold() throws {
    let open = #"[{"key":"main","kind":"device","range":{"min":{"kind":"fixed","value":14},"max":{"kind":"fixed","value":23},"zones":[{"kind":"fixed","value":18},{"kind":"source","key":"gone"}]}}]"#
    let drawn = flatten(interpreter(try decode(document(sources: open, tree: #"{"kind":"gauge","bind":"main","style":"zones"}"#)), reading()).draw(.small))
    guard case .gauge(_, let look, _, _, _)? = drawn.first else { Issue.record("no gauge"); return }
    #expect(look.zones.isEmpty)
  }

  @Test("the arc marker travels to the host")
  func marker() throws {
    let nodes = try draw(#"{"kind":"gauge","bind":"main","style":"ring","marker":true}"#)
    guard case .gauge(_, let look, _, _, _)? = nodes.first else { Issue.record("no gauge"); return }
    #expect(look.marker)
  }

  @Test("a sparkline keeps its style and finds the first minimum and the last maximum")
  func sparklineExtremes() throws {
    let series: [Double] = [3, 1, 1, 5, 5, 2]
    let nodes = try draw(#"{"kind":"sparkline","bind":"main","style":"extremes"}"#, reading(series: series))
    guard case .sparkline(let line, _, _)? = nodes.first(where: { if case .sparkline = $0 { return true } else { return false } }) else {
      Issue.record("no sparkline"); return
    }
    #expect(line.style == .extremes)
    #expect(line.points == series)
    #expect(line.low?.index == 1)
    #expect(line.high?.index == 4)
  }

  @Test("an empty series draws the dash notice, never a flat line at zero", arguments: ["line", "area", "extremes", "bars"])
  func emptySeries(style: String) throws {
    let tree = #"{"kind":"sparkline","bind":"main","style":"\#(style)"}"#
    #expect(try draw(tree, reading(series: [])) == [.notice(WidgetFormatter.dash)])
    #expect(try draw(tree, reading(series: nil)) == [.notice(WidgetFormatter.dash)])
  }

  @Test("the trend reads as signed text with its window, an arrow and an ink")
  func trendPresent() throws {
    let trend = WidgetValueTrend(delta: 0.8, window: .h1, from: 20.7)
    let row = #"{"kind":"column","children":[{"kind":"icon","bind":"main.trendIcon"},{"kind":"text","bind":"main.trend","inkBind":"main.trendInk"}]}"#
    let top = interpreter(try design(row), reading(trend: trend)).draw(.small)
    let drawn = flatten(top)
    #expect(texts(top) == ["+0.8°C vs 1 h ago"])
    #expect(drawn.contains(.icon(key: "trending-up", size: .m, ink: .foreground)))
    let fallTop = interpreter(try design(row), reading(trend: WidgetValueTrend(delta: -1.5, window: .h24, from: 23))).draw(.small)
    let falling = flatten(fallTop)
    #expect(texts(fallTop) == ["-1.5°C vs 24 h ago"])
    #expect(falling.contains(.icon(key: "trending-down", size: .m, ink: .foreground)))
  }

  @Test("a trend the hub did not send draws nothing: the row guarded by hasTrend is not drawn")
  func trendAbsent() throws {
    let row = #"{"kind":"column","children":[{"kind":"text","text":"T"},{"kind":"row","showIf":"main.hasTrend","children":[{"kind":"text","bind":"main.trend"}]}]}"#
    #expect(texts(interpreter(try design(row), reading()).draw(.small)) == ["T"])
    let shown = interpreter(try design(row), reading(trend: WidgetValueTrend(delta: 0, window: .m15, from: 21.5))).draw(.small)
    #expect(texts(shown) == ["T", "0.0°C vs 15 min ago"])
  }

  @Test("the trend text is translated")
  func trendItalian() throws {
    let trend = WidgetValueTrend(delta: 0.8, window: .h3, from: 20.7)
    let it = WidgetInterpreter(
      design: try design(#"{"kind":"text","bind":"main.trend"}"#), data: WidgetData(values: ["main": reading(trend: trend)]), locale: locale,
      languages: ["it"])
    #expect(texts(it.draw(.small)) == ["+0.8°C rispetto a 3 h fa"])
  }
}

@Suite("Widget variants: the gauge colour scale")
struct WidgetGaugeScaleTests {
  private let palette = Palette.dark

  private func scale(_ mode: WidgetGaugeScaleMode = .gradient, mid: PaletteRole? = nil) -> DrawGaugeScale {
    DrawGaugeScale(mode: mode, from: .info, mid: mid, to: .danger)
  }

  @Test("a scale on a gauge node round trips; a mode this build does not know drops the scale")
  func scaleCodable() throws {
    let json = #"{"kind":"gauge","bind":"main","style":"ring","scale":{"mode":"value","from":"info","mid":"warning","to":"danger"}}"#
    let read = try node(json)
    guard case .gauge(_, _, _, _, _, _, let got) = read else { Issue.record("not a gauge"); return }
    #expect(got == WidgetGaugeScale(mode: .value, from: "info", mid: "warning", to: "danger"))
    #expect(try JSONDecoder.widget().decode(WidgetNode.self, from: JSONEncoder().encode(read)) == read)
    let odd = try node(#"{"kind":"gauge","bind":"main","scale":{"mode":"rainbow","from":"info","to":"danger"}}"#)
    guard case .gauge(_, _, _, _, _, _, let none) = odd else { Issue.record("not a gauge"); return }
    #expect(none == nil)
  }

  @Test("without a mid the scale runs from the first role at 0 to the last at 1")
  func twoStops() {
    let from = PaletteRole.info.color(in: palette), to = PaletteRole.danger.color(in: palette)
    #expect(scale().color(at: 0, in: palette) == from)
    #expect(scale().color(at: 1, in: palette) == to)
    #expect(scale().color(at: 0.5, in: palette) == to.mixed(over: from, amount: 0.5))
  }

  @Test("with a mid the scale passes through it at 0.5")
  func threeStops() {
    let withMid = scale(mid: .warning)
    let mid = PaletteRole.warning.color(in: palette)
    #expect(withMid.color(at: 0, in: palette) == PaletteRole.info.color(in: palette))
    #expect(withMid.color(at: 0.5, in: palette) == mid)
    #expect(withMid.color(at: 1, in: palette) == PaletteRole.danger.color(in: palette))
    #expect(withMid.color(at: 0.75, in: palette) == PaletteRole.danger.color(in: palette).mixed(over: mid, amount: 0.5))
  }

  @Test("a position outside the range is clamped to the ends")
  func clamped() {
    #expect(scale().color(at: -3, in: palette) == scale().color(at: 0, in: palette))
    #expect(scale().color(at: 7, in: palette) == scale().color(at: 1, in: palette))
  }

  @Test("the interpreter carries a readable scale to the host")
  func interpreterScale() throws {
    let tree = #"{"kind":"gauge","bind":"main","style":"ring","scale":{"mode":"gradient","from":"success","to":"danger"}}"#
    let drawn = flatten(interpreter(try decode(document(sources: temperature, tree: tree)), reading()).draw(.small))
    guard case .gauge(_, let look, _, _, _)? = drawn.first else { Issue.record("no gauge"); return }
    #expect(look.scale == DrawGaugeScale(mode: .gradient, from: .success, mid: nil, to: .danger))
  }

  @Test("an unknown role name ignores the scale and says why; the normal colour applies")
  func unknownRole() throws {
    let tree = #"{"kind":"gauge","bind":"main","style":"ring","scale":{"mode":"gradient","from":"success","mid":"teal","to":"danger"}}"#
    let drawn = flatten(interpreter(try decode(document(sources: temperature, tree: tree)), reading()).draw(.small))
    guard case .gauge(_, let look, _, _, _)? = drawn.first else { Issue.record("no gauge"); return }
    #expect(look.scale == nil)
    let refused = DrawGaugeScale.resolve(WidgetGaugeScale(mode: .gradient, from: "success", mid: "teal", to: "danger"))
    #expect(refused.scale == nil)
    #expect(refused.reason == "unknown role teal")
  }

  @Test("a zones gauge keeps its own colours: the scale is not carried")
  func zonesIgnoreScale() throws {
    let tree = #"{"kind":"gauge","bind":"main","style":"zones","scale":{"mode":"gradient","from":"success","to":"danger"}}"#
    let drawn = flatten(interpreter(try decode(document(sources: temperature, tree: tree)), reading()).draw(.small))
    guard case .gauge(_, let look, _, _, _)? = drawn.first else { Issue.record("no gauge"); return }
    #expect(look.scale == nil)
  }
}
