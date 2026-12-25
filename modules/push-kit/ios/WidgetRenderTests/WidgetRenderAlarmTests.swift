import Foundation
import SwiftUI
import Testing

@testable import NotificationContentHost
@testable import PushKitCore
@testable import WidgetViews

// The alarm's buttons inside an expanded notification (planning#1550): the real view the content extension shows, under the
// real content area. The PNGs (light and dark, Italian) are written only when WIDGET_RENDER_OUT is set; the checks always run.

private let usual: CGFloat = 358
/// The notification of a 320 pt wide iPhone.
private let narrow: CGFloat = 304

private func button(_ id: String, _ title: String, _ mark: AlarmMark, destructive: Bool = false) -> ButtonRecord {
  ButtonRecord(identifier: id, action: ActionModel(type: .rule, value: nil, title: title, destructive: destructive, ruleCode: id, alarm: mark))
}

private let modes = [
  button("home", "Arma casa", AlarmMark(role: .arm, mode: "home")), button("away", "Arma fuori", AlarmMark(role: .arm, mode: "away")),
  button("night", "Arma notte", AlarmMark(role: .arm, mode: "night")),
]
private let armAnyway = button("anyway", "Arma comunque", AlarmMark(role: .armAnyway), destructive: true)
private let disarm = button("disarm", "Disarma", AlarmMark(role: .disarm), destructive: true)
private func exclude(_ device: String?, camera: Bool = true) -> ButtonRecord {
  button("exclude", "Escludi fino al disinserimento", AlarmMark(role: .bypassInput, device: device, camera: camera))
}
private let longName = "Telecamera del vialetto d'ingresso accanto al garage"

private func buttons(_ records: [ButtonRecord], tapped: String? = nil, outcome: ActionOutcome? = nil) throws -> AlarmButtons {
  var buttons = try #require(AlarmButtons(records, unlocked: { true }))
  if let tapped {
    let start = buttons.begin(tapped, unlocked: { true })
    #expect(start == .send)
    if let outcome { buttons.finish(tapped, outcome: outcome) }
  }
  return buttons
}

/// Shown on an unlocked phone, tapped on a locked one.
private func lockedAtTheTap() throws -> AlarmButtons {
  let flagged = ButtonRecord(
    identifier: "disarm",
    action: ActionModel(
      type: .rule, value: nil, title: "Disarma", destructive: true, authenticationRequired: true, ruleCode: "disarm", alarm: AlarmMark(role: .disarm)))
  var buttons = try #require(AlarmButtons([flagged], unlocked: { true }))
  let start = buttons.begin("disarm", unlocked: { false })
  #expect(start == .movedToMenu)
  return buttons
}

private func area(_ name: String) throws -> WidgetDraw {
  let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
  let body = try Data(contentsOf: root.appendingPathComponent("Tests/Fixtures/content/\(name).json"))
  return try NotificationContentWire.decode(body).get().draw()
}

/// The parts in the extension's order and gaps, over the notification's surface. The header and the picture stand in for the
/// extension's own (UIKit).
private struct Notification: View {
  let title: String
  let line: String
  var draw: WidgetDraw?
  var picture: CGFloat?
  let buttons: AlarmButtons
  let scheme: ColorScheme
  var type: DynamicTypeSize = .large
  var width: CGFloat = usual

  private var palette: Palette { (scheme == .light ? PaletteScheme.light : PaletteScheme.dark).palette }

  var body: some View {
    VStack(alignment: .leading, spacing: CGFloat(ContentSizing.spacing)) {
      VStack(alignment: .leading, spacing: 2) {
        Text(title).font(.system(size: 16, weight: .semibold)).foregroundStyle(palette.foreground.swiftUI)
        Text(line).font(.system(size: 12)).foregroundStyle(palette.foregroundMuted.swiftUI)
      }
      .padding(.horizontal, CGFloat(PanelMargins.side)).padding(.vertical, 8)
      if let picture { palette.neutralFill.swiftUI.frame(height: picture) }
      if let draw {
        NotificationContentView(
          area: NotificationContentFitter.area(of: draw, width: Double(width), typeSize: type), pages: NotificationPages())
      }
      AlarmButtonsView(buttons: buttons, languages: ["it"])
    }
    .padding(.bottom, CGFloat(ContentSizing.bottomPadding))
    .frame(width: width)
    .background(palette.surface.swiftUI)
    .environment(\.colorScheme, scheme)
    .environment(\.dynamicTypeSize, type)
  }
}

@MainActor
private func height(_ buttons: AlarmButtons, type: DynamicTypeSize = .large, width: CGFloat = usual) -> CGFloat {
  let renderer = ImageRenderer(content: AlarmButtonsView(buttons: buttons, languages: ["it"]).frame(width: width).environment(\.dynamicTypeSize, type))
  renderer.scale = 1
  return CGFloat(renderer.cgImage?.height ?? 0)
}

