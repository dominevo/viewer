import Foundation
import SwiftUI
import Testing

@testable import PushKitCore
@testable import WidgetViews

// Every system widget (planning#1667) in every size, dark and light, drawn with the sample data of the approved drawings (their
// words are Italian, as the drawings are). `WIDGET_RENDER_OUT` names the directory.

private struct NoAnswer: Error {}

private enum Sample {
  static let checked = Date(timeIntervalSince1970: 1_766_870_040)
  static let ms = checked.timeIntervalSince1970 * 1000
  static let minute = 60_000.0
  static let batteries = [
    ("Cellar door", "Cellar", 4), ("Window sensor", "Office", 9), ("Remote control", "Living room", 12), ("Thermostat", "Bathroom", 14),
    ("Push button", "Entrance", 17), ("Water sensor", "Laundry", 18), ("Door lock", "Garage", 19), ("Door sensor", "Bedroom", 19),
    ("Roller blind", "Office", 19), ("Smoke sensor", "Kitchen", 19), ("Siren", "Entrance", 20), ("Motion sensor", "Stairs", 20),
  ]
  static let cameras = [
    "Courtyard", "Garden", "Entrance", "Driveway", "Garage", "Cellar", "Stairs", "Terrace", "Gate", "Office", "Basement", "Shed", "Balcony",
    "Kitchen", "Laundry", "Porch", "Orchard", "Lobby", "Hallway", "Living room", "Attic", "Pool", "Ramp", "Storeroom",
  ]

  static func family(_ rows: [[String: Any]], threshold: Any = NSNull(), unread: Int = 0) -> [String: Any] {
    ["state": "read", "threshold": threshold, "total": rows.count, "unread": unread, "rows": rows]
  }

  static func attention(batteries count: Int = 7, unread: Int = 0) -> [String: Any] {
    let low: [[String: Any]] = (0..<count).map { index in
      let one = batteries[index % batteries.count]
      return ["deviceId": 1 + index, "name": one.0, "place": one.1, "level": ["value": one.2, "unit": "%"], "word": "low"]
    }
    let items: [[String: Any]] = [("Air filter", 3), ("Black toner", 8), ("Brush", 11)].map {
      ["deviceId": 50, "name": "Device", "place": "Office", "item": ["key": "x", "name": $0.0], "level": ["value": $0.1, "unit": "%"], "word": "low"]
    }
    let bin: [String: Any] = ["deviceId": 51, "name": "Vacuum cleaner", "place": "Living room", "item": ["key": "y", "name": "Dust bin"], "word": "full"]
    let offline: [[String: Any]] = [("Garden socket", "Garden", 3.0 * 24 * 60), ("Gate sensor", "Driveway", 5.0 * 60), ("Stairs light", "Stairs", 20.0)].map {
      ["deviceId": 60, "name": $0.0, "place": $0.1, "word": "offline", "since": ms - $0.2 * minute]
    }
    return stamped(["families": ["batteries": family(low, threshold: 20, unread: unread), "consumables": family(items + [bin], threshold: 15), "offline": family(offline)]])
  }

  static func stamped(_ raw: [String: Any]) -> [String: Any] {
    raw.merging(["status": "ok", "checkedAt": ms, "freshUntil": ms + 15 * minute]) { $1 }
  }

  static func part(_ state: String, _ count: Any, _ worst: [[String: Any]] = [], unread: Any = 0) -> [String: Any] {
    ["state": state, "count": count, "unread": unread, "worst": worst]
  }

  static func summary() -> [String: Any] {
    func low(_ name: String, _ value: Int) -> [String: Any] { ["name": name, "level": ["value": value, "unit": "%"], "word": "low"] }
    return stamped([
      "batteries": part("attention", 7, [low("Cellar door", 4), low("Window sensor", 9)]),
      "consumables": part("attention", 4, [low("Air filter", 3), low("Black toner", 8)]),
      "offline": part("attention", 3, [["name": "Garden socket", "word": "offline", "since": ms - 3 * 24 * 60 * minute]]),
      "nodesDown": part("attention", 1, [["name": "Garage node", "word": "offline", "since": ms - 40 * minute]]),
      "updates": part("attention", 2, [["name": "Hub", "version": "0.1.230", "word": "waiting"], ["name": "Cameras", "word": "waiting"]]),
      "storage": part("attention", 1, [low("Recordings", 91)]).merging(["class": "a", "usedPercent": 91, "freeBytes": 193_273_528_320]) { $1 },
    ])
  }

