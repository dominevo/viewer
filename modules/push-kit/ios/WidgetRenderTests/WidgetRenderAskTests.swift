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
  var joined = false
  var concealed = false

  var body: some View {
    AskBlockView(state: state, words: .native(preferredLanguages: [language]), joined: joined, concealed: concealed)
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
  @Test("an answer grows the card once, by the way on, whichever choice it was", arguments: [DynamicTypeSize.large, .accessibility2])
  @MainActor
  func answeringGrowsTheCardOnce(type: DynamicTypeSize) throws {
    for block in [try english(), italian()] {
      for answered in 0..<block.steps.count {
        let before = played(block, Array(repeating: "a", count: answered), advanceLast: true)
        let asked = height(Notification(state: before, scheme: .dark, type: type))
        #expect(asked > 100)
        let marked = ["a", "b"].map { height(Notification(state: before.choosing($0).state, scheme: .dark, type: type)) }
        #expect(marked[0] == marked[1], "right or wrong, the same card")
        // The way on is at least its 38 pt button and the gaps around it; unanswered, none of that room is held.
        #expect(marked[0] >= asked + 38, "the row of the way on is laid out with the answer")
      }
    }
  }

  @Test("an unanswered question ends under its last choice: no band is held for the way on")
  @MainActor
  func noEmptyBand() throws {
    let block = italian()
    let one = AskBlock(
      steps: [AskStep(id: "w:1", prompt: "Cosa significa?", subject: "der Schlüssel", progress: nil, choices: [AskChoice(id: "a", text: "la chiave")], correct: "a", reveal: nil)],
      nextLabel: block.nextLabel, finishLabel: block.finishLabel, endTitles: ["0", "1"], openLabel: nil)
    let two = AskBlock(
      steps: [
        AskStep(
          id: "w:1", prompt: "Cosa significa?", subject: "der Schlüssel", progress: nil,
          choices: [AskChoice(id: "a", text: "la chiave"), AskChoice(id: "b", text: "il conto")], correct: "a", reveal: nil)
      ], nextLabel: block.nextLabel, finishLabel: block.finishLabel, endTitles: ["0", "1"], openLabel: nil)
    let row = height(Notification(state: AskState(block: two), scheme: .dark)) - height(Notification(state: AskState(block: one), scheme: .dark))
    #expect(abs(row - 52) < 1, "one more choice is one more 44 pt row and its 8 pt gap")
    // Header lines, one choice, the card's and the picture's insets: under that sum plus a footer there is no room for a band.
    #expect(height(Notification(state: AskState(block: one), scheme: .dark)) < 28 + 28 + 60 + 44 + 8 + 38)
  }

  @Test("a block still being read holds the height of the question it will show", arguments: [false, true])
  @MainActor
  func concealedHoldsASaneHeight(joined: Bool) throws {
    let fresh = AskState(block: italian())
    let shown = height(Notification(state: fresh, scheme: .dark, joined: joined))
    #expect(height(Notification(state: fresh, scheme: .dark, joined: joined, concealed: true)) == shown)
    #expect(shown > 200, "the prompt, the subject and three choices")
  }

  @Test("joined to the header the block adds only the line between them", arguments: [DynamicTypeSize.large, .accessibility2])
  @MainActor
  func joinedAddsTheDivider(type: DynamicTypeSize) throws {
    for state in [played(italian(), []), played(italian(), ["b"]), played(italian(), ["b", "b", "a"], advanceLast: true)] {
      let apart = height(Notification(state: state, scheme: .dark, type: type))
      let more = height(Notification(state: state, scheme: .dark, type: type, joined: true)) - apart
      #expect(more > 0 && more <= 1, "one device pixel")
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
    for (word, scheme) in [("dark", ColorScheme.dark), ("light", .light)] {
      try writePNG(Notification(state: played(it, []), scheme: scheme, language: "it", joined: true), to: directory.appendingPathComponent("it-joined-question-\(word).png"))
      try writePNG(Notification(state: played(it, ["b"]), scheme: scheme, language: "it", joined: true), to: directory.appendingPathComponent("it-joined-right-\(word).png"))
    }
    try writePNG(
      Notification(state: played(it, ["b"]), scheme: .dark, language: "it", type: .accessibility2),
      to: directory.appendingPathComponent("it-right-dark-accessibility2.png"))
  }
}