@Suite("the alarm buttons of a notification")
struct WidgetRenderAlarmTests {
  @Test("a tap on Disarm moves nothing below it", arguments: [ActionOutcome?.none, .completed])
  @MainActor
  func aTapKeepsTheHeight(outcome: ActionOutcome?) throws {
    let records = [disarm, exclude("Camera Porch")]
    #expect(height(try buttons(records, tapped: "disarm", outcome: outcome)) == height(try buttons(records)))
  }

  @Test("one mode is as tall as three, and a long device name wraps instead of being cut")
  @MainActor
  func shapes() throws {
    #expect(height(try buttons([modes[1]])) == height(try buttons(modes)))
    #expect(height(try buttons([disarm, exclude(longName)])) > height(try buttons([disarm, exclude("Camera")])) + 10)
  }

  @Test("the buttons and the least picture leave room on a small iPhone")
  @MainActor
  func smallPhone() throws {
    let worst = height(try buttons([disarm, exclude(longName)]), width: narrow)
    #expect(Double(worst) + ContentSizing.minPictureHeight < 568 * ContentSizing.viewedShare)
  }

  @Test("the states render to PNGs, light and dark", .enabled(if: ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] != nil))
  @MainActor
  func renderStates() throws {
    guard let path = ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] else { return }
    let directory = URL(fileURLWithPath: path, isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let (refused, armed, triggered) = (try area("alarm-refused"), try area("alarm-armed"), try area("alarm-triggered"))
    for (word, scheme) in [("dark", ColorScheme.dark), ("light", .light)] {
      func disarmed(_ buttons: AlarmButtons, type: DynamicTypeSize = .large, width: CGFloat = usual) -> Notification {
        Notification(title: "Allarme disinserito", line: "Allarme disinserito", buttons: buttons, scheme: scheme, type: type, width: width)
      }
      func alarm(_ buttons: AlarmButtons, picture: CGFloat = 201, type: DynamicTypeSize = .large, width: CGFloat = usual) -> Notification {
        Notification(
          title: "ALLARME", line: "Scattato da Intrusione notte su Camera Porch", draw: triggered, picture: picture, buttons: buttons,
          scheme: scheme, type: type, width: width)
      }
      let incident = [disarm, exclude("Camera Porch")]
      let scenes: [(String, Notification)] = [
        ("1-disarmed", disarmed(try buttons(modes))),
        ("1b-sending", disarmed(try buttons(modes, tapped: "away"))),
        ("1c-sent", disarmed(try buttons(modes, tapped: "away", outcome: .completed))),
        ("1d-unanswered", disarmed(try buttons(modes, tapped: "away", outcome: .failed("network")))),
        ("1e-refused", disarmed(try buttons(modes, tapped: "away", outcome: .failed("http-409-refused")))),
        ("1g-not-sent", disarmed(try buttons(modes, tapped: "away", outcome: .failed("not-sent")))),
        ("1f-one-mode", disarmed(try buttons([modes[1]]))),
        ("2-arm-refused", Notification(
          title: "Inserimento Fuori rifiutato", line: "2 dispositivi aperti", draw: refused, buttons: try buttons([armAnyway]), scheme: scheme)),
        ("3-armed", Notification(
          title: "Allarme attivo: Fuori", line: "4 attivi, 1 saltato", draw: armed, buttons: try buttons([disarm]), scheme: scheme)),
        ("4-triggered", alarm(try buttons(incident))),
        ("4b-disarm-sent", alarm(try buttons(incident, tapped: "disarm", outcome: .completed))),
        ("4c-exclude-sent", alarm(try buttons(incident, tapped: "exclude", outcome: .completed))),
        ("4d-disarm-expired", alarm(try buttons(incident, tapped: "disarm", outcome: .failed("gone")))),
        ("4g-disarm-failed", alarm(try buttons(incident, tapped: "disarm", outcome: .failed("http-500-failed")))),
        ("4h-disarm-unanswered", alarm(try buttons(incident, tapped: "disarm", outcome: .failed("network")))),
        ("4i-disarm-used", alarm(try buttons(incident, tapped: "disarm", outcome: .failed("http-409-already-used")))),
        ("4j-back-in-the-menu", alarm(try lockedAtTheTap())),
        ("4e-long-name", alarm(try buttons([disarm, exclude(longName)]))),
        ("4f-no-device-name", alarm(try buttons([disarm, exclude(nil)]))),
        ("5-small-iphone", alarm(try buttons([disarm, exclude(longName)]), picture: 120, width: narrow)),
        ("5b-small-iphone-modes", disarmed(try buttons(modes), width: narrow)),
        ("6-accessibility2-modes", disarmed(try buttons(modes, tapped: "away", outcome: .completed), type: .accessibility2)),
        ("6c-accessibility2-unanswered", disarmed(try buttons(modes, tapped: "away", outcome: .failed("network")), type: .accessibility2)),
        ("6d-accessibility2-disarm-unanswered", alarm(
          try buttons(incident, tapped: "disarm", outcome: .failed("network")), picture: 120, type: .accessibility2, width: narrow)),
        ("6b-accessibility2-triggered", alarm(try buttons(incident), picture: 120, type: .accessibility2)),
      ]
      for (name, scene) in scenes { try writePNG(scene, to: directory.appendingPathComponent("\(name)-\(word).png")) }
    }
  }
}