  static func partlyKnown() -> [String: Any] {
    stamped([
      "batteries": part("fine", 0), "consumables": part("attention", 4), "offline": part("fine", 0), "nodesDown": part("unknown", NSNull(), unread: NSNull()),
      "updates": part("fine", 0), "storage": part("unknown", NSNull(), unread: NSNull()),
    ])
  }

  static func cluster(_ more: Int = 0) -> [String: Any] {
    func node(_ name: String, _ cpu: Int, _ ram: Int) -> [String: Any] {
      ["name": name, "online": true, "cpuPercent": cpu, "cpuState": cpu > 80 ? "attention" : "fine", "memoryPercent": ram, "memoryState": "fine"]
    }
    let down: [String: Any] = ["name": "Garage node", "online": false, "downSince": ms - 40 * minute]
    let rows = [node("Hub", 34, 61), node("Office node", 86, 47), node("Cellar node", 21, 38)] + (0..<more).map { node("Node \($0 + 5)", 30, 40) } + [down]
    return stamped([
      "nodes": ["state": "read", "total": rows.count, "online": rows.count - 1, "complete": true, "rows": rows] as [String: Any],
      "analysis": ["framesPerSecond": 14, "camerasAnalysed": 9, "camerasTotal": 10, "unread": 0], "hottest": ["celsius": 61, "nodeName": "Hub"] as [String: Any],
    ])
  }

  /// Only the storage has something to say.
  static func storage(_ state: String, _ worst: [[String: Any]], percent: Any, unread: Int = 0) -> [String: Any] {
    let quiet = Dictionary(uniqueKeysWithValues: ["batteries", "consumables", "offline", "nodesDown", "updates"].map { ($0, part("fine", 0) as Any) })
    let figures: [String: Any] = ["class": "a", "usedPercent": percent, "freeBytes": percent is NSNull ? NSNull() : 193_273_528_320]
    return stamped(quiet.merging(["storage": part(state, worst.count, worst, unread: unread).merging(figures) { $1 }]) { $1 })
  }

  static func allOn(busy: Bool) -> [String: Any] {
    let rows: [[String: Any]] = [("Hub", busy), ("Office node", false)].map {
      ["name": $0.0, "online": true, "cpuPercent": 30, "cpuState": "fine", "memoryPercent": $0.1 ? 88 : 40, "memoryState": $0.1 ? "attention" : "fine"]
    }
    return stamped(["nodes": ["state": "read", "total": 2, "online": 2, "complete": true, "rows": rows] as [String: Any]])
  }

  static func halfRead() -> [String: Any] {
    let classes: [[String: Any]] = [
      ["class": "a", "name": "Alta qualità", "state": "fine", "usedPercent": 62, "usedBytes": 1.1 * tera, "totalBytes": 1.8 * tera, "unread": 1],
      ["class": "b", "name": "Events", "state": "unknown", "unread": 2],
    ]
    return recordings(10).merging([
      "storage": ["state": "read", "classes": classes, "class": "a", "usedPercent": 62, "freeBytes": 193_273_528_320, "estimatedDays": 14] as [String: Any]
    ]) { $1 }
  }

  private static let giga: Double = 1_073_741_824
  private static let tera: Double = 1_099_511_627_776

