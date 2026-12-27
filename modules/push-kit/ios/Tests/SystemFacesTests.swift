import Foundation
import XCTest

@testable import PushKitCore

/// The rules of truth, on what is drawn.
final class SystemFacesTests: XCTestCase {
  private let later = SystemFixture.checked.addingTimeInterval(3 * 3600)

  private func face(
    _ method: SystemQuery.Method, _ raw: [String: Any], _ view: SystemView, _ size: WidgetSizeClass, offset: Int = 0, now: Date? = nil, language: String = "it"
  ) throws -> SystemFace {
    SystemFixture.faces(now ?? SystemFixture.checked.addingTimeInterval(60), language)
      .face(.answer(try SystemFixture.answer(method, raw)), view: view, size: size, offset: offset)
  }

  private func lines(_ face: SystemFace) -> [SystemLine] {
    switch face.body {
    case .lines(let list), .cameras(let list, _, _): return list.lines
    case .sections(let sections): return sections.flatMap(\.lines)
    default: return []
    }
  }

  // MARK: Devices

  func testRowsSayTheLevelTheWordOrTheTime() throws {
    let raw = try SystemFixture.raw("attention")
    XCTAssertEqual(lines(try face(.attention, raw, .batteries, .small)).map(\.value.text), ["4%", "9%"])
    let consumables = lines(try face(.attention, raw, .consumables, .medium))
    XCTAssertEqual(consumables.map(\.name), ["Air filter", "Dust bin"])
    XCTAssertEqual(consumables.map(\.value.text), ["3%", "pieno"])
    // The room, else the device the item belongs to.
    XCTAssertEqual(consumables.map(\.note), ["Bedroom", "Vacuum"])
    let offline = try face(.attention, raw, .offline, .small)
    XCTAssertEqual(lines(offline).map(\.value.text), ["3 g"])
    XCTAssertEqual(lines(offline).first?.value.ink, .role(.danger))
    XCTAssertEqual(lines(offline).first?.link, .device(120))
  }

  func testAnUnknownWordWithNoLevelIsTheDashInGrey() throws {
    let rows: [[String: Any]] = [["deviceId": 1, "name": "A", "word": "sulking"]]
    let raw = try SystemFixture.with(SystemFixture.raw("attention"), "families", "consumables", "rows", value: rows)
    XCTAssertEqual(lines(try face(.attention, raw, .consumables, .small)).first?.value, SystemRun("–", .muted, strong: true))
  }

  func testOfflineWithNoTimeIsTheDash() throws {
    let rows: [[String: Any]] = [["deviceId": 1, "name": "A", "word": "offline", "since": NSNull()]]
    let raw = try SystemFixture.with(SystemFixture.raw("attention"), "families", "offline", "rows", value: rows)
    XCTAssertEqual(lines(try face(.attention, raw, .offline, .small)).first?.value.text, "–")
  }

  func testUnreadIsToldBesideTheTotal() throws {
    let raw = try SystemFixture.raw("attention")
    XCTAssertEqual(try face(.attention, raw, .offline, .medium).header.note, "2 non letti")
    XCTAssertEqual(try face(.attention, raw, .offline, .large).header.note, "2 non letti")
    XCTAssertEqual(try face(.attention, raw, .offline, .small).footer?.note, "2 non letti")
    XCTAssertEqual(try face(.attention, raw, .batteries, .medium).header.note, "1 non letto")
    XCTAssertNil(try face(.attention, raw, .consumables, .medium).header.note)
  }

  func testNoRowsIsAllWellOnlyWhenEverythingWasRead() throws {
    let well = try face(.attention, SystemFixture.batteries(0), .batteries, .small)
    XCTAssertEqual(well.body, .sentence("Tutto a posto", .role(.success)))
    XCTAssertEqual(well.header.total, SystemRun("0", .role(.success), strong: true))
    for size in [WidgetSizeClass.small, .medium, .large, .accessoryCircular, .accessoryRectangular, .accessoryInline] {
      let blind = try face(.attention, SystemFixture.batteries(0, unread: 2), .batteries, size)
      let said = String(describing: blind)
      XCTAssertFalse(said.contains("Tutto a posto"), "\(size)")
      XCTAssertFalse(said.contains("success"), "\(size)")
    }
  }

