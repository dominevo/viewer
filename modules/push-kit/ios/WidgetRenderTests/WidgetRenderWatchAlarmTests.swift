import AppKit
import Foundation
import SwiftUI
import Testing

@testable import PushKitCore
@testable import WatchContentHost
@testable import WatchCore

// The alarm's buttons on the watch (planning#1550), in the view the long look and the notification's page show, at the widths
// of the smallest and the largest watch the kit runs on. The watch is always dark.

private let widths: [CGFloat] = [168, 197]
private let languages = ["it", "en"]
private let longName = "Camera over the front porch, right beside the double garage door"

private func button(
  _ id: String, _ title: String, _ role: AlarmMark.Role, mode: String? = nil, device: String? = nil, camera: Bool = false,
  current: String? = nil, destructive: Bool = false
) -> ButtonRecord {
  ButtonRecord(
    identifier: id,
    action: ActionModel(
      type: .rule, value: nil, title: title, destructive: destructive, authenticationRequired: role != .arm, ruleCode: id,
      alarm: AlarmMark(role: role, mode: mode, device: device, camera: camera, current: current)))
}

private func words(_ language: String) -> (disarm: String, anyway: String, armed: String, away: String, refused: String, open: String, off: String) {
  language == "it"
    ? ("Disarma", "Arma comunque", "Allarme inserito", "Fuori, adesso", "Allarme non inserito", "Una porta è aperta", "Allarme disinserito")
    : ("Disarm", "Arm anyway", "Alarm armed", "Away, now", "Alarm not armed", "A door is open", "Alarm disarmed")
}

private func modes(_ names: [String], current: String? = nil) -> [ButtonRecord] {
  names.enumerated().map { button($1, "Arm \($1)", .arm, mode: $1, current: $0 == 0 ? current : nil) }
}
private func armed(_ language: String) -> [ButtonRecord] {
  [button("disarm", words(language).disarm, .disarm, current: "away", destructive: true)] + modes(["home", "night", "vacation"])
}
private func refused(_ language: String, device: String = "Front door", camera: Bool = false) -> [ButtonRecord] {
  [
    button("exclude", "Exclude", .bypassInput, device: device, camera: camera, current: "disarmed"),
    button("anyway", words(language).anyway, .armAnyway, mode: "away"),
  ] + modes(["home", "night"])
}

private func buttons(_ records: [ButtonRecord], tapped: String? = nil, outcome: ActionOutcome? = nil) throws -> AlarmButtons {
  var buttons = try #require(AlarmButtons(records, unlocked: { true }))
  if let tapped {
    #expect(buttons.begin(tapped, unlocked: { true }) == .send)
    if let outcome { buttons.finish(tapped, outcome: outcome) }
  }
  return buttons
}

private func view(_ buttons: AlarmButtons, language: String, missed: Bool = false, lock: String? = nil) -> WatchAlarmView {
  WatchAlarmView(buttons: buttons, missed: missed, stoppedByLock: lock, isPressable: buttons.isPressable, languages: [language])
}

/// The title and the text stand in for the notification's own.
private struct Look<Content: View>: View {
  let title: String
  let line: String
  @ViewBuilder let content: Content

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      if !title.isEmpty {
        Text(title).font(.headline).foregroundStyle(WatchPalette.foreground)
        Text(line).font(.footnote).foregroundStyle(WatchPalette.muted)
      }
      content.padding(.top, 4)
    }
  }
}

@MainActor
private func height(_ view: some View, width: CGFloat) -> CGFloat {
  NSHostingController(rootView: view).sizeThatFits(in: CGSize(width: width, height: .greatestFiniteMagnitude)).height
}

@MainActor
struct WidgetRenderWatchAlarmTests {
  @Test("sending and sent move nothing below the button", arguments: widths, ["night", "disarm"])
  func aTapKeepsTheHeight(width: CGFloat, id: String) throws {
    let before = height(view(try buttons(armed("it")), language: "it"), width: width)
    #expect(height(view(try buttons(armed("it"), tapped: id), language: "it"), width: width) == before)
    #expect(height(view(try buttons(armed("it"), tapped: id, outcome: .completed), language: "it"), width: width) == before)
  }

  @Test("every failure and the lock are said under the button", arguments: widths)
  func reasons(width: CGFloat) throws {
    for id in ["night", "disarm"] {
      let before = height(view(try buttons(armed("it")), language: "it"), width: width)
      for outcome in [ActionOutcome.failed("gone"), .failed("network"), .failed("http-409-already-used"), .failed("not-sent"), .failed("no-credentials")] {
        #expect(height(view(try buttons(armed("it"), tapped: id, outcome: outcome), language: "it"), width: width) > before + 10)
      }
      #expect(height(view(try buttons(armed("it")), language: "it", lock: id), width: width) > before + 10)
    }
  }

