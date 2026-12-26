import Foundation
import Testing

@testable import PushKitCore

// The calendar widget's own colours (planning#1399): an accent and a background, both roles of the generated palette.
// The default is the look the widget always had, so each claim here is asserted on the resolved draw tree and the
// palette tokens, and the chips (the calendars' colours from the hub) are asserted unchanged in every combination.

private let en = ["en"]
private let locale = Locale(identifier: "en_US")
/// A Thursday, 28 May 2026, half past eleven in the morning UTC.
private let now = Date(timeIntervalSince1970: 1_779_967_800)

private func utc() -> Calendar {
  var calendar = Calendar(identifier: .gregorian)
  calendar.timeZone = TimeZone(identifier: "UTC")!
  calendar.firstWeekday = 2
  return calendar
}

private func coloured(_ title: String, hex: String) -> CalendarEventItem {
  let start = utc().date(from: DateComponents(year: 2026, month: 5, day: 20, hour: 9))!
  return CalendarEventItem(
    id: title, calendarId: title, source: .hub, title: title, start: start, end: start.addingTimeInterval(3600), allDay: false, colorHex: hex)
}

private func interpreter(_ options: WidgetCalendarOptions) -> WidgetInterpreter {
  let calendar = utc()
  let design = WidgetCalendarPresets.design(id: "cal", options: options)
  let period = CalendarPeriods.period(kind: .month, now: now, offset: 0, calendar: calendar)
  let events = [coloured("Meeting", hex: "#336699"), coloured("Dentist", hex: "#993366")]
  let load = CalendarLoad(calendars: [], reads: [period.rangeKey: .answered(events, truncated: false)], cached: [:], paired: true)
  let snapshot = CalendarSnapshot.make(
    config: CalendarWidgetConfig(view: .month, hubCalendarIds: ["Meeting", "Dentist"]), size: .large, offset: 0, now: now, calendar: calendar, locale: locale, load: load,
    phone: [], phoneRead: false)
  let data = WidgetData().with(calendar: "cal", snapshot: snapshot, options: options, now: now, calendar: calendar, locale: locale, languages: en)
  return WidgetInterpreter(design: design, data: data, locale: locale, languages: en)
}

private func all(_ draw: WidgetDraw) -> [WidgetDraw] {
  switch draw {
  case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return [draw] + children.flatMap(all)
  case .slot(_, let child), .button(_, _, let child): return [draw] + all(child)
  default: return [draw]
  }
}

private func month(_ options: WidgetCalendarOptions) -> [WidgetDraw] {
  all(interpreter(options).draw(.large))
}

/// The fill of the one circle that marks today.
private func todayFill(_ nodes: [WidgetDraw]) -> DrawInk? {
  nodes.compactMap { node -> DrawInk? in
    if case .stack(_, _, _, let box, _) = node, box.shape == .circle { return box.fill }
    return nil
  }.first
}

private func todayLabelInk(_ nodes: [WidgetDraw]) -> DrawInk? {
  for node in nodes {
    if case .stack(_, _, _, let box, let kids) = node, box.shape == .circle, box.fill != nil {
      for kid in kids { if case .slot(_, .text(_, _, _, let ink, _, _, _)) = kid { return ink } }
    }
  }
  return nil
}

private func chevronInks(_ nodes: [WidgetDraw]) -> [DrawInk] {
  nodes.compactMap { node in
    if case .icon(let key, _, let ink) = node, key.hasPrefix("chevron") { return ink }
    return nil
  }
}

private func titleInk(_ nodes: [WidgetDraw]) -> DrawInk? {
  nodes.compactMap { node -> DrawInk? in
    if case .text(let value, .m, _, let ink, _, _, _) = node, value.contains("2026") { return ink }
    return nil
  }.first
}

/// The soft fills of the chips that carry an event title.
private func chipFills(_ nodes: [WidgetDraw]) -> [DrawInk] {
  nodes.compactMap { node -> DrawInk? in
    guard case .stack(_, _, _, let box, let kids) = node, box.soft, box.shape == .rect, let fill = box.fill else { return nil }
    return kids.contains { all($0).contains { if case .slot(_, .text(let value, _, _, _, _, _, _)) = $0 { return value == "Meeting" || value == "Dentist" } else { return false } } } ? fill : nil
  }
}