  func testAFamilyThatWasNotReadHasNoNumber() throws {
    let raw = try SystemFixture.with(SystemFixture.raw("attention"), "families", "batteries", value: ["state": "unread"])
    for size in [WidgetSizeClass.small, .medium, .large] {
      let blind = try face(.attention, raw, .batteries, size)
      XCTAssertEqual(blind.header.total, SystemRun("–", .muted, strong: true))
      XCTAssertEqual(blind.header.ink, .muted)
    }
    XCTAssertEqual(try face(.attention, raw, .batteries, .accessoryCircular).body, .circle(icon: "battery-low", value: SystemRun("–", .muted, strong: true)))
  }

  func testEveryRowIsOnSomePageAndTheLabelCounts() throws {
    for (size, count) in [(WidgetSizeClass.small, 20), (.medium, 40), (.large, 50)] {
      let raw = try SystemFixture.batteries(count)
      let pages = try XCTUnwrap(try face(.attention, raw, .batteries, size).footer?.pages)
      XCTAssertEqual(pages.label, "1 di \(pages.count)")
      let names = try (0..<pages.count).flatMap { lines(try face(.attention, raw, .batteries, size, offset: $0)).map(\.name) }
      XCTAssertEqual(names, (0..<count).map { "Device \($0)" }, "\(size)")
      XCTAssertEqual(try face(.attention, raw, .batteries, size, offset: pages.count).footer?.pages?.page, 0)
      XCTAssertFalse(String(describing: raw).contains("altri"))
    }
    XCTAssertNil(try face(.attention, SystemFixture.batteries(7), .batteries, .small).footer)
  }

  func testRowsTheHubCutAreTold() throws {
    let raw = try SystemFixture.batteries(100, total: 130)
    XCTAssertEqual(try face(.attention, raw, .batteries, .medium).footer?.note, "prime 100 di 130")
    XCTAssertEqual(try face(.attention, raw, .batteries, .medium).header.total?.text, "130")
  }

  func testLargeSaysTheThresholdAndTheTime() throws {
    XCTAssertEqual(try face(.attention, SystemFixture.batteries(12), .batteries, .large).footer?.note, "Soglia 20% · controllato alle 21:00")
    XCTAssertEqual(try face(.attention, SystemFixture.raw("attention"), .offline, .large).footer?.note, "controllato alle 21:00")
  }

  func testEverythingTogether() throws {
    let all = try face(.attention, SystemFixture.raw("attention"), .attention, .large)
    guard case .sections(let sections) = all.body else { return XCTFail("no sections") }
    XCTAssertEqual(sections.map(\.header.title), ["Batterie", "Consumabili", "Scollegati"])
    XCTAssertEqual(sections.map { $0.header.total?.text }, ["2", "2", "1"])
    XCTAssertEqual(sections.map(\.header.note), ["1 non letto", nil, "2 non letti"])
    XCTAssertEqual(all.header.note, "21:00")
    XCTAssertEqual(all.header.title, "Da sistemare")
  }

  // MARK: Old answers

  func testAnOldAnswerKeepsItsNumbersAndSaysWhenTheyWereChecked() throws {
    let raw = try SystemFixture.raw("attention")
    let small = try face(.attention, raw, .batteries, .small, now: later)
    XCTAssertTrue(small.old)
    XCTAssertEqual(lines(small).count, 2)
    XCTAssertEqual(small.footer?.note, "dati del 27 dic, 21:00 · 1 non letto".replacingOccurrences(of: "27 dic, 21:00", with: clock(later)))
    let sizes: [(SystemQuery.Method, String, SystemView)] = [
      (.attention, "attention", .batteries), (.attention, "attention", .attention), (.summary, "summary", .summary), (.cluster, "cluster", .cluster),
      (.recordings, "recordings", .recordings),
    ]
    for (method, name, view) in sizes {
      for size in [WidgetSizeClass.small, .medium, .large, .accessoryRectangular, .accessoryInline, .accessoryCircular] {
        let old = String(describing: try face(method, SystemFixture.raw(name), view, size, now: later))
        XCTAssertTrue(old.contains("21:00"), "\(view) \(size)")
      }
    }
  }

  private func clock(_ now: Date) -> String {
    SystemWords(languages: ["it"], locale: Locale(identifier: "it_IT"), timeZone: SystemFixture.utc).clock(SystemFixture.checked, now: now).text
  }

  /// A duration belongs to the moment the hub looked, not to the moment the old answer is drawn.
  func testTimesDoNotGrowWhileNobodyLooks() throws {
    XCTAssertEqual(lines(try face(.attention, SystemFixture.raw("attention"), .offline, .small, now: later)).first?.value.text, "3 g")
    guard case .figure(let figure) = try face(.cluster, SystemFixture.raw("cluster"), .cluster, .small, now: later).body else { return XCTFail("no figure") }
    XCTAssertEqual(figure.detail.map(\.text), ["Garage node", "spento da 40 min"])
  }

