import Foundation
import Testing

@testable import PushKitCore

// One set of rules for the lock screen calendar's rows (planning#1729): the app's preview in Settings repeats them
// (`lockRows`, `timeColumn`, `LINES` in `src/widgets/lock-calendar/lock-calendar-model.ts`), and both are held to the
// answers of `Fixtures/lock-schedule-rules.json`. A rule changed on one side only turns the other side's run red.

private struct RulesFixture: Decodable {
  struct Size: Decodable {
    let rows: Int
    let points: Double
  }
  struct Row: Decodable {
    let time: String
    let title: String
    let now: Bool
    let later: Bool
    let more: Int?
  }
  struct Case: Decodable {
    let name: String
    let lines: String
    let today: String
    let timed: [Row]
    let allDay: [String]
    let rows: [Row]
    let timeWidth: Double
  }
  let sizes: [String: Size]
  let cases: [Case]
}

@Suite("Lock screen schedule rules shared with the app")
struct LockScheduleRulesTests {
  private func fixture() throws -> RulesFixture {
    try JSONDecoder().decode(RulesFixture.self, from: try Fixtures.data("lock-schedule-rules.json"))
  }

  @Test("every writing has the rows and the size the fixture says")
  func sizes() throws {
    let sizes = try fixture().sizes
    #expect(Set(sizes.keys) == Set(ScheduleLines.allCases.map(\.rawValue)))
    for lines in ScheduleLines.allCases {
      let size = try #require(sizes[lines.rawValue])
      #expect(lines.rows == size.rows && lines.points == size.points, "\(lines.rawValue)")
    }
  }

  @Test("every case is written as the fixture says")
  func cases() throws {
    let cases = try fixture().cases
    #expect(!cases.isEmpty)
    for entry in cases {
      let lines = try #require(ScheduleLines(rawValue: entry.lines), "\(entry.name)")
      let timed = entry.timed.map { DrawScheduleRow(time: $0.time, title: $0.title, now: $0.now, later: $0.later) }
      let drawn = DrawSchedule.make(timed: timed, allDay: entry.allDay, lines: lines, today: entry.today)
      let expected = entry.rows.map { DrawScheduleRow(time: $0.time, title: $0.title, now: $0.now, later: $0.later, more: $0.more ?? 0) }
      #expect(drawn.rows == expected, "\(entry.name)")
      #expect(drawn.slots == lines.rows && drawn.timePoints == lines.points && drawn.titlePoints == lines.points, "\(entry.name)")
      #expect(abs(drawn.timeWidth - entry.timeWidth) < 0.000_001, "\(entry.name): \(drawn.timeWidth)")
    }
  }
}