  static func recordings(_ count: Int, waiting: Int = 0) -> [String: Any] {
    let days = [13, 14, 13, 12, 11, 14, 13, 12, 11, 14]
    let rows: [[String: Any]] = (0..<count).map { index in
      if index == 0 { return ["deviceId": 1, "name": cameras[0], "state": "stopped", "stoppedSince": ms - 120 * minute] }
      return ["deviceId": index + 1, "name": cameras[index % cameras.count], "state": index <= waiting ? "waiting" : "recording", "daysKept": days[index % 10]]
    }
    let classes: [[String: Any]] = [
      ["class": "a", "name": "Alta qualità", "state": "attention", "usedPercent": 91, "usedBytes": 1.6 * tera, "totalBytes": 1.8 * tera],
      ["class": "b", "name": "Events", "state": "fine", "usedPercent": 42, "usedBytes": 210 * giga, "totalBytes": 500 * giga],
    ]
    return stamped([
      "cameras": ["state": "read", "total": count, "recording": count - 1 - waiting, "stopped": 1, "waiting": waiting, "unread": 0, "rows": rows] as [String: Any],
      "storage": ["state": "read", "classes": classes, "class": "a", "usedPercent": 91, "freeBytes": 193_273_528_320, "estimatedDays": 14] as [String: Any],
    ])
  }
}

private struct SystemFrame: View {
  let face: SystemFace
  let size: WidgetSizeClass
  let canvas: CGSize
  let scheme: ColorScheme

  var body: some View {
    ZStack {
      SystemBackdrop.view(scheme: scheme, accessory: false)
      // The system's own margin on the Home Screen.
      SystemWidgetView(face: face, size: size).padding(16)
    }
    .frame(width: canvas.width, height: canvas.height)
    .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
    .environment(\.colorScheme, scheme)
    .environment(\.widgetRenderingMode, .fullColor)
  }
}

@MainActor
@Suite(.enabled(if: ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] != nil))
struct SystemWidgetRenderTests {
  private func out(_ name: String) throws -> URL {
    let root = ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"].map { URL(fileURLWithPath: $0) } ?? FileManager.default.temporaryDirectory
    let folder = root.appendingPathComponent("system")
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    return folder.appendingPathComponent(name + ".png")
  }

  private func face(
    _ method: SystemQuery.Method, _ raw: [String: Any], _ view: SystemView, _ size: WidgetSizeClass, offset: Int = 0, after: TimeInterval = 60
  ) throws -> SystemFace {
    guard let answer = SystemWire.answer(method, raw: raw) else { throw NoAnswer() }
    let words = SystemWords(languages: ["it"], locale: Locale(identifier: "it_IT"), timeZone: TimeZone(identifier: "UTC") ?? .current)
    return SystemFaces(words: words, now: Sample.checked.addingTimeInterval(after)).face(.answer(answer), view: view, size: size, offset: offset)
  }

  private func write(_ faces: [(SystemFace, WidgetSizeClass)], _ name: String, canvas: @escaping (WidgetSizeClass) -> CGSize = points) throws {
    let sheet = VStack(alignment: .leading, spacing: 16) {
      ForEach([ColorScheme.dark, .light], id: \.self) { scheme in
        HStack(alignment: .top, spacing: 16) {
          ForEach(faces.indices, id: \.self) { index in
            SystemFrame(face: faces[index].0, size: faces[index].1, canvas: canvas(faces[index].1), scheme: scheme)
          }
        }
      }
    }
    .padding(20).background(Color.gray)
    try writePNG(sheet, to: out(name))
  }

  @Test func devices() throws {
    let raw = Sample.attention()
    let twelve = Sample.attention(batteries: 12)
    try write(
      [
        (face(.attention, raw, .batteries, .small), .small), (face(.attention, raw, .consumables, .small), .small),
        (face(.attention, raw, .offline, .small), .small), (face(.attention, Sample.attention(batteries: 20), .batteries, .small, offset: 1), .small),
      ], "devices-small")
    try write(
      [
        (face(.attention, raw, .batteries, .medium), .medium), (face(.attention, twelve, .batteries, .medium), .medium),
        (face(.attention, raw, .offline, .medium), .medium), (face(.attention, Sample.attention(batteries: 30, unread: 2), .batteries, .medium), .medium),
      ], "devices-medium")
    try write(
      [
        (face(.attention, twelve, .batteries, .large), .large), (face(.attention, raw, .attention, .large), .large),
        (face(.attention, Sample.attention(batteries: 40), .batteries, .large, offset: 1), .large),
        (face(.attention, Sample.attention(batteries: 30, unread: 1), .attention, .large), .large),
      ], "devices-large")
  }