  // MARK: Summary

  func testSummaryFigures() throws {
    guard case .tiles(let tiles, 3, true) = try face(.summary, SystemFixture.raw("summary"), .summary, .medium).body else { return XCTFail("no tiles") }
    XCTAssertEqual(tiles.map(\.value.text), ["7", "1", "1", "–", "2", "90%"])
    XCTAssertEqual(tiles.map(\.value.ink), [.role(.warning), .role(.warning), .role(.danger), .muted, .role(.info), .role(.warning)])
    XCTAssertEqual(tiles.map(\.icon), ["battery-low", "droplet", "wifi-off", "server-off", "download", "hard-drive"])
  }

  func testSummarySaysWhatIsNotKnown() throws {
    let raw = try SystemFixture.raw("summary")
    XCTAssertEqual(try face(.summary, raw, .summary, .medium).header.note, "1 voce non si sa · 1 non letto")
    XCTAssertEqual(try face(.summary, raw, .summary, .small).footer?.note, "1 voce non si sa · 1 non letto")
    let fine: [String: Any] = ["state": "fine", "count": 0, "unread": 0, "worst": []]
    var whole = raw
    for key in ["batteries", "consumables", "offline", "nodesDown", "updates"] { whole[key] = fine }
    whole["storage"] = ["state": "fine", "count": 0, "unread": 0, "worst": [], "class": "x", "usedPercent": 62, "freeBytes": 1]
    let well = try face(.summary, whole, .summary, .medium)
    XCTAssertEqual(well.header.note, "21:00")
    guard case .tiles(let tiles, _, _) = well.body else { return XCTFail("no tiles") }
    XCTAssertTrue(tiles.allSatisfy { $0.value.ink == .role(.success) })
    XCTAssertEqual(tiles.last?.value.text, "62%")
    XCTAssertEqual(try face(.summary, whole, .summary, .accessoryInline).body, .inline("Sistema: tutto a posto".replacingOccurrences(of: "tutto", with: "Tutto")))
  }

  func testAPartialZeroIsNotGreen() throws {
    let raw = try SystemFixture.with(
      SystemFixture.raw("summary"), "batteries", value: ["state": "fine", "count": 0, "unread": 3, "worst": []] as [String: Any])
    guard case .tiles(let tiles, _, _) = try face(.summary, raw, .summary, .small).body else { return XCTFail("no tiles") }
    XCTAssertEqual(tiles[0].value, SystemRun("0", .muted, strong: true))
  }

  func testExtendedSummaryNamesTheWorst() throws {
    guard case .details(let tiles) = try face(.summary, SystemFixture.raw("summary"), .summary, .large).body else { return XCTFail("no details") }
    XCTAssertEqual(
      tiles.map(\.detail),
      ["Cellar door 4% · 1 non letto", "Air filter 3%", "Garden plug da 3 g", "non letti", "Server 0.1.230, Cameras 0.4.12 non riuscito", "Recordings: ne restano 180 GB"])
  }

  func testInlineSaysTheGravestFirst() throws {
    let raw = try SystemFixture.with(
      SystemFixture.raw("summary"), "nodesDown", value: ["state": "attention", "count": 1, "unread": 0, "worst": []] as [String: Any])
    let quiet = try SystemFixture.with(raw, "offline", value: ["state": "fine", "count": 0, "unread": 0, "worst": []] as [String: Any])
    XCTAssertEqual(try face(.summary, quiet, .summary, .accessoryInline).body, .inline("Sistema: 1 nodo spento, 7 batterie"))
  }

  // MARK: Cluster

  func testCluster() throws {
    let raw = try SystemFixture.raw("cluster")
    guard case .figure(let figure) = try face(.cluster, raw, .cluster, .small).body else { return XCTFail("no figure") }
    XCTAssertEqual(figure.value, SystemRun("1", .role(.danger), strong: true))
    XCTAssertEqual(figure.total, "/2")
    let large = try face(.cluster, raw, .cluster, .large)
    guard case .nodes(let nodes, _, let facts) = large.body else { return XCTFail("no nodes") }
    XCTAssertEqual(nodes[0].down?.text, "spento da 40 min")
    XCTAssertEqual(nodes[1].loads.map(\.value), ["34%", "88%"])
    XCTAssertEqual(nodes[1].loads.map(\.bar.ink), [.role(.success), .role(.warning)])
    XCTAssertEqual(facts.map(\.value), ["14 immagini/s", "9 su 10", "61° · Hub"])
    XCTAssertEqual(large.header.note, "1 su 2 accesi")
    XCTAssertEqual(try face(.cluster, raw, .cluster, .accessoryRectangular).body, .rectangle(title: SystemRun("Cluster 1/2", .foreground, strong: true), lines: ["Garage node spento", "da 40 min"]))
    XCTAssertEqual(try face(.cluster, raw, .cluster, .accessoryCircular).body, .circle(icon: "server", value: SystemRun("1/2", .role(.danger), strong: true)))
  }

