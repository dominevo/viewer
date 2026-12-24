import XCTest

@testable import PushKitCore
@testable import WatchCore

final class WatchActivityTests: XCTestCase {
  private let en = ["en"]
  private let it = ["it"]
  private let utc = TimeZone(identifier: "UTC")!
  /// 2026-12-19 18:00:00 UTC, in seconds.
  private let now: Double = 1_797_703_200
  private func ms(_ seconds: Double) -> Double { seconds * 1000 }

  private func entry(_ activity: WatchTileActivity?, tone: String = "primary", readAt: Double? = nil) -> WatchDeviceSnapshot {
    WatchDeviceSnapshot(
      deviceId: 3, kind: "generic", name: "Washer", stateText: "Washing", value: nil, tone: tone, icon: "settings",
      activity: activity, readAt: readAt ?? now)
  }

  private func look(
    _ activity: WatchTileActivity?, _ metric: WatchRunningMetric, languages: [String]? = nil, tone: String = "primary"
  ) -> WatchRunningLook {
    .make(
      entry: entry(activity, tone: tone), metric: metric, now: now, lastReadFailed: false, timeZone: utc,
      preferredLanguages: languages ?? en)
  }

  // MARK: decode

  private func tileJSON(activity: String?) -> Data {
    let extra = activity.map { ",\"activity\":\($0)" } ?? ""
    let json =
      "{\"result\":{\"data\":{\"json\":{\"tile\":{\"ref\":{\"kind\":\"device\",\"deviceId\":3},\"authority\":3,\"name\":\"Washer\","
      + "\"stateText\":{\"text\":\"Washing\"},\"tone\":\"primary\",\"icon\":\"settings\"\(extra)}}}}}"
    return Data(json.utf8)
  }

  private func decodedTile(_ activity: String?) -> WatchTile? {
    let payload = WatchTilesWire.payload(tileJSON(activity: activity))
    return WatchTilesWire.decodeTile(payload?["tile"])
  }

  func testTileWithoutActivityDecodesToNil() {
    let tile = decodedTile(nil)
    XCTAssertNotNil(tile)
    XCTAssertNil(tile?.activity)
  }

  func testTileWithActivityDecodesEveryField() {
    let tile = decodedTile(
      "{\"progress\":0.4,\"startedAt\":1797700000000,\"endsAt\":1797706000000,\"endsAtSource\":\"estimate\","
        + "\"estimateSamples\":6,\"energyKwh\":1.25,\"lastEndedAt\":1797600000000,\"label\":{\"text\":\"Rinsing\"}}")
    let a = tile?.activity
    XCTAssertEqual(a?.progress, 0.4)
    XCTAssertEqual(a?.startedAt, 1_797_700_000)
    XCTAssertEqual(a?.endsAt, 1_797_706_000)
    XCTAssertEqual(a?.endsAtSource, .estimate)
    XCTAssertEqual(a?.estimateSamples, 6)
    XCTAssertEqual(a?.energyKwh, 1.25)
    XCTAssertEqual(a?.lastEndedAt, 1_797_600_000)
    XCTAssertEqual(a?.label, "Rinsing")
  }

  func testNullFieldsAndUnknownSourceAreTolerated() {
    let tile = decodedTile(
      "{\"running\":null,\"progress\":null,\"startedAt\":null,\"endsAt\":null,\"endsAtSource\":\"oracle\",\"energyKwh\":null,\"label\":null}")
    XCTAssertEqual(tile?.activity, WatchTileActivity())
    XCTAssertNil(tile?.activity?.running)
  }

  func testRunningDecodesTrueFalseAndNull() {
    XCTAssertEqual(decodedTile("{\"running\":true}")?.activity?.running, true)
    XCTAssertEqual(decodedTile("{\"running\":false}")?.activity?.running, false)
    XCTAssertNil(decodedTile("{\"running\":\"yes\"}")?.activity?.running)
    XCTAssertNil(decodedTile("{\"startedAt\":1797700000000}")?.activity?.running)
  }

  func testActivityOfTheWrongShapeIsAbsent() {
    XCTAssertNil(decodedTile("\"running\"")?.activity)
  }

  func testProgressIsClampedToTheUnitRange() {
    XCTAssertEqual(WatchTileActivity(progress: 7).progress, 1)
    XCTAssertEqual(WatchTileActivity(progress: -1).progress, 0)
  }

