import Foundation
import Testing

@testable import PushKitCore

// On the lock screen and a watch face a sentence that stands alone ("Nothing scheduled", "The events could not be read") is all
// the widget says. The quieter inks are for a text beside a stronger one: alone, on a photo, they are not seen.

private func texts(_ draw: WidgetDraw) -> [(String, DrawInk)] {
  switch draw {
  case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return children.flatMap(texts)
  case .slot(_, let child), .button(_, _, let child): return texts(child)
  case .gauge(_, _, _, _, let center): return center.map(texts) ?? []
  case .text(let value, _, _, let ink, _, _, _): return [(value, ink)]
  default: return []
  }
}

private func sentence(_ words: String, in draw: WidgetDraw) -> DrawInk? { texts(draw).first { $0.0 == words }?.1 }

@Suite("Accessory sentences")
struct AccessorySentenceInkTests {
  private func lock(_ record: WidgetItem, _ family: WidgetSizeClass) -> WidgetDraw {
    let design = WidgetCalendarPresets.design(id: "cal", options: WidgetCalendarOptions(view: .agenda))
    let data = WidgetData(records: ["cal": record], collections: ["cal.agenda": [], "cal.todayAllDay": []])
    return WidgetInterpreter(design: design, data: data, locale: Locale(identifier: "en_GB"), languages: ["en"]).draw(family)
  }

  @Test("the lock screen calendar says there is nothing, or that it could not be read, in the ink of its appointments")
  func lockRectangular() {
    for words in ["Nothing scheduled", "The events could not be read"] {
      #expect(sentence(words, in: lock(["scheduleEmpty": .text(words)], .accessoryRectangular)) == .foreground)
    }
  }

  @Test("the weekday over the day of the month too: the round widget has no other text")
  func lockCircular() {
    let draw = lock(["weekdayName": .text("Thu"), "dayNumber": .text("28")], .accessoryCircular)
    #expect(texts(draw).map(\.0) == ["Thu", "28"])
    #expect(texts(draw).allSatisfy { $0.1 == .foreground })
  }

  @Test("a watch calendar with nothing to show says so in the full ink")
  func complications() {
    let nothing = CalendarText.empty(preferredLanguages: ["en"])
    for kind in WidgetCalendarComplications.Kind.allCases {
      for family in kind.families {
        let draw = complicationDraw(kind, family, events: [])
        guard texts(draw).contains(where: { $0.0 == nothing }) else { continue }
        #expect(sentence(nothing, in: draw) == .foreground, "\(kind.rawValue) \(family.rawValue)")
      }
    }
    #expect(sentence(nothing, in: complicationDraw(.today, .accessoryRectangular, events: [])) == .foreground)
  }
}