  func testAnIncompleteClusterIsNeverGreenAndMissingLoadsAreDashes() throws {
    let rows: [[String: Any]] = [["nodeId": "hub", "name": "Hub", "isHub": true, "online": true]]
    let raw = try SystemFixture.with(
      SystemFixture.raw("cluster"), "nodes", value: ["state": "read", "total": 1, "online": 1, "complete": false, "rows": rows] as [String: Any])
    let small = try face(.cluster, raw, .cluster, .small)
    guard case .figure(let figure) = small.body else { return XCTFail("no figure") }
    XCTAssertEqual(figure.value.ink, .muted)
    XCTAssertEqual(small.footer?.note, "di alcuni nodi non si sa")
    guard case .nodes(let nodes, _, _) = try face(.cluster, raw, .cluster, .medium).body else { return XCTFail("no nodes") }
    XCTAssertEqual(nodes[0].loads.map(\.value), ["–", "–"])
    XCTAssertEqual(nodes[0].loads.map(\.bar), [SystemBar(fraction: nil, ink: .muted), SystemBar(fraction: nil, ink: .muted)])
  }

  func testTheNodesNotReadYetAreNoNumbers() throws {
    let raw = try SystemFixture.with(SystemFixture.raw("cluster"), "nodes", value: ["state": "unread"])
    for size in [WidgetSizeClass.small, .medium, .large] {
      let blind = try face(.cluster, raw, .cluster, size)
      XCTAssertEqual(blind.header.total?.text, "–")
      XCTAssertEqual(blind.body, .sentence("Non è stato possibile leggerli", .muted))
    }
  }

  // MARK: Recordings

  func testRecordings() throws {
    let medium = try face(.recordings, SystemFixture.cameras(10), .recordings, .medium)
    XCTAssertEqual(medium.header.note, "9 su 10 registrano")
    XCTAssertEqual(lines(medium).first?.value, SystemRun("ferma 2 h", .role(.danger), strong: true))
    XCTAssertEqual(lines(medium)[1].value.text, "14 g")
    XCTAssertEqual(lines(medium).first?.link, .camera(200))
    XCTAssertEqual(medium.footer?.note, "restano 180 GB")
    guard case .cameras(_, let bar?, _) = medium.body else { return XCTFail("no bar") }
    XCTAssertEqual(bar, SystemBar(fraction: 0.9, ink: .role(.warning)))
    let large = try face(.recordings, SystemFixture.cameras(10), .recordings, .large)
    XCTAssertEqual(lines(large).prefix(2).map(\.value.text), ["ferma da 2 h", "14 giorni"])
    guard case .cameras(_, nil, let storages) = large.body else { return XCTFail("no storages") }
    XCTAssertEqual(storages.map(\.value), ["1,6 di 1,8 TB"])
    XCTAssertEqual(large.footer?.note, "Al ritmo di oggi si tengono circa 14 giorni")
    let many = try face(.recordings, SystemFixture.cameras(24), .recordings, .medium)
    XCTAssertEqual(many.footer?.pages?.label, "1 di 3")
    XCTAssertEqual(many.footer?.note, "restano 180 GB")
    XCTAssertNil(try face(.recordings, SystemFixture.cameras(24), .recordings, .large).footer?.pages)
  }

  func testAWaitingCameraIsNeutralAndNoFault() throws {
    let raw = try SystemFixture.cameras(3, stopped: 0, waiting: 1)
    guard case .figure(let figure) = try face(.recordings, raw, .recordings, .small).body else { return XCTFail("no figure") }
    XCTAssertEqual(figure.value, SystemRun("2", .role(.success), strong: true))
    XCTAssertEqual(figure.detail.map(\.text), ["1 in attesa"])
    let first = try XCTUnwrap(lines(try face(.recordings, raw, .recordings, .medium)).first)
    XCTAssertEqual(first.dot, .muted)
    XCTAssertEqual(first.value, SystemRun("in attesa", .muted, strong: true))
  }