  func testSnapshotKeepsActivityAndAnOldFileWithoutItStillLoads() throws {
    let snapshot = WatchComplicationSnapshot(devices: [entry(WatchTileActivity(running: true, startedAt: 5, energyKwh: 2))])
    let data = try XCTUnwrap(snapshot.encode())
    XCTAssertEqual(WatchComplicationSnapshot.decode(data)?.device(3)?.activity?.energyKwh, 2)
    let old =
      "{\"v\":1,\"devices\":[{\"deviceId\":3,\"kind\":\"generic\",\"name\":\"W\",\"stateText\":\"x\",\"tone\":\"muted\",\"readAt\":1}],\"favourites\":[],\"listed\":[]}"
    let decoded = WatchComplicationSnapshot.decode(Data(old.utf8))
    XCTAssertNotNil(decoded)
    XCTAssertNil(decoded?.device(3)?.activity)
  }

  func testAnActivityChangeRedrawsTheComplication() {
    var snapshot = WatchComplicationSnapshot(devices: [entry(WatchTileActivity(running: true, progress: 0.1))])
    func tile(_ activity: WatchTileActivity?) -> WatchTile {
      WatchTile(
        ref: .device(3), authority: 3, kind: "generic", name: "Washer", stateText: "Washing", value: nil, tone: .primary,
        guarded: false, primary: nil, primaryGated: false, icon: "settings", activity: activity)
    }
    XCTAssertFalse(snapshot.apply(ids: [3], tiles: [tile(WatchTileActivity(running: true, progress: 0.1))], now: now + 1))
    XCTAssertTrue(snapshot.apply(ids: [3], tiles: [tile(WatchTileActivity(running: true, progress: 0.5))], now: now + 2))
    XCTAssertTrue(snapshot.apply(ids: [3], tiles: [tile(WatchTileActivity(running: false, progress: 0.5))], now: now + 3))
  }

  // MARK: remaining time

  func testRemainingIsACountdownToTheDeviceEnd() {
    let l = look(WatchTileActivity(running: true, startedAt: now - 600, endsAt: now + 1800, endsAtSource: .device), .remaining)
    XCTAssertEqual(l.primary, .countdown(end: now + 1800, estimate: false))
  }

  func testRemainingOfAnEstimateIsMarked() {
    let l = look(WatchTileActivity(running: true, startedAt: now - 600, endsAt: now + 1800, endsAtSource: .estimate), .remaining)
    XCTAssertEqual(l.primary, .countdown(end: now + 1800, estimate: true))
  }

  func testEndTimeIsFormattedInTheReadersZoneAndLanguage() {
    let a = WatchTileActivity(running: true, startedAt: now - 600, endsAt: now + 7200 + 900, endsAtSource: .device)
    XCTAssertEqual(look(a, .endTime, languages: it).primary, .text("Termina alle 20:15"))
    let estimated = WatchTileActivity(running: true, startedAt: now - 600, endsAt: now + 7200 + 900, endsAtSource: .estimate)
    XCTAssertEqual(look(estimated, .endTime, languages: it).primary, .text("Termina alle ~20:15"))
    XCTAssertEqual(look(estimated, .endTime, languages: it).endText, "Termina alle ~20:15")
  }

  func testRemainingWithoutAnEndFallsBackToRunningSince() {
    let l = look(WatchTileActivity(running: true, startedAt: now - 600), .remaining)
    XCTAssertEqual(l.primary, .elapsed(start: now - 600))
    XCTAssertNil(l.endText)
  }

  func testAtTheEndTheRemainingPickKeepsTheEndTimeNotRunningSince() {
    let due = now + 7200 + 900 - 3600 * 2  // 18:15 UTC
    for entryAt in [due, due + 300] {
      let l = WatchRunningLook.make(
        entry: entry(WatchTileActivity(running: true, startedAt: due - 3000, endsAt: due, endsAtSource: .estimate), readAt: now),
        metric: .remaining, now: entryAt, lastReadFailed: false, timeZone: utc, preferredLanguages: it)
      XCTAssertEqual(l.phase, .running)
      XCTAssertEqual(l.primary, .text("Termina alle ~18:15"), "now == endsAt and after it")
    }
    let device = look(WatchTileActivity(running: true, startedAt: now - 600, endsAt: now - 5, endsAtSource: .device), .remaining, languages: it)
    XCTAssertEqual(device.primary, .text("Termina alle 17:59"))
  }

