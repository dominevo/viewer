import AppKit
import Foundation
import SwiftUI
import Testing

@testable import PushKitCore
@testable import WatchContentHost
@testable import WatchCore

// The notification's buttons on the watch (planning#1635), in the view the long look and the notification's page show. This Mac
// draws a footnote at 10 points and a watch at about 13: 130 points of width stand in for the small watch's proportions.

private let widths: [CGFloat] = [130, 168, 197]

private func rule(_ id: String, _ title: String, _ icon: String, locked: Bool = false, destructive: Bool = false) -> ButtonRecord {
  ButtonRecord(
    identifier: id,
    action: ActionModel(type: .rule, value: nil, title: title, icon: icon, destructive: destructive, authenticationRequired: locked, ruleCode: id))
}
private func mute(_ minutes: Int, _ title: String) -> ButtonRecord {
  ButtonRecord(identifier: "m\(minutes)", action: ActionModel(type: .snooze, value: nil, title: title, typed: true, minutes: minutes))
}
private let door = rule("door", "Apri porta", "open", locked: true)
private let light = rule("light", "Accendi luce", "light")
private let gate = rule("gate", "Apri cancello", "open", locked: true)
private let siren = rule("siren", "Suona sirena", "alert", destructive: true)
private let long = rule("long", "Accendi tutte le luci di casa, una dopo l'altra", "light")
private let mutes = [mute(30, "Silenzia 30 min"), mute(60, "Silenzia 1 h"), mute(120, "Silenzia 2 h")]

private func after(_ button: ButtonRecord, _ outcome: ActionOutcome?) -> WatchNotificationRuns {
  var runs = WatchNotificationRuns()
  _ = runs.begin(button.identifier)
  if let outcome { runs.finish(button, outcome: outcome) }
  return runs
}

private func view(
  _ buttons: [ButtonRecord], width: CGFloat, runs: WatchNotificationRuns = WatchNotificationRuns(), choosing: Bool = false,
  lock: String? = nil, left: Int = 0, opens: Set<WatchNotificationChoice> = [.device, .page, .review], language: String = "it"
) -> WatchActionsView {
  WatchActionsView(
    buttons: buttons, runs: runs, isChoosingMute: choosing, stoppedByLock: lock, leftToPhone: left, opens: opens, width: width,
    isPressable: runs.isPressable, languages: [language])
}

@MainActor
private func height(_ view: some View, width: CGFloat) -> CGFloat {
  NSHostingController(rootView: view).sizeThatFits(in: CGSize(width: width, height: .greatestFiniteMagnitude)).height
}

/// The notification's title, line and picture around the buttons, in their real order; its alarm, when it has one.
private struct Look: View {
  let grid: WatchActionsView
  var alarm: AlarmButtons?
  var title = "Campanello"
  var line = "Qualcuno ha suonato"

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(title).font(.headline).foregroundStyle(WatchPalette.foreground)
      Text(line).font(.caption2).foregroundStyle(WatchPalette.muted)
      if let alarm { WatchAlarmView(buttons: alarm, isPressable: alarm.isPressable, languages: ["it"]).padding(.top, 4) }
      RoundedRectangle(cornerRadius: 8).fill(Color(red: 0.24, green: 0.31, blue: 0.36)).frame(height: 60)
      grid
    }
  }
}

@MainActor
struct WidgetRenderWatchActionsTests {
  @Test("sending and sent move nothing below the button", arguments: widths)
  func aTapKeepsTheHeight(width: CGFloat) {
    for buttons in [[door, light], [long]] {
      let before = height(view(buttons, width: width), width: width)
      for outcome in [nil, ActionOutcome.completed] {
        #expect(height(view(buttons, width: width, runs: after(buttons[0], outcome)), width: width) == before)
      }
    }
  }

  @Test("every failure and the lock are said under the row", arguments: widths)
  func reasons(width: CGFloat) {
    let before = height(view([door, light] + mutes, width: width), width: width)
    for outcome in [ActionOutcome.failed("gone"), .failed("network"), .failed("http-409-already-used"), .failed("not-sent")] {
      #expect(height(view([door, light] + mutes, width: width, runs: after(light, outcome)), width: width) > before + 10)
      // Also of a duration that "Mute" hides.
      #expect(height(view([door, light] + mutes, width: width, runs: after(mutes[1], outcome)), width: width) > before + 10)
    }
    #expect(height(view([door, light] + mutes, width: width, lock: "door"), width: width) > before + 10)
  }