  /// The gallery widget with the three families together, on the sizes that have no room for their rows, and a family not read.
  @Test func together() throws {
    let raw = Sample.attention(unread: 2)
    var blind = raw
    var families = blind["families"] as? [String: Any] ?? [:]
    families["consumables"] = ["state": "unread"]
    blind["families"] = families
    try write(
      [
        (face(.attention, raw, .attention, .small), .small), (face(.attention, blind, .attention, .small), .small),
        (face(.attention, raw, .attention, .medium), .medium), (face(.attention, blind, .attention, .medium), .medium),
        (face(.attention, raw, .attention, .large), .large),
      ], "together")
  }

  @Test func summary() throws {
    let raw = Sample.summary()
    try write(
      [
        (face(.summary, raw, .summary, .small), .small), (face(.summary, raw, .summary, .medium), .medium), (face(.summary, raw, .summary, .large), .large),
        (face(.summary, Sample.partlyKnown(), .summary, .medium), .medium),
      ], "summary")
  }

  @Test func cluster() throws {
    let raw = Sample.cluster()
    try write(
      [
        (face(.cluster, raw, .cluster, .small), .small), (face(.cluster, raw, .cluster, .medium), .medium), (face(.cluster, raw, .cluster, .large), .large),
        (face(.cluster, Sample.cluster(8), .cluster, .medium), .medium), (face(.cluster, Sample.cluster(8), .cluster, .large), .large),
      ], "cluster")
  }

  @Test func recordings() throws {
    let ten = Sample.recordings(10)
    let many = Sample.recordings(24)
    try write(
      [
        (face(.recordings, ten, .recordings, .small), .small), (face(.recordings, ten, .recordings, .medium), .medium),
        (face(.recordings, ten, .recordings, .large), .large),
      ], "recordings-10")
    try write(
      [
        (face(.recordings, many, .recordings, .medium), .medium), (face(.recordings, many, .recordings, .large), .large),
        (face(.recordings, Sample.recordings(4, waiting: 2), .recordings, .medium), .medium),
      ], "recordings-24")
  }

  @Test func oldAnswersAndProblems() throws {
    let raw = Sample.attention(batteries: 7, unread: 2)
    let hours: TimeInterval = 2 * 3600
    let words = SystemWords(languages: ["it"], locale: Locale(identifier: "it_IT"), timeZone: TimeZone(identifier: "UTC") ?? .current)
    let faces = SystemFaces(words: words, now: Sample.checked)
    try write(
      [
        (face(.attention, raw, .batteries, .small, after: hours), .small), (face(.attention, Sample.attention(batteries: 0), .batteries, .small), .small),
        (face(.attention, Sample.attention(batteries: 0, unread: 2), .batteries, .small), .small), (faces.face(.problem(.notAdmin), view: .summary, size: .small), .small),
        (face(.summary, Sample.summary(), .summary, .medium, after: hours), .medium), (face(.recordings, Sample.recordings(24), .recordings, .medium, after: hours), .medium),
        (faces.face(.problem(.notAdmin), view: .cluster, size: .medium), .medium),
      ], "states")
  }

