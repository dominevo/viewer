import XCTest

@testable import PushKitCore

final class LiveLookTests: XCTestCase {
  private let rome = TimeZone(identifier: "Europe/Rome")!
  /// 2026-12-25 17:53 in Rome.
  private let now = Date(timeIntervalSince1970: 1_798_217_580)
  private var start: Date { now.addingTimeInterval(-48 * 60) }
  private var end: Date { now.addingTimeInterval(42 * 60) }

  private func look(
    _ item: LiveItem, at: Date? = nil, now: Date? = nil, stale: Bool = false, hide: Bool = false, language: String = "it"
  ) -> LiveLook {
    let document = LiveDocument(group: "devices", at: at ?? self.now, items: [item], hideNames: hide)
    return LiveLook.make(
      item, document: document, now: now ?? self.now, isStale: stale, timeZone: rome, preferredLanguages: [language])
  }
  private func washer(
    state: LiveState = .running, start: Date?, end: Date? = nil, fraction: Double? = nil, note: String? = nil, estimate: Bool = false
  ) -> LiveItem {
    LiveItem(
      id: "d7", title: "Lavatrice", subtitle: "Centrifuga", icon: "washing-machine", state: state, startedAt: start, endsAt: end,
      endIsEstimate: estimate, fraction: fraction, note: note)
  }

  func testAStartAndAnEndAreACountdownAndABarOfTimeWithoutAPercentage() {
    let look = look(washer(start: start, end: end, fraction: 0.4))
    XCTAssertEqual(look.figure, .countdown(from: start, to: end))
    XCTAssertEqual(look.bar, .time(from: start, to: end))
    XCTAssertEqual(look.footStart, "Inizio 17:05")
    XCTAssertEqual(look.footEnd, "Fine alle 18:35")
    XCTAssertEqual(look.rowCaption, "fine 18:35")
    XCTAssertEqual(look.subtitle, "Centrifuga")
  }

  func testAnEndWithoutAStartHasNoBar() {
    let look = look(washer(start: nil, end: end))
    XCTAssertEqual(look.bar, .none)
    XCTAssertEqual(look.figure, .countdown(from: now, to: end))
  }

  func testAnEstimatedEndIsMarked() {
    XCTAssertEqual(look(washer(start: start, end: end, estimate: true)).footEnd, "Fine alle ~18:35")
  }

  func testAMeasuredFractionIsAPercentageAndNoTime() {
    let look = look(washer(start: start, fraction: 0.64))
    XCTAssertEqual(look.figure, .text("64%"))
    XCTAssertEqual(look.bar, .fraction(0.64))
    XCTAssertEqual(look.caption, "completato")
    XCTAssertNil(look.footEnd)
  }

  func testOnlyAStartCountsUpWithoutABar() {
    let look = look(washer(start: start, note: "Ultimo ciclo: 1 h 50 min"))
    XCTAssertEqual(look.figure, .elapsed(since: start))
    XCTAssertEqual(look.bar, .none)
    XCTAssertEqual(look.subtitle, "In funzione dalle 17:05")
    XCTAssertEqual(look.caption, "trascorsi")
    XCTAssertEqual(look.note, "Ultimo ciclo: 1 h 50 min")
  }

  func testAPassedEndIsWaitingNeverFinished() {
    let look = look(washer(start: start, end: end), at: now.addingTimeInterval(9 * 60), now: end.addingTimeInterval(1))
    XCTAssertEqual(look.figure, .text("In attesa"))
    XCTAssertEqual(look.figureEmphasis, .warning)
    XCTAssertEqual(look.subtitle, "Doveva finire alle 18:35")
    XCTAssertEqual(look.note, "Nessun aggiornamento da casa dalle 18:02")
    XCTAssertEqual(look.tone, .muted)
    XCTAssertEqual(look.bar, .none)
  }

  func testAStaleRunWaitsWhateverItKnew() {
    XCTAssertEqual(look(washer(start: start, fraction: 0.3), stale: true).figure, .text("In attesa"))
    XCTAssertEqual(look(washer(start: start), stale: true).subtitle, "In funzione dalle 17:05")
    XCTAssertEqual(look(washer(start: start, end: end), stale: true).subtitle, "Fine alle 18:35")
  }

  func testWaitingForAPersonKeepsTheHubsNote() {
    XCTAssertEqual(look(washer(state: .waiting, start: start, note: "Serbatoio pieno")).note, "Serbatoio pieno")
  }

  func testFinishedSaysWhenAndHowLongAndSurvivesTheStaleDate() {
    let done = washer(state: .done, start: start, end: end, note: "0,8 kWh")
    for stale in [false, true] {
      let look = look(done, now: end.addingTimeInterval(600), stale: stale)
      XCTAssertEqual(look.icon, "check")
      XCTAssertEqual(look.tone, .success)
      XCTAssertEqual(look.title, "Lavatrice: ciclo finito")
      XCTAssertEqual(look.subtitle, "18:35 · durata 1 h 30 min")
      XCTAssertEqual(look.shortTitle, "Lavatrice")
      XCTAssertEqual(look.figure, .text("0,8 kWh"))
      XCTAssertNil(look.note)
    }
  }

  func testHiddenNamesKeepOnlyTheTimes() {
    let item = LiveItem(
      id: "d7", title: "Lavatrice", subtitle: "Centrifuga", icon: "washing-machine", startedAt: start, endsAt: end, note: "Kitchen",
      imageId: "art_1")
    for (stale, state) in [(false, LiveState.running), (true, .running), (false, .done), (false, .paused), (false, .failed)] {
      let shown = LiveItem(
        id: item.id, title: item.title, subtitle: item.subtitle, icon: item.icon, state: state, startedAt: start, endsAt: end,
        note: item.note, imageId: item.imageId)
      let look = look(shown, stale: stale, hide: true)
      let words = "\(look)"
      for secret in ["Lavatrice", "Centrifuga", "Kitchen", "washing-machine", "art_1"] {
        XCTAssertFalse(words.contains(secret), "\(state) shows \(secret)")
      }
    }
    XCTAssertEqual(look(item, hide: true).title, "Qualcosa è in funzione")
    XCTAssertEqual(look(item, hide: true).figure, .countdown(from: start, to: end))
  }

  func testAHiddenRunThatFailedIsNotCalledRunning() {
    let failed = washer(state: .failed, start: start, end: end)
    XCTAssertEqual(look(failed, hide: true).title, "Qualcosa si è fermato")
    XCTAssertEqual(look(failed, hide: true).subtitle, "Interruzione per errore")
    XCTAssertEqual(look(failed, hide: true, language: "en").title, "Something stopped")
    XCTAssertEqual(look(failed).title, "Lavatrice")
  }

  func testTheCompactIslandSaysTheEndTimeWhileMoreThanAnHourIsLeft() {
    let long = look(washer(start: start, end: now.addingTimeInterval(2 * 3600)))
    XCTAssertEqual(long.compactFigure(now: now), .text("19:53"))
    let short = look(washer(start: start, end: end))
    XCTAssertEqual(short.compactFigure(now: now), .countdown(from: start, to: end))
  }

  func testEveryWordExistsInBothLanguages() {
    for key in [
      "started", "runningSince", "ends", "endsShort", "since", "elapsed", "complete", "waiting", "due", "noNews", "finished", "took",
      "failed", "paused", "queued", "more", "hiddenRunning", "hiddenDone", "hiddenFailed", "openApp", "unreadable",
    ] {
      for language in ["en", "it"] {
        XCTAssertNotNil(NativeStrings.tables[language]?["live.\(key)"], "\(language) \(key)")
      }
    }
  }
}
