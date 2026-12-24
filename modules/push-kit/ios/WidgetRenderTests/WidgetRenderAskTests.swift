import Foundation
import SwiftUI
import Testing

@testable import NotificationContentHost
@testable import PushKitCore
@testable import WidgetViews

// The answer block of an expanded notification (planning#1504): the real view the content extension shows, at each
// state a person meets. The PNGs (light and dark, English and Italian) are written only when WIDGET_RENDER_OUT is set;
// the height checks always run.

private let notificationWidth: CGFloat = 358

private func english() throws -> AskBlock {
  let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
  let body = try Data(contentsOf: root.appendingPathComponent("Tests/Fixtures/content/ask-word-and-preposition.json"))
  return try #require(try NotificationContentWire.decode(body).get().ask)
}

/// What an Italian hub would send: three words, the last step a preposition with its sentence.
private func italian() -> AskBlock {
  func word(_ id: String, _ subject: String, _ progress: String, _ choices: [String], correct: String) -> AskStep {
    AskStep(
      id: id, prompt: "Cosa significa?", subject: subject, progress: progress,
      choices: zip(["a", "b", "c"], choices).map { AskChoice(id: $0, text: $1) }, correct: correct, reveal: nil)
  }
  return AskBlock(
    steps: [
      word("w:1", "der Schlüssel", "1 di 3", ["il conto", "la chiave", "la stazione"], correct: "b"),
      word("w:2", "pünktlich", "2 di 3", ["puntuale", "stanco", "vicino"], correct: "a"),
      AskStep(
        id: "p:3", prompt: "Quale preposizione?", subject: "warten ___ (+ Akk.)", progress: "3 di 3",
        choices: [AskChoice(id: "a", text: "auf"), AskChoice(id: "b", text: "für"), AskChoice(id: "c", text: "an")],
        correct: "a", reveal: "Ich warte auf den Bus."),
    ],
    nextLabel: "Avanti", finishLabel: "Vedi il risultato",
    endTitles: ["0 giuste su 3", "1 giusta su 3", "2 giuste su 3", "3 giuste su 3"], openLabel: "Continua il ripasso")
}

/// The block as the extension shows it: at the notification's width, over the notification's surface.
private struct Notification: View {
  let state: AskState
  let scheme: ColorScheme
  var language = "en"
  var type: DynamicTypeSize = .large

  var body: some View {
    AskBlockView(state: state, words: .native(preferredLanguages: [language]))
      .frame(width: notificationWidth)
      .padding(14)
      .background((scheme == .light ? PaletteScheme.light : PaletteScheme.dark).palette.surface.swiftUI)
      .environment(\.colorScheme, scheme)
      .environment(\.dynamicTypeSize, type)
  }
}

@MainActor
private func height(_ view: some View) -> CGFloat {
  let renderer = ImageRenderer(content: view)
  renderer.scale = 1
  return CGFloat(renderer.cgImage?.height ?? 0)
}

/// The states a person meets, in order: the answers are `choices` and every step but the last one shown is advanced.
private func played(_ block: AskBlock, _ choices: [String], advanceLast: Bool = false) -> AskState {
  var state = AskState(block: block)
  for (index, choice) in choices.enumerated() {
    state = state.choosing(choice).state
    if index < choices.count - 1 || advanceLast { state = state.advancing() }
  }
  return state
}

@Suite("the answer block of a notification")
struct WidgetRenderAskTests {
  @Test("marking an answer does not move the layout", arguments: [DynamicTypeSize.large, .accessibility2])
  @MainActor
  func markingKeepsTheHeight(type: DynamicTypeSize) throws {
    for block in [try english(), italian()] {
      for answered in 0..<block.steps.count {
        let before = played(block, Array(repeating: "a", count: answered), advanceLast: true)
        let asked = height(Notification(state: before, scheme: .dark, type: type))
        #expect(asked > 100)
        for choice in ["a", "b"] {
          #expect(height(Notification(state: before.choosing(choice).state, scheme: .dark, type: type)) == asked)
        }
      }
    }
  }

  @Test("the end draws one row per step and the way to the app")
  @MainActor
  func endGrowsWithItsRows() throws {
    let whole = italian()
    let short = AskBlock(
      steps: Array(whole.steps.prefix(1)), nextLabel: whole.nextLabel, finishLabel: whole.finishLabel,
      endTitles: Array(whole.endTitles.prefix(2)), openLabel: nil)
    let three = height(Notification(state: played(whole, ["b", "b", "a"], advanceLast: true), scheme: .dark))
    let one = height(Notification(state: played(short, ["b"], advanceLast: true), scheme: .dark))
    #expect(three > one + 100, "two more rows and the open button")
  }

  @Test("VoiceOver's words for a mark exist in both languages")
  func words() {
    let english = AskWords.native(preferredLanguages: ["en"])
    let italian = AskWords.native(preferredLanguages: ["it"])
    for words in [english, italian] {
      for mark in [AskState.Mark.right, .wrong, .answer, .plain] {
        #expect(!words.word(for: mark).isEmpty && !words.word(for: mark).hasPrefix("ask."))
      }
      #expect(words.word(for: .idle).isEmpty && words.word(for: .dimmed).isEmpty)
    }
    #expect(english != italian)
  }

  @Test("the states render to PNGs, light and dark, English and Italian", .enabled(if: ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] != nil))
  @MainActor
  func renderStates() throws {
    guard let path = ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] else { return }
    let directory = URL(fileURLWithPath: path, isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let en = try english()
    let it = italian()
    let states: [(String, String, AskState)] = [
      ("en", "question", played(en, [])), ("en", "right", played(en, ["b"])), ("en", "wrong", played(en, ["a"])),
      ("en", "preposition-reveal", played(en, ["b", "a"])), ("en", "end", played(en, ["b", "c"], advanceLast: true)),
      ("it", "question", played(it, [])), ("it", "right", played(it, ["b"])), ("it", "wrong", played(it, ["c"])),
      ("it", "preposition-reveal", played(it, ["b", "b", "a"])), ("it", "end", played(it, ["b", "b", "a"], advanceLast: true)),
    ]
    for (language, name, state) in states {
      for (word, scheme) in [("dark", ColorScheme.dark), ("light", .light)] {
        try writePNG(
          Notification(state: state, scheme: scheme, language: language), to: directory.appendingPathComponent("\(language)-\(name)-\(word).png"))
      }
    }
    try writePNG(
      Notification(state: played(it, ["b"]), scheme: .dark, language: "it", type: .accessibility2),
      to: directory.appendingPathComponent("it-right-dark-accessibility2.png"))
  }
}