  func testRunningNullWithTimesIsUnknownNeverStopped() {
    let l = look(WatchTileActivity(startedAt: now - 600, endsAt: now + 600, lastEndedAt: now - 9000), .remaining)
    XCTAssertEqual(l.phase, .unknown)
    XCTAssertEqual(l.primary, .text("Unknown"))
    XCTAssertEqual(l.tone, .muted)
    XCTAssertEqual(look(nil, .remaining).phase, .unknown, "no activity block is Unknown too")
  }

  func testRunningTrueWithNoTimesFallsBackToTheHubLabel() {
    for metric in WatchRunningMetric.allCases {
      let l = look(WatchTileActivity(running: true, label: "Drying"), metric)
      XCTAssertEqual(l.phase, .running)
      XCTAssertEqual(l.primary, .text("Drying"), "\(metric)")
    }
    XCTAssertEqual(look(WatchTileActivity(running: true), .remaining).primary, .text("Washing"), "the tile state text")
  }

  func testRunningWithoutAStartedAtOrEtaIsNotInferredFromProgress() {
    XCTAssertEqual(look(WatchTileActivity(progress: 0.5), .progress).phase, .unknown)
  }

  func testRunningFalseWithAnEndShowsFinished() {
    let l = look(WatchTileActivity(running: false, startedAt: now - 9, lastEndedAt: now + 900), .remaining)
    XCTAssertEqual(l.phase, .finished)
  }

  func testRunningSinceAndProgress() {
    let a = WatchTileActivity(running: true, progress: 0.47, startedAt: now - 60, endsAt: now + 60)
    XCTAssertEqual(look(a, .since).primary, .elapsed(start: now - 60))
    let p = look(a, .progress)
    XCTAssertEqual(p.progress, 0.47)
    XCTAssertEqual(p.primary, .text("47%"))
    XCTAssertNil(look(a, .remaining).progress, "the gauge only draws when progress is what was picked")
  }

  func testPickedMetricWithoutAValueSaysWhatTheHubSaid() {
    let l = look(WatchTileActivity(running: true, startedAt: now - 60, label: "Rinsing"), .progress)
    XCTAssertEqual(l.primary, .text("Rinsing"))
    XCTAssertNil(l.progress)
  }

  // MARK: stopped

  func testStoppedShowsWhenTheLastCycleEnded() {
    let l = look(WatchTileActivity(running: false, lastEndedAt: now + 7200 + 900 - 3600 * 2), .remaining, languages: it)
    XCTAssertEqual(l.phase, .finished)
    XCTAssertEqual(l.primary, .text("Terminato alle 18:15"))
    let en = look(WatchTileActivity(running: false, lastEndedAt: now + 900), .remaining)
    guard case .text(let text) = en.primary else { return XCTFail("a finished line is text") }
    // Newer systems put a narrow no-break space before PM.
    XCTAssertEqual(text.replacingOccurrences(of: "\u{202F}", with: " "), "Finished 6:15 PM", "English draws the 12-hour clock")
  }

  func testStoppedWithoutAnEndIsNotRunningNeverBareStopped() {
    let l = look(WatchTileActivity(running: false), .remaining)
    XCTAssertEqual(l.phase, .notRunning)
    XCTAssertEqual(l.primary, .text("Not running"))
  }

  func testStoppedNeverShowsEnergyOrAGauge() {
    let l = look(WatchTileActivity(running: false, energyKwh: 3, lastEndedAt: now - 60), .energy)
    XCTAssertNil(l.energyText)
    XCTAssertNil(l.progress)
  }

  // MARK: energy

  func testEnergyIsHiddenWhenNull() {
    let l = look(WatchTileActivity(running: true, startedAt: now - 60, endsAt: now + 60), .energy)
    XCTAssertNil(l.energyText)
    XCTAssertNotEqual(l.primary, .text(""))
  }

  func testEnergyOfTheCurrentCycleIsShown() {
    let a = WatchTileActivity(running: true, startedAt: now - 60, endsAt: now + 60, energyKwh: 1.256)
    XCTAssertEqual(look(a, .energy).energyText, "1.26 kWh")
    XCTAssertEqual(look(a, .energy).primary, .text("1.26 kWh"))
    XCTAssertEqual(look(a, .remaining).energyText, "1.26 kWh", "the rectangular family draws it under any metric")
    XCTAssertEqual(look(a, .energy, languages: it).energyText, "1,26 kWh")
  }