@Suite("Calendar widget accent and background")
struct WidgetCalendarLookTests {
  @Test("the defaults render the look the widget always had")
  func defaultsAreToday() {
    let nodes = month(WidgetCalendarOptions(view: .month))
    #expect(todayFill(nodes) == .role(.primary))
    #expect(todayLabelInk(nodes) == .onPicture)
    #expect(chevronInks(nodes).count == 2 && chevronInks(nodes).allSatisfy { $0 == .muted })
    #expect(titleInk(nodes) == .foreground)
    #expect(interpreter(WidgetCalendarOptions(view: .month)).backdropFill(in: PaletteScheme.light.palette, size: .large) == nil)
    // The chosen defaults are the same options as the unset ones, and the document says the words it always said.
    #expect(month(WidgetCalendarOptions(view: .month, accent: .primary, background: nil)) == nodes)
    let document = WidgetCalendarPresets.document(id: "cal", options: WidgetCalendarOptions(view: .month))
    #expect(document.contains(#""fill":"primary","fillIf":"$.today""#) && document.contains(#""ink":"muted"}]}}"#))
  }

  @Test("an accent changes the today marker, its text, the chevrons and the title, and nothing else")
  func accentRecolours() {
    for tint in CalendarTint.allCases where tint != .primary {
      let nodes = month(WidgetCalendarOptions(view: .month, accent: tint))
      #expect(todayFill(nodes) == .role(tint.role))
      #expect(todayLabelInk(nodes) == .onFill(tint.role, muted: false))
      #expect(chevronInks(nodes).allSatisfy { $0 == .role(tint.role) })
      #expect(titleInk(nodes) == .role(tint.role))
    }
  }

  @Test("a background fills the container with the role's fill token and puts the role's on ink on the text")
  func backgroundTints() {
    for tint in CalendarTint.allCases {
      let options = WidgetCalendarOptions(view: .month, background: tint)
      for scheme in [PaletteScheme.light, PaletteScheme.dark] {
        let palette = scheme.palette
        #expect(interpreter(options).backdropFill(in: palette, size: .large) == tint.role.fillPair(in: palette).fill)
        #expect(interpreter(options).backdropFill(in: palette, size: .accessoryRectangular) == nil, "the lock screen has no container to tint")
      }
      let inks = month(options).compactMap { node -> DrawInk? in
        if case .text(_, _, _, let ink, _, _, _) = node { return ink } else { return nil }
      }
      #expect(!inks.contains(.foreground) && !inks.contains(.muted) && !inks.contains(.subtle))
      #expect(inks.contains(.onFill(tint.role, muted: false)) && inks.contains(.onFill(tint.role, muted: true)))
    }
    #expect(PaletteScheme.light.palette.warningFill != PaletteScheme.light.palette.successFill)
  }

  @Test("the lock screen keeps its own inks under a tinted background")
  func lockScreenKeepsInks() {
    let draw = interpreter(WidgetCalendarOptions(view: .month, background: .warning)).draw(.accessoryRectangular)
    let inks = all(draw).compactMap { node -> DrawInk? in
      if case .text(_, _, _, let ink, _, _, _) = node { return ink } else { return nil }
    }
    #expect(!inks.isEmpty && !inks.contains { if case .onFill = $0 { return true } else { return false } })
  }

  @Test("the event chips keep their hub calendar colours in every accent and background")
  func chipsNeverChange() {
    let baseline = chipFills(month(WidgetCalendarOptions(view: .month)))
    #expect(baseline.count == 2 && baseline.contains(.hex("#336699")) && baseline.contains(.hex("#993366")))
    for tint in CalendarTint.allCases {
      #expect(chipFills(month(WidgetCalendarOptions(view: .month, accent: tint))) == baseline)
      #expect(chipFills(month(WidgetCalendarOptions(view: .month, background: tint))) == baseline)
      #expect(chipFills(month(WidgetCalendarOptions(view: .month, accent: tint, background: .warning))) == baseline)
    }
  }

  @Test("the options survive the document, and an unknown colour word falls to the default")
  func optionsRoundTrip() throws {
    let options = WidgetCalendarOptions(view: .month, accent: .info, background: .danger)
    let back = try JSONDecoder().decode(WidgetCalendarOptions.self, from: JSONEncoder().encode(options))
    #expect(back.accent == .info && back.background == .danger)
    let odd = try JSONDecoder().decode(WidgetCalendarOptions.self, from: Data(#"{"accent":"purple","background":"purple"}"#.utf8))
    #expect(odd.accent == .primary && odd.background == nil)
  }
}