  func testAnUnreadCameraIsNeverAllWell() throws {
    let raw = try SystemFixture.cameras(3, stopped: 0, unread: 1)
    guard case .figure(let figure) = try face(.recordings, raw, .recordings, .small).body else { return XCTFail("no figure") }
    XCTAssertEqual(figure.value.ink, .muted)
    XCTAssertEqual(try face(.recordings, raw, .recordings, .medium).header.note, "1 non letta · 2 su 3 registrano")
  }

  func testUnreadStorageHasNoSpace() throws {
    let raw = try SystemFixture.with(SystemFixture.cameras(10), "storage", value: ["state": "unread"])
    let small = try face(.recordings, raw, .recordings, .small)
    XCTAssertEqual(small.footer?.note, "spazio non letto")
    XCTAssertFalse(String(describing: small).contains("GB"))
  }

  // MARK: Problems

  func testNotAnAdministratorIsASentenceAndNoNumber() {
    let faces = SystemFixture.faces()
    for size in [WidgetSizeClass.small, .medium, .large] {
      XCTAssertEqual(faces.face(.problem(.notAdmin), view: .summary, size: size).body, .sentence("Solo gli amministratori possono vederlo.", .muted))
    }
    XCTAssertEqual(faces.face(.problem(.notAdmin), view: .cluster, size: .accessoryCircular).body, .circle(icon: "network", value: SystemRun("–")))
    XCTAssertEqual(faces.face(.problem(.notAdmin), view: nil, size: .small).body, .sentence("Aggiorna l'app per mostrarlo.", .muted))
  }

  /// A key the catalogs do not hold is drawn as itself: no face may show one.
  func testNoFaceShowsAKey() throws {
    for language in ["it", "en"] {
      for why in SystemProblem.allCases {
        XCTAssertFalse(String(describing: SystemFixture.faces(SystemFixture.checked, language).face(.problem(why), view: .storage, size: .small)).contains("widget.system."))
      }
      let answers: [(SystemQuery.Method, [String: Any], [SystemView])] = [
        (.attention, try SystemFixture.raw("attention"), [.batteries, .consumables, .offline, .attention]),
        (.summary, try SystemFixture.raw("summary"), [.summary, .storage]), (.cluster, try SystemFixture.raw("cluster"), [.cluster]),
        (.recordings, try SystemFixture.cameras(30, waiting: 2, unread: 2), [.recordings]),
      ]
      for (method, raw, views) in answers {
        for view in views {
          for size in [WidgetSizeClass.small, .medium, .large, .accessoryCircular, .accessoryRectangular, .accessoryInline, .accessoryCorner] {
            for now in [SystemFixture.checked, later] {
              XCTAssertFalse(String(describing: try face(method, raw, view, size, now: now, language: language)).contains("widget.system."), "\(view) \(size)")
            }
          }
        }
      }
    }
  }

  func testEveryIconIsInTheCatalog() {
    let icons = SystemView.allCases.map(\.icon) + SystemPartKind.allCases.map(\.icon) + ["server", "chevron-right"]
    for icon in icons { XCTAssertNotNil(CatalogIcons.paths[icon], icon) }
  }

  func testTheCornerNamesWhatItCounts() throws {
    let corner = SystemFixture.faces().corner(.answer(try SystemFixture.answer(.cluster, SystemFixture.raw("cluster"))), view: .cluster)
    XCTAssertEqual(corner.face, .text("1/2"))
    XCTAssertEqual(corner.label, "Cluster")
  }

  // MARK: Words

  func testDurationsAndSizes() {
    let words = SystemWords(languages: ["it"], locale: Locale(identifier: "it_IT"), timeZone: SystemFixture.utc)
    let end = SystemFixture.checked
    let ages: [TimeInterval] = [10, 1200, 21540, 86400, 259_200]
    let said: [String] = ages.map { (age: TimeInterval) -> String in words.duration(from: end.addingTimeInterval(-age), to: end) }
    XCTAssertEqual(said, ["1 min", "20 min", "5 h", "1 g", "3 g"])
    XCTAssertEqual(words.bytes(193_273_528_320), "180 GB")
    XCTAssertEqual(words.used(1_785_847_401_676, of: 1_979_120_929_996), "1,6 di 1,8 TB")
    XCTAssertEqual(words.used(3_221_225_472, of: 1_979_120_929_996), "3 GB di 1,8 TB")
    XCTAssertEqual(words.used(nil, of: 5), "–")
    XCTAssertEqual(words.kept(1, long: true), "1 giorno")
    XCTAssertEqual(words.kept(nil, long: true), "–")
  }
}