  // MARK: staleness and timeline

  func testAStaleReadIsUnknownAndMuted() {
    let stale = entry(WatchTileActivity(running: true, startedAt: now - 60, endsAt: now + 60), readAt: now - 3600)
    let l = WatchRunningLook.make(
      entry: stale, metric: .remaining, now: now, lastReadFailed: false, timeZone: utc, preferredLanguages: en)
    XCTAssertEqual(l.phase, .unknown)
    XCTAssertEqual(l.tone, .muted)
  }

  func testTimelineCarriesAnEntryWhenTheEndPasses() {
    let e = entry(WatchTileActivity(running: true, startedAt: now - 60, endsAt: now + 600))
    let dates = WatchRunningTimeline.entryDates(entry: e, now: now, lastReadFailed: false)
    XCTAssertTrue(dates.contains(now + 600))
    XCTAssertEqual(dates.first, now)
    let none = WatchRunningTimeline.entryDates(entry: entry(nil), now: now, lastReadFailed: false)
    XCTAssertFalse(none.contains(now + 600))
  }

  func testPickerReadsDevicesBeforeCamerasSoAWasherIsNotCrowdedOut() {
    let cameras = Array(100..<400)  // more than the bounded read (3 batches)
    let sections = WatchSections(cameras: cameras, devices: [3], rooms: [])
    let limit = WatchTilesWire.batchLimit * 3
    let old = Array(WatchHomeRows.wanted(favourites: [], sections: sections).prefix(limit))
    XCTAssertFalse(old.contains(3), "the device picker's order puts 300 cameras first (the old order drops the washer)")
    let wanted = Array(WatchRunningPicker.wanted(favourites: [], sections: sections).prefix(limit))
    XCTAssertTrue(wanted.contains(3))
    XCTAssertTrue(Set(wanted).isDisjoint(with: cameras))
    XCTAssertEqual(wanted.first, 3)
    // A favourite camera is skipped, a favourite device is still read; the device picker's own order is untouched.
    XCTAssertEqual(WatchRunningPicker.wanted(favourites: [100, 7], sections: sections), [3, 7])
    XCTAssertEqual(Array(WatchHomeRows.wanted(favourites: [100, 7], sections: sections).prefix(3)), [100, 7, 101])
  }

  func testPickerOffersOnlyDevicesWithAnActivity() {
    let plain = WatchDeviceSnapshot(deviceId: 9, kind: "lock", name: "Door", stateText: "Locked", value: nil, tone: "success", readAt: now)
    let snapshot = WatchComplicationSnapshot(devices: [plain, entry(WatchTileActivity())])
    XCTAssertEqual(WatchRunningPicker.order(snapshot).map(\.deviceId), [3])
  }

  // MARK: tone and palette

  func testTheLookKeepsTheHubToneAndEachToneHasItsOwnPaletteColour() {
    for tone in ["success", "warning", "danger", "primary", "info", "heat", "muted"] {
      XCTAssertEqual(look(WatchTileActivity(running: true, startedAt: now - 1), .since, tone: tone).tone.rawValue, tone)
    }
    let palette = Palette.dark
    XCTAssertEqual(WatchTilePalette.color(of: .success, in: palette), palette.success)
    XCTAssertEqual(WatchTilePalette.color(of: .warning, in: palette), palette.warning)
    XCTAssertEqual(WatchTilePalette.color(of: .danger, in: palette), palette.danger)
    XCTAssertEqual(WatchTilePalette.color(of: .primary, in: palette), palette.primary)
    XCTAssertEqual(WatchTilePalette.color(of: .info, in: palette), palette.info)
    XCTAssertEqual(WatchTilePalette.color(of: .muted, in: palette), palette.foregroundMuted)
    XCTAssertNotEqual(palette.warning, palette.danger)
  }

  func testIconComesFromTheTileCatalogKey() {
    XCTAssertEqual(look(WatchTileActivity(running: true, startedAt: 1), .since).icon, "settings")
    XCTAssertEqual(WatchComplicationKind.running, "DominevoWatchRunning")
  }
}