  /// What is wrong or was not read is told beside the figures (planning#1667 review).
  @Test func truth() throws {
    let blindAlarm = Sample.storage("attention", [["name": "Recordings", "word": "low"]], percent: NSNull())
    let partly = Sample.storage("fine", [], percent: 62, unread: 2)
    let noSpace = Sample.recordings(10).merging(["storage": ["state": "unread"]]) { $1 }
    try write(
      [
        (face(.summary, blindAlarm, .summary, .small), .small), (face(.summary, blindAlarm, .summary, .large), .large), (face(.summary, partly, .summary, .large), .large),
      ], "truth-storage")
    try write(
      [
        (face(.recordings, noSpace, .recordings, .small), .small), (face(.recordings, noSpace, .recordings, .medium), .medium),
        (face(.recordings, noSpace, .recordings, .large), .large), (face(.recordings, Sample.halfRead(), .recordings, .small), .small),
        (face(.recordings, Sample.halfRead(), .recordings, .medium), .medium), (face(.recordings, Sample.halfRead(), .recordings, .large), .large),
      ], "truth-recordings")
    let old: TimeInterval = 26 * 3600
    let circles = try [face(.summary, blindAlarm, .storage, .accessoryCircular), face(.summary, partly, .storage, .accessoryCircular)]
    let boxes = try [
      face(.cluster, Sample.allOn(busy: true), .cluster, .accessoryRectangular), face(.cluster, Sample.allOn(busy: false), .cluster, .accessoryRectangular),
      face(.recordings, noSpace, .recordings, .accessoryRectangular), face(.attention, Sample.attention(unread: 2), .batteries, .accessoryRectangular, after: old),
      face(.attention, Sample.attention(unread: 2), .batteries, .accessoryRectangular, after: 7200), face(.summary, partly, .summary, .accessoryRectangular, after: old),
    ]
    try accessorySheet(line: face(.summary, blindAlarm, .storage, .accessoryInline), circles: circles, boxes: boxes, "truth-accessories")
  }

  /// The smallest phone: 148 pt squares.
  @Test func theSmallestPhone() throws {
    let raw = Sample.attention(unread: 2)
    try write(
      [
        (face(.attention, raw, .batteries, .small), .small), (face(.attention, Sample.attention(batteries: 20, unread: 2), .batteries, .small), .small),
        (face(.summary, Sample.summary(), .summary, .small), .small), (face(.cluster, Sample.cluster(), .cluster, .small), .small),
        (face(.recordings, Sample.recordings(10), .recordings, .small), .small), (face(.recordings, Sample.recordings(10), .recordings, .medium), .medium),
        (face(.cluster, Sample.cluster(2), .cluster, .medium), .medium), (face(.recordings, Sample.recordings(10), .recordings, .large), .large),
      ], "smallest-phone"
    ) { size in
      switch size {
      case .small: return CGSize(width: 148, height: 148)
      case .medium: return CGSize(width: 321, height: 148)
      default: return CGSize(width: 321, height: 324)
      }
    }
  }

  @Test func accessories() throws {
    let circles: [SystemFace] = try [
      face(.attention, Sample.attention(), .batteries, .accessoryCircular), face(.cluster, Sample.cluster(), .cluster, .accessoryCircular),
      face(.recordings, Sample.recordings(10), .recordings, .accessoryCircular), face(.summary, Sample.summary(), .storage, .accessoryCircular),
      face(.cluster, Sample.cluster(), .cluster, .accessoryCircular, after: 7200),
    ]
    let boxes: [SystemFace] = try [
      face(.cluster, Sample.cluster(), .cluster, .accessoryRectangular), face(.recordings, Sample.recordings(10), .recordings, .accessoryRectangular),
      face(.attention, Sample.attention(), .batteries, .accessoryRectangular), face(.summary, Sample.summary(), .summary, .accessoryRectangular),
      face(.cluster, Sample.cluster(), .cluster, .accessoryRectangular, after: 7200),
    ]
    try accessorySheet(line: face(.summary, Sample.summary(), .summary, .accessoryInline), circles: circles, boxes: boxes, "accessories")
  }

  private func accessorySheet(line: SystemFace, circles: [SystemFace], boxes: [SystemFace], _ name: String) throws {
    let sheet = VStack(alignment: .leading, spacing: 14) {
      SystemWidgetView(face: line, size: .accessoryInline)
      HStack { ForEach(circles.indices, id: \.self) { SystemWidgetView(face: circles[$0], size: .accessoryCircular).frame(width: 72, height: 72).background(.white.opacity(0.14), in: Circle()) } }
      LazyVGrid(columns: [GridItem(.fixed(172)), GridItem(.fixed(172))]) {
        ForEach(boxes.indices, id: \.self) { SystemWidgetView(face: boxes[$0], size: .accessoryRectangular).frame(width: 160, height: 72) }
      }
    }
    .padding(20).background(Color(white: 0.2)).foregroundStyle(.white).environment(\.colorScheme, .dark).environment(\.widgetRenderingMode, .vibrant)
    try writePNG(sheet, to: out(name))
  }
}