  @Test("two buttons share a row, a lone or a long one takes it whole", arguments: widths)
  func columns(width: CGFloat) {
    func tall(_ buttons: [ButtonRecord]) -> CGFloat { height(view(buttons, width: width, opens: []), width: width) }
    #expect(tall([door, light]) < tall([door]) + 24)
    #expect(tall([door, light, gate]) > tall([door, light]) + 40)
    #expect(tall([door, long]) > tall([door]) + 40)
  }

  @Test("the two ways into the app stay side by side", arguments: widths)
  func ways(width: CGFloat) {
    #expect(height(view([], width: width, opens: [.device, .page]), width: width) == height(view([], width: width, opens: [.page]), width: width))
  }

  @Test("large text stands in one column", arguments: widths)
  func largeText(width: CGFloat) {
    func tall(_ size: DynamicTypeSize) -> CGFloat { height(view([door, light], width: width).environment(\.dynamicTypeSize, size), width: width) }
    #expect(tall(.xxLarge) > tall(.large) + 24)
    #expect(tall(.accessibility3) > tall(.large) + 24)
  }

  @Test("the states render to PNGs", .enabled(if: ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] != nil))
  func pictures() throws {
    guard let path = ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] else { return }
    let directory = URL(fileURLWithPath: path)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let mark = AlarmMark(role: .disarm, current: "away")
    let disarm = ButtonRecord(
      identifier: "disarm", action: ActionModel(type: .rule, value: nil, title: "Disarma", destructive: true, ruleCode: "d", alarm: mark))
    let home = ButtonRecord(
      identifier: "home", action: ActionModel(type: .rule, value: nil, title: "Casa", ruleCode: "h", alarm: AlarmMark(role: .arm, mode: "home")))
    let alarm = try #require(AlarmButtons([disarm, home], unlocked: { true }))
    for width in widths {
      func look(_ grid: WatchActionsView) -> AnyView { AnyView(Look(grid: grid)) }
      let four = [door, light, gate, siren] + mutes
      let sheets: [(String, [AnyView])] = [
        ("1-count", [
          look(view(four, width: width)), look(view([door, light, gate] + mutes, width: width)), look(view([door] + mutes, width: width)),
          look(view([], width: width)),
        ]),
        ("2-names", [
          look(view([door, light, long] + mutes, width: width)), look(view([long, door, light], width: width, opens: [.page])),
          look(view(four, width: width, choosing: true)), look(view([door, light], width: width, left: 2, opens: [.device])),
        ]),
        ("3-large-rtl", [
          AnyView(look(view([door, light] + mutes, width: width)).environment(\.dynamicTypeSize, .accessibility1)),
          AnyView(look(view(four, width: width)).environment(\.layoutDirection, .rightToLeft)),
          AnyView(look(view([door, light, long] + mutes, width: width)).environment(\.layoutDirection, .rightToLeft)),
          AnyView(Look(grid: view([light, siren] + mutes, width: width), alarm: alarm, title: "Allarme inserito", line: "Fuori, adesso")),
        ]),
        ("4-after", [
          look(view([door, light] + mutes, width: width, runs: after(door, nil))),
          look(view([door, light] + mutes, width: width, runs: after(door, .completed))),
          look(view([door, light] + mutes, width: width, runs: after(door, .failed("network")))),
          look(view([door, light] + mutes, width: width, runs: after(light, .failed("http-409-already-used")))),
          look(view([door, light] + mutes, width: width, runs: after(mutes[0], .failed("http-500")), lock: "door")),
          AnyView(WatchAlarmConfirmView(record: door, current: nil, languages: ["it"])),
        ]),
      ]
      for (name, scenes) in sheets {
        let sheet = HStack(alignment: .top, spacing: 14) {
          ForEach(scenes.indices, id: \.self) { scenes[$0].frame(width: width).padding(8).background(Color.black, in: RoundedRectangle(cornerRadius: 22)) }
        }
        try writePNG(
          sheet.padding(14).background(Color(white: 0.25)).environment(\.colorScheme, .dark),
          to: directory.appendingPathComponent("watch-actions-\(name)-\(Int(width)).png"))
      }
    }
  }
}