  @Test("a missed notification does not say that the alarm is disarmed, nor which mode it is in", arguments: widths)
  func missed(width: CGFloat) throws {
    let off = try buttons(modes(["home", "away", "night"], current: "disarmed"))
    #expect(height(view(off, language: "it", missed: true), width: width) < height(view(off, language: "it"), width: width) - 40)
    // Two modes to press and the current one: without it one row of tiles is enough.
    let on = try buttons([button("disarm", "Disarma", .disarm, current: "away")] + modes(["home", "night"]))
    #expect(height(view(on, language: "it", missed: true), width: width) < height(view(on, language: "it"), width: width) - 40)
  }

  @Test("a long device name is whole", arguments: widths)
  func longDevice(width: CGFloat) throws {
    func tall(_ device: String) throws -> CGFloat { height(view(try buttons(refused("it", device: device)), language: "it"), width: width) }
    #expect(try tall(longName) > tall("Porta"))
    #expect(try tall(longName + " " + longName) > tall(longName) + 10)
  }

  @Test("the states render to PNGs", .enabled(if: ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] != nil))
  func pictures() throws {
    guard let path = ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] else { return }
    let directory = URL(fileURLWithPath: path)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    for language in languages {
      let word = words(language)
      func live(_ tapped: String? = nil, _ outcome: ActionOutcome? = nil, lock: String? = nil) throws -> AnyView {
        AnyView(Look(title: word.armed, line: word.away) { view(try! buttons(armed(language), tapped: tapped, outcome: outcome), language: language, lock: lock) })
      }
      func open(_ records: [ButtonRecord], _ tapped: String? = nil, _ outcome: ActionOutcome? = nil) throws -> AnyView {
        AnyView(Look(title: word.refused, line: word.open) { view(try! buttons(records, tapped: tapped, outcome: outcome), language: language) })
      }
      func ask(_ id: String, _ records: [ButtonRecord], _ current: AlarmButtons.Current?) throws -> AnyView {
        let record = try #require(records.first { $0.identifier == id })
        return AnyView(WatchAlarmConfirmView(record: record, current: current, languages: [language]))
      }
      let incident = armed(language) + [button("exclude", "Exclude", .bypassInput, device: "Front door", camera: true)]
      let sheets: [(String, [AnyView])] = [
        ("1-ask", [
          try live(), try open(refused(language)), try ask("disarm", armed(language), .mode("away")), try ask("exclude", refused(language), .disarmed),
          try ask("anyway", refused(language), .disarmed),
        ]),
        ("2-after", [
          try live("night"), try live("night", .completed), try live("disarm"), try live("disarm", .completed), try open(refused(language), "exclude", .completed),
        ]),
        ("3-failed", [
          try live("night", .failed("network")), try live("night", .failed("gone")), try live("disarm", .failed("http-409-already-used")),
          try live("disarm", .failed("not-sent")), try live(lock: "disarm"),
        ]),
        ("4-other", [
          AnyView(Look(title: word.off, line: "") { view(try! buttons(modes(["home", "away", "night"], current: "disarmed")), language: language) }),
          AnyView(Look(title: word.armed, line: word.away) { view(try! buttons(incident), language: language) }),
          try open(refused(language, device: longName, camera: true)), try live("night", .failed("http-409-outside-schedule")),
          try live("disarm", .failed("http-409-refused")),
        ]),
      ]
      let missed: [AnyView] = [
        AnyView(Look(title: word.armed, line: word.away) { view(try! buttons(armed(language)), language: language, missed: true) }),
        AnyView(
          Look(title: word.off, line: "") {
            view(try! buttons(modes(["home", "away", "night"], current: "disarmed")), language: language, missed: true)
          }),
        try ask("disarm", armed(language), nil),
      ]
      for (name, scenes) in sheets + [("5-missed", missed)] {
        for width in widths {
          let sheet = HStack(alignment: .top, spacing: 14) {
            ForEach(scenes.indices, id: \.self) { scenes[$0].frame(width: width).padding(8).background(Color.black, in: RoundedRectangle(cornerRadius: 22)) }
          }
          try writePNG(
            sheet.padding(14).background(Color(white: 0.25)).environment(\.colorScheme, .dark),
            to: directory.appendingPathComponent("watch-alarm-\(name)-\(language)-\(Int(width)).png"))
        }
      }
    }
  }
}
