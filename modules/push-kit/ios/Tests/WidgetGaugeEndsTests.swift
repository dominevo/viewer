import XCTest

@testable import PushKitCore

/// The ends of a gauge taken from devices (planning#1617), from the document to what is drawn: the value and its ends as three
/// paths of ONE device (a weather station), or an end on another device.
final class WidgetGaugeEndsTests: XCTestCase {
  private let station = WidgetValue(
    value: .number(12.5), quantity: "temperature", display: WidgetValueDisplay(unit: "°C", precision: 1))

  private func celsius(_ number: Double) -> WidgetValue {
    WidgetValue(value: .number(number), quantity: "temperature", display: WidgetValueDisplay(unit: "°C", precision: 0))
  }

  private func design(maxDevice: Int = 7, zones: Bool = false, unit: String? = nil, tree: String, family: String = "accessoryCircular") throws -> WidgetDesign {
    let format = unit.map { #""format":{"unit":"\#($0)"},"# } ?? ""
    let cuts = zones ? #","zones":[{"kind":"source","key":"z0"}]"# : ""
    let extra = zones ? #",{"key":"z0","kind":"device","deviceId":7,"cap":"weather-station","path":"dewPoint"}"# : ""
    let json = """
      {"version":2,"place":"watch","id":"g","name":"Garden","families":["\(family)"],"tap":"open-app","sources":[
        {"key":"main","kind":"device","deviceId":7,"cap":"weather-station","path":"temperature",\(format)
         "range":{"min":{"kind":"source","key":"min"},"max":{"kind":"source","key":"max"}\(cuts)}},
        {"key":"min","kind":"device","deviceId":7,"cap":"weather-station","path":"temperatureMin"},
        {"key":"max","kind":"device","deviceId":\(maxDevice),"cap":"weather-station","path":"temperatureMax"}\(extra)],
       "sizes":{"\(family)":\(tree)}}
      """
    return try JSONDecoder.widget().decode(WidgetDesign.self, from: Data(json.utf8))
  }

  private let ring = #"{"kind":"gauge","bind":"main","style":"ring","size":"l","center":{"kind":"text","bind":"main.number","size":"s"}}"#

  private func gauge(_ design: WidgetDesign, _ values: [String: WidgetValue], family: WidgetSizeClass = .accessoryCircular) -> (Double?, DrawGaugeLook)? {
    let draw = WidgetInterpreter(design: design, data: WidgetData(values: values), locale: Locale(identifier: "en_US"), languages: ["en"]).draw(family)
    guard case .gauge(let fraction, let look, _, _, _) = draw else { return nil }
    return (fraction, look)
  }

  private func texts(_ values: [String: WidgetValue], binds: [String], unit: String? = nil) throws -> [String] {
    let children = binds.map { #"{"kind":"text","bind":"\#($0)","size":"s"}"# }.joined(separator: ",")
    let design = try design(unit: unit, tree: #"{"kind":"column","children":[\#(children)]}"#)
    let draw = WidgetInterpreter(design: design, data: WidgetData(values: values), locale: Locale(identifier: "en_US"), languages: ["en"]).draw(.accessoryCircular)
    if case .faceValue(.text(let number, _, _, _, _, _, _), let foot) = draw {
      if case .unit(let unit) = foot { return [number, unit] }
      return [number]
    }
    guard case .stack(_, _, _, _, let drawn) = draw else { return [] }
    return drawn.compactMap { if case .text(let text, _, _, _, _, _, _) = $0 { return text } else { return nil } }
  }

  /// Every source is asked, the ends too, each at its own path; the answers land on the source they were asked for.
  func testTheValueAndItsEndsAreAllAskedForAndRead() async throws {
    let asked = Asked(answers: ["temperature": station, "temperatureMin": celsius(5), "temperatureMax": celsius(20)])
    for device in [7, 9] {
      let design = try design(maxDevice: device, tree: ring)
      let data = await WidgetData.read(design, values: asked)
      let (fraction, look) = try XCTUnwrap(gauge(design, data.values))
      XCTAssertEqual(fraction ?? -1, 0.5, accuracy: 0.0001)
      XCTAssertEqual([look.low, look.high], ["5", "20"])
      let seen = await asked.last
      XCTAssertEqual(seen, ["7 temperature", "7 temperatureMin", "\(device) temperatureMax"])
    }
  }

  func testTheEndsAreShownInTheUnitOfTheValue() throws {
    let (fraction, look) = try XCTUnwrap(gauge(design(unit: "°F", tree: ring), ["main": station, "min": celsius(5), "max": celsius(20)]))
    XCTAssertEqual(fraction ?? -1, 0.5, accuracy: 0.0001)
    XCTAssertEqual([look.low, look.high], ["41", "68"])
  }

  /// The three rows alone on a round face take the whole of it; on a wide one they stay a column.
  func testThreeRowsOnARoundFaceTakeTheWholeOfIt() throws {
    let rows = #"{"kind":"column","align":"center","children":[{"kind":"text","bind":"main.min","size":"xxs","ink":"muted"},{"kind":"text","bind":"main.number","size":"m"},{"kind":"text","bind":"main.max","size":"xxs","ink":"muted"}]}"#
    func draw(_ family: String, _ size: WidgetSizeClass, max: WidgetValue) throws -> WidgetDraw {
      WidgetInterpreter(
        design: try design(tree: rows, family: family), data: WidgetData(values: ["main": station, "min": celsius(5), "max": max]),
        locale: Locale(identifier: "en_US"), languages: ["en"]
      ).draw(size)
    }
    guard case .faceRows(let low, .text(let value, _, _, _, _, _, _), let high, _) = try draw("accessoryCircular", .accessoryCircular, max: celsius(20)) else {
      return XCTFail("not the whole face")
    }
    XCTAssertEqual([low, value, high], ["5", "12.5", "20"])
    guard case .faceRows("5", _, "", _) = try draw("accessoryCircular", .accessoryCircular, max: .missing()) else { return XCTFail("a missing end is empty") }
    guard case .stack = try draw("accessoryRectangular", .accessoryRectangular, max: celsius(20)) else { return XCTFail("a wide face keeps its column") }
  }

  /// An open arc beside its name and value is the whole of a rectangular face: it writes its own ends, and the range is kept as
  /// a text for where they would be too small to read. An arc with no ends, and any other row, are drawn as they are.
  func testAnArcInTheRectangularFormatWritesItsOwnEnds() throws {
    func draw(_ style: String, max: WidgetValue, min: WidgetValue? = nil) throws -> WidgetDraw {
      let tree = #"{"kind":"row","space":"s","align":"center","children":[{"kind":"gauge","bind":"main","style":"\#(style)","size":"l","center":{"kind":"text","bind":"main.number","size":"s"}},{"kind":"column","children":[{"kind":"text","bind":"design.name","size":"s","ink":"muted"},{"kind":"value","bind":"main","size":"m"},{"kind":"row","showIf":"main.hasRange","children":[{"kind":"text","bind":"main.rangeText","size":"xs","ink":"muted"}]}]}]}"#
      return WidgetInterpreter(
        design: try design(tree: tree, family: "accessoryRectangular"),
        data: WidgetData(values: ["main": station, "min": min ?? celsius(5), "max": max]), locale: Locale(identifier: "en_US"), languages: ["en"]
      ).draw(.accessoryRectangular)
    }
    guard case .ringRow(.gauge(_, let look, _, _, _), .text("Garden", _, _, _, _, _, _)?, .text("12.5°C", _, _, _, _, _, _), let range) = try draw("ring", max: celsius(20))
    else { return XCTFail("not an arc with its ends") }
    XCTAssertTrue(look.fills)
    XCTAssertEqual(look.smallestEnds, GaugeFace.legibleBeside)
    XCTAssertEqual([look.low, look.high, range], ["5", "20", "5 – 20°C"])
    guard case .ringRow(_, _, _, "5 – —") = try draw("ring", max: .missing()) else { return XCTFail("the end there is stays, the other is a dash") }
    guard case .stack = try draw("ring", max: .missing(), min: .missing()) else { return XCTFail("no ends") }
    guard case .stack = try draw("full", max: celsius(20)) else { return XCTFail("a full circle has no ends to write") }
  }

  /// Both ends share the largest size that fits them: the longer one decides, and short ones keep the full size.
  func testTheEndsOfAFaceShareOneSizeThatFitsBoth() {
    XCTAssertEqual(GaugeFace.ringLabel("5", "20"), GaugeFace.label)
    let size = GaugeFace.ringLabel("980", "1040")
    XCTAssertLessThan(size, GaugeFace.label)
    XCTAssertEqual((GaugeFace.ems("980") + GaugeFace.ems("1040")) * size + GaugeFace.gap, GaugeFace.labels, accuracy: 0.0001)
    XCTAssertEqual(GaugeFace.ringGap("980", "1040"), GaugeFace.gap, accuracy: 0.0001)
    XCTAssertEqual(GaugeFace.ringGap("5", "20"), GaugeFace.wideGap)
    // The lower corners of the pair stay inside the circle, for short labels and long ones (a figure is 0.72 em tall).
    for (low, high) in [("5", "20"), ("-20", "40"), ("980", "1040"), ("0", "100")] {
      let size = GaugeFace.ringLabel(low, high)
      let half = ((GaugeFace.ems(low) + GaugeFace.ems(high)) * size + GaugeFace.ringGap(low, high)) / 2
      let bottom = GaugeFace.labelCenter - 0.5 + size * 0.36
      XCTAssertLessThanOrEqual((half * half + bottom * bottom).squareRoot(), 0.5, "\(low) \(high)")
    }
    XCTAssertEqual(GaugeFace.ringLabel("1040", ""), GaugeFace.ringLabel("", "1040"))
    XCTAssertEqual(GaugeFace.rowLabels("5", "20"), GaugeFace.rowLabel)
    XCTAssertEqual(GaugeFace.ems("-1040") * GaugeFace.rowLabels("5", "-1040"), GaugeFace.rowWidth, accuracy: 0.0001)
  }

  /// A plain value alone on a round face takes the whole of it, its unit under it; anything else keeps its column.
  func testAPlainValueOnARoundFaceTakesTheWholeOfIt() throws {
    func draw(_ children: String, family: String = "accessoryCircular", size: WidgetSizeClass = .accessoryCircular) throws -> WidgetDraw {
      WidgetInterpreter(
        design: try design(tree: #"{"kind":"column","align":"center","children":[\#(children)]}"#, family: family),
        data: WidgetData(values: ["main": station]), locale: Locale(identifier: "en_US"), languages: ["en"]
      ).draw(size)
    }
    let number = #"{"kind":"text","bind":"main.number","size":"l"}"#
    let unit = #"{"kind":"text","bind":"main.unit","size":"xs","ink":"muted"}"#
    guard case .faceValue(.text("12.5", _, _, _, _, _, _), .unit("°C")) = try draw("\(number),\(unit)") else { return XCTFail("value and unit") }
    guard case .faceValue(.text("12.5", _, _, _, _, _, _), .nothing) = try draw(number) else { return XCTFail("value alone") }
    guard case .stack = try draw("\(unit),\(number)") else { return XCTFail("another order is a column") }
    guard case .stack = try draw("\(number),\(unit)", family: "accessoryRectangular", size: .accessoryRectangular) else { return XCTFail("a wide face") }
  }

  /// The common pairs are as large on every watch face as the figures of the other complications (planning#1664), and stand
  /// clear of the value, of the arc and of the mask. Measured with the figures of the phone, wider than the watch's.
  func testCommonEndsAreLargeOnEveryWatchFace() throws {
    for (low, high) in [("7", "12"), ("18", "24"), ("-3", "8"), ("40", "80")] {
      for side in [42.0, 44, 47, 50] {
        XCTAssertGreaterThanOrEqual(try XCTUnwrap(GaugeFace.ringLabelPoints(low, high, side: side)), 10, "\(low) \(high) \(side)")
      }
    }
    for (low, high) in [("7", "12"), ("18", "24"), ("-20", "40"), ("0", "100"), ("990", "1030")] {
      let size = GaugeFace.ringLabel(low, high)
      let half = ((GaugeFace.ems(low) + GaugeFace.ems(high)) * size + GaugeFace.ringGap(low, high)) / 2
      let top = GaugeFace.labelCenter - 0.5 - size * 0.36
      // The rounding of the arc's end, a disc as wide as its line.
      let foot = (90 - (360 - GaugeFace.sweep) / 2) * Double.pi / 180, radius = 0.5 - GaugeFace.line / 2
      let cap = (x: radius * cos(foot), y: radius * sin(foot))
      XCTAssertGreaterThan(hypot(max(cap.x - half, 0), max(top - cap.y, 0)) - GaugeFace.line / 2, 0.01, "\(low) \(high) touches the arc")
      XCTAssertGreaterThan(top, GaugeFace.number * 0.36 - GaugeFace.numberRise + 0.03, "\(low) \(high) touches the value")
      XCTAssertGreaterThan(GaugeFace.number, size * 1.5, "the value dominates")
    }
  }

  /// Ends that would be drawn too small to read are left out, both of them; the larger faces still have them.
  func testRingEndsBelowALegibleSizeAreLeftOut() {
    XCTAssertNil(GaugeFace.ringLabelPoints("980", "1040", side: 42))
    XCTAssertGreaterThanOrEqual(GaugeFace.ringLabelPoints("980", "1040", side: 47) ?? 0, 6)
    XCTAssertGreaterThanOrEqual(GaugeFace.ringLabelPoints("980", "1040", side: 76) ?? 0, 10)
    XCTAssertNil(GaugeFace.ringLabelPoints("-1040", "-1020", side: 50))
  }

  private func decimal(_ number: Double) -> WidgetValue {
    WidgetValue(value: .number(number), quantity: "temperature", display: WidgetValueDisplay(unit: "°C", precision: 1))
  }

  /// Decimals make the ends small on every watch face: they are written whole there, both of them, although the exact ones
  /// could be read, and as they are where there is room. The arc keeps the exact range.
  func testEndsLoseTheirDecimalsWhenThatMakesThemLarger() throws {
    let (fraction, look) = try XCTUnwrap(gauge(design(tree: ring), ["main": decimal(9.5), "min": decimal(7.4), "max": decimal(15.8)]))
    XCTAssertEqual(fraction ?? -1, (9.5 - 7.4) / (15.8 - 7.4), accuracy: 0.0001)
    for side in [42.0, 44, 47, 50] {
      XCTAssertNotNil(GaugeFace.ringLabelPoints("7.4", "15.8", side: side))
      let ends = try XCTUnwrap(GaugeFace.ends(look, side: side), "\(side)")
      XCTAssertEqual([ends.low, ends.high], ["7", "16"])
      XCTAssertGreaterThanOrEqual(ends.points, 10)
    }
    let roomy = try XCTUnwrap(GaugeFace.ends(look, side: 76))
    XCTAssertEqual([roomy.low, roomy.high], ["7.4", "15.8"])
  }

  /// Decimals that cost less than a point stay: four figures are as small without them.
  func testDecimalsStayWhenLosingThemBuysNothing() {
    func written(_ low: String, _ high: String, whole: DrawWholeEnds, isClose: Bool = true, side: Double) -> [String] {
      let look = DrawGaugeLook(style: .ring, marker: true, zones: [], low: low, high: high, whole: whole, isWholeClose: isClose)
      return GaugeFace.ends(look, side: side).map { [$0.low, $0.high] } ?? []
    }
    XCTAssertEqual(written("980", "1040.5", whole: DrawWholeEnds(low: "980", high: "1041"), side: 50), ["980", "1041"])
    XCTAssertEqual(written("5", "15.8", whole: DrawWholeEnds(low: "5", high: "16"), side: 50), ["5", "15.8"])
    XCTAssertEqual(written("5", "15.8", whole: DrawWholeEnds(low: "5", high: "16"), side: 42), ["5", "16"])
    // Ends that move by much of the range take the place only of exact ones that cannot be read.
    XCTAssertEqual(written("5", "15.8", whole: DrawWholeEnds(low: "5", high: "16"), isClose: false, side: 42), ["5", "15.8"])
    XCTAssertEqual(written("980", "1040.5", whole: DrawWholeEnds(low: "980", high: "1041"), isClose: false, side: 50), ["980", "1041"])
  }

  private func look(_ low: Double?, _ high: Double?, value: Double = 9.5, unit: String? = nil) throws -> DrawGaugeLook {
    let values = ["main": decimal(value), "min": low.map(decimal) ?? .missing(), "max": high.map(decimal) ?? .missing()]
    return try XCTUnwrap(gauge(design(unit: unit, tree: ring), values)).1
  }

  private func written(_ low: Double?, _ high: Double?, value: Double = 9.5, unit: String? = nil, side: Double = 50) throws -> [String] {
    GaugeFace.ends(try look(low, high, value: value, unit: unit), side: side).map { [$0.low, $0.high] } ?? []
  }

  /// Rounding is to the nearest, never writes "-0", never the same number twice, and says nothing when the ends are whole already.
  func testWholeEndsNeverSayWhatIsNotTrue() throws {
    XCTAssertEqual(try look(-0.4, 12.5).whole, DrawWholeEnds(low: "0", high: "13"))
    XCTAssertEqual(try look(-12.5, -3.2).whole, DrawWholeEnds(low: "-13", high: "-3"))
    XCTAssertEqual(try look(5, 15.8).whole, DrawWholeEnds(low: "5", high: "16"))
    XCTAssertEqual(try look(12.6, nil).whole, DrawWholeEnds(low: "13", high: ""))
    XCTAssertNil(try look(20.6, 21.4).whole)
    XCTAssertNil(try look(5, 20).whole)
  }

  /// The labels stand still while the range does: the ends alone decide them, wherever the value is.
  func testTheValueNeverMovesTheEnds() throws {
    for value in [7.4, 8.9, 12.3, 13.5] { XCTAssertEqual(try written(7.4, 12.3, value: value), ["7", "12"], "\(value)") }
    for value in [7.4, 12.4] { XCTAssertEqual(try written(7.4, 12.4, value: value), ["7", "12"], "\(value)") }
    for value in [20.7, 21.0, 21.2] { XCTAssertEqual(try written(20.6, 21.4, value: value), ["20.6", "21.4"], "\(value)") }
    for value in [3.6, 4.2, 4.4] { XCTAssertEqual(try written(3.6, 4.4, value: value), ["3.6", "4.4"], "\(value)") }
  }

  /// Legible ends are rounded only when neither moves by more than a tenth of the range: over a narrow one it would lie.
  func testEndsAreRoundedOnlyWhenTheyStayCloseToTheRange() throws {
    XCTAssertEqual(GaugeFace.wholeShift, 0.1)
    XCTAssertEqual(try written(7, 12), ["7", "12"])
    XCTAssertEqual(try written(-12.5, 8.4), ["-13", "8"])
    XCTAssertEqual(try written(-0.4, 12.5), ["0", "13"], "never -0")
    XCTAssertEqual(try look(-0.4, 6).whole, DrawWholeEnds(low: "0", high: "6"))
    XCTAssertEqual(try written(-0.4, 6), ["-0.4", "6"], "large enough as they are")
    XCTAssertEqual(try written(3.4, 5.6), ["3.4", "5.6"], "0.4 of 2.2")
    XCTAssertEqual(try written(17, 19.6), ["17", "19.6"], "one end is enough to refuse")
    XCTAssertEqual(try written(2.4, 6.4), ["2", "6"], "exactly a tenth")
    XCTAssertEqual(try written(2.4, 6.3), ["2.4", "6.3"], "just over it")
    XCTAssertEqual(try written(990, 1030, side: 47), ["990", "1030"])
    XCTAssertEqual(try written(990, 1030, side: 42), [])
  }

  /// With one end there is no range to measure the rounding against: the end there is stays exact while it can be read.
  func testAnEndAloneStaysExact() throws {
    XCTAssertFalse(try look(12.6, nil).isWholeClose)
    XCTAssertEqual(try written(12.6, nil), ["12.6", ""])
    XCTAssertEqual(try written(nil, 7.4), ["", "7.4"])
    XCTAssertEqual(try written(nil, 140.4), ["", "140"], "the exact one could not be read")
    XCTAssertEqual(try written(nil, nil), [])
  }

  /// The rounding and the range are those of the unit that is read.
  func testConvertedEndsAreRoundedInTheUnitShown() throws {
    XCTAssertEqual(try written(7.4, 15.8, unit: "°F"), ["45", "60"], "45.3 – 60.4")
    XCTAssertEqual(try written(20.6, 21.4, value: 21, unit: "°F"), ["69.1", "70.5"], "0.5 of 1.4")
  }

  /// Beside its value an arc writes only ends that read as well as the text they replace.
  func testAnArcBesideItsValueAsksForLargerEnds() throws {
    let side = GaugeFace.ringBeside
    func beside(_ low: Double, _ high: Double) throws -> [String] {
      GaugeFace.ends(try look(low, high).filling(smallestEnds: GaugeFace.legibleBeside), side: side).map { [$0.low, $0.high] } ?? []
    }
    XCTAssertEqual(GaugeFace.legibleBeside, 8)
    XCTAssertEqual(try written(980, 1040, side: side), ["980", "1040"], "a whole face of that size writes them")
    XCTAssertEqual(try beside(980, 1040), [])
    XCTAssertEqual(try beside(980.5, 1040.2), [])
    XCTAssertEqual(try beside(7.4, 15.8), ["7", "16"])
    XCTAssertEqual(try beside(5, 20), ["5", "20"])
  }

  // MARK: today's minimum and maximum

  private func todayDesign(zone: String = "") throws -> WidgetDesign {
    let json = """
      {"version":2,"place":"watch","id":"g","name":"Garden","families":["accessoryCircular"],"tap":"open-app","sources":[
        {"key":"main","kind":"device","deviceId":7,"cap":"weather-station","path":"temperature","format":{"unit":"°F"},
         "range":{"min":{"kind":"today","of":"min"},"max":{"kind":"today","of":"max"}\(zone)}},
        {"key":"other","kind":"device","deviceId":9,"cap":"numeric-sensor","path":"value"}],
       "sizes":{"accessoryCircular":\(ring)}}
      """
    return try JSONDecoder.widget().decode(WidgetDesign.self, from: Data(json.utf8))
  }

  private func today(_ json: String) throws -> WidgetValue {
    try JSONDecoder().decode(
      WidgetValue.self, from: Data(#"{"value":12.5,"quantity":"temperature","display":{"unit":"°C","precision":1}\#(json)}"#.utf8))
  }

  /// The day's lowest and highest, answered in the base unit, are the ends and their labels in the unit of the value.
  func testTodaysMinimumAndMaximumAreTheEnds() throws {
    let value = try today(#","today":{"min":5,"max":20,"date":"2026-12-26","timeZone":"Europe/Rome"}"#)
    let (fraction, look) = try XCTUnwrap(gauge(todayDesign(), ["main": value]))
    XCTAssertEqual(fraction ?? -1, 0.5, accuracy: 0.0001)
    XCTAssertEqual([look.low, look.high], ["41", "68"])
    XCTAssertEqual(value.stamped(slot: "s").today, value.today)
    XCTAssertEqual(value.choosing(1).today, value.today)
    XCTAssertEqual(try JSONDecoder().decode(WidgetValue.self, from: JSONEncoder().encode(value)).today, value.today)
  }

  /// No history, a hub that does not know the field, or an answer this build cannot read: no ends, and the reading stays.
  func testADayWithNoAnswerLeavesTheEndsOut() throws {
    for json in ["", #","today":null"#, #","today":{"min":5}"#, #","today":"soon""#] {
      let value = try today(json)
      XCTAssertEqual(value.number, 12.5, json)
      let (fraction, look) = try XCTUnwrap(gauge(todayDesign(), ["main": value]))
      XCTAssertNil(fraction, json)
      XCTAssertNil(look.low, json)
      XCTAssertNil(look.high, json)
    }
  }

  /// Only the source whose ends are today's asks for them; the design keeps them through a save.
  func testOnlyTheSourceWithTodaysEndsAsksForThem() throws {
    let design = try todayDesign()
    XCTAssertEqual(design.sources.map { $0.readItem["today"] as? Bool }, [true, nil])
    let again = try JSONDecoder.widget().decode(WidgetDesign.self, from: JSONEncoder().encode(design))
    XCTAssertEqual(again.sources[0].range, WidgetRange(min: .today(.min), max: .today(.max)))
    XCTAssertEqual(WidgetSource(deviceId: 7, range: WidgetRange(zones: [.today(.max)])).readItem["today"] as? Bool, true)
    XCTAssertNil(WidgetSource(deviceId: 7, range: WidgetRange(min: .fixed(0), max: .source("x"))).readItem["today"])
  }

  func testAnEndWithNoAnswerIsAnEmptyLabelAndNoFill() throws {
    let values = ["main": station, "min": celsius(5), "max": WidgetValue.missing()]
    let (fraction, look) = try XCTUnwrap(gauge(design(tree: ring), values))
    XCTAssertNil(fraction)
    XCTAssertEqual(look.low, "5")
    XCTAssertNil(look.high)
    XCTAssertEqual(try texts(values, binds: ["main.min", "main.max", "main.maxText", "main.range", "main.number"]), ["5", "", "", "", "12.5"])
  }

  func testAZoneOfADeviceSplitsTheRangeAndOneWithNoAnswerDoesNot() throws {
    let bar = #"{"kind":"gauge","bind":"main","style":"zones","size":"s"}"#
    let all = ["main": station, "min": celsius(5), "max": celsius(20), "z0": celsius(8)]
    let family = WidgetSizeClass.accessoryRectangular
    let split = try XCTUnwrap(gauge(design(zones: true, tree: bar, family: "accessoryRectangular"), all, family: family)).1
    XCTAssertEqual(split.zones.map(\.to), [0.2, 1])
    let blind = try XCTUnwrap(gauge(design(zones: true, tree: bar, family: "accessoryRectangular"), all.merging(["z0": .missing()]) { $1 }, family: family)).1
    XCTAssertEqual(blind.zones, [])
  }

  func testTheEndsWithAndWithoutTheirUnit() throws {
    let values = ["main": station, "min": celsius(5), "max": celsius(20)]
    XCTAssertEqual(
      try texts(values, binds: ["main.min", "main.minText", "main.range", "main.rangeText", "main.number", "main.text"]),
      ["5", "5°C", "5 – 20", "5 – 20°C", "12.5", "12.5°C"])
  }

  func testAStateHasNoNumberSoItsWordIsShown() throws {
    XCTAssertEqual(try texts(["main": WidgetValue(value: .text("open"))], binds: ["main.number"]), ["Open"])
  }

  func testOnlyARingAloneOnARoundFaceFillsIt() throws {
    let values = ["main": station, "min": celsius(5), "max": celsius(20)]
    XCTAssertTrue(try XCTUnwrap(gauge(design(tree: ring), values)).1.fills)
    XCTAssertFalse(try XCTUnwrap(gauge(design(tree: ring, family: "accessoryRectangular"), values, family: .accessoryRectangular)).1.fills)
  }

  func testInksStayApartInOneHue() {
    XCTAssertGreaterThan(DrawInk.foreground.level, DrawInk.muted.level)
    XCTAssertGreaterThan(DrawInk.muted.level, DrawInk.subtle.level)
    XCTAssertGreaterThan(DrawInk.subtle.level, DrawInk.trackLevel)
    XCTAssertLessThan(DrawInk.role(.primary).levelUnderContent, DrawInk.muted.level)
    XCTAssertEqual((0..<3).map { DrawInk.zoneLevel($0, of: 3) }, [0.35, 0.625, 0.9])
    // A watch at night shows about the cube of a level: what has to be seen there keeps a third of its light, and what is
    // filled has at least twice as much as the empty part.
    func atNight(_ level: Double) -> Double { level * level * level }
    XCTAssertGreaterThan(atNight(DrawInk.faceTrackLevel), 0.33)
    XCTAssertLessThan(atNight(DrawInk.faceTrackLevel), 0.5)
    XCTAssertLessThan(atNight(DrawInk.trackLevel), 0.05)
    let bands = (0..<3).map { DrawInk.faceZoneLevel($0, of: 3) }
    XCTAssertGreaterThan(atNight(bands[0]), 0.2)
    XCTAssertGreaterThan(atNight(bands[1]), 2 * atNight(bands[0]))
    XCTAssertEqual(bands.last, 1)
    XCTAssertEqual(DrawInk.faceZoneLevel(0, of: 1), 1)
    XCTAssertTrue(DrawInk.role(.info).isAccent(weight: .regular))
    XCTAssertTrue(DrawInk.foreground.isAccent(weight: .semibold))
    XCTAssertFalse(DrawInk.foreground.isAccent(weight: .regular))
    XCTAssertFalse(DrawInk.muted.isAccent(weight: .semibold))
  }
}

private actor Asked: WidgetValueSource {
  private let answers: [String: WidgetValue]
  private(set) var last: [String] = []

  init(answers: [String: WidgetValue]) { self.answers = answers }

  func values(for sources: [WidgetSource]) async -> [WidgetValue] {
    last = sources.map { "\($0.deviceId ?? 0) \($0.path ?? "")" }
    return sources.map { answers[$0.path ?? ""] ?? .missing() }
  }
}
