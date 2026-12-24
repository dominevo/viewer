import Foundation
import XCTest

@testable import DominevoAppleAiCore

/// A flag several tasks read and write.
final class Flag: @unchecked Sendable {
  private let lock = NSLock()
  private var value = false
  var isSet: Bool {
    lock.lock()
    defer { lock.unlock() }
    return value
  }
  func set() {
    lock.lock()
    value = true
    lock.unlock()
  }
}

final class Counter: @unchecked Sendable {
  private let lock = NSLock()
  private var value = 0
  var count: Int {
    lock.lock()
    defer { lock.unlock() }
    return value
  }
  func add() {
    lock.lock()
    value += 1
    lock.unlock()
  }
}

final class Texts: @unchecked Sendable {
  private let lock = NSLock()
  private var items: [String] = []
  var all: [String] {
    lock.lock()
    defer { lock.unlock() }
    return items
  }
  func add(_ text: String) {
    lock.lock()
    items.append(text)
    lock.unlock()
  }
}

/// Waits, a few milliseconds at a time, until `condition` holds. Fails the wait after two seconds.
func until(_ condition: @escaping () -> Bool) async -> Bool {
  for _ in 0..<400 {
    if condition() { return true }
    try? await Task.sleep(nanoseconds: 5_000_000)
  }
  return condition()
}

struct FakeFailure: Error {
  let code: AppleAiFailureCode
}

/// What one fake session does when asked.
enum Script {
  /// Delivers these snapshots, then ends.
  case snapshots([String])
  /// Delivers these, then throws.
  case snapshotsThenThrow([String], Error)
  /// Delivers the first, then waits until its task is cancelled, as a model that is still writing.
  case hangAfter(String)
  /// Delivers the first, waits for the cancel and then ENDS as if the answer were complete: a session that
  /// swallowed the cancellation.
  case endsQuietlyOnCancel(String)
  /// Delivers structured snapshots.
  case structured([AppleAiStructuredSnapshot])
}

final class FakeSession: AppleAiModelSession, @unchecked Sendable {
  let script: Script
  let instructions: String?
  let history: [AppleAiChatTurn]
  private(set) var prompt: String?
  let started = Flag()
  /// The listener asked to stop, or the task was cancelled.
  let stopped = Flag()
  let asked = Counter()
  private(set) var schema: AppleAiSchema?

  init(script: Script, instructions: String?, history: [AppleAiChatTurn] = []) {
    self.script = script
    self.instructions = instructions
    self.history = history
  }

  /// Waits for the cancel, as a model that is still writing. A cancel that never comes fails the test after
  /// `hangBound` instead of keeping the whole suite waiting: the run then ends as a plain failure.
  private func hang() async throws {
    let deadline = Date().addingTimeInterval(Self.hangBound)
    while !Task.isCancelled {
      if Date() >= deadline {
        Self.onNeverCancelled()
        throw FakeFailure(code: .error)
      }
      try? await Task.sleep(nanoseconds: 2_000_000)
    }
    stopped.set()
    throw CancellationError()
  }

  /// Seconds a hanging session waits for its cancel. Far above what a cancel takes, far below a stuck suite.
  /// Both are variables only for the test of the bound itself, which replaces them and puts them back.
  static var hangBound: TimeInterval = 5
  static var onNeverCancelled: () -> Void = { XCTFail("a hanging session was never cancelled") }

  func text(prompt: String, onSnapshot: (String) -> AppleAiStreamStep) async throws {
    asked.add()
    self.prompt = prompt
    started.set()
    switch script {
    case .snapshots(let snapshots):
      for snapshot in snapshots where onSnapshot(snapshot) == .stop {
        stopped.set()
        return
      }
    case .snapshotsThenThrow(let snapshots, let error):
      for snapshot in snapshots { _ = onSnapshot(snapshot) }
      throw error
    case .hangAfter(let first):
      _ = onSnapshot(first)
      try await hang()
    case .endsQuietlyOnCancel(let first):
      _ = onSnapshot(first)
      try? await hang()
    case .structured:
      throw FakeFailure(code: .error)
    }
  }

  func structured(
    prompt: String, schema: AppleAiSchema, onSnapshot: (AppleAiStructuredSnapshot) -> AppleAiStreamStep
  ) async throws {
    asked.add()
    self.schema = schema
    started.set()
    switch script {
    case .structured(let snapshots):
      for snapshot in snapshots where onSnapshot(snapshot) == .stop {
        stopped.set()
        return
      }
    case .snapshotsThenThrow(let snapshots, let error):
      for snapshot in snapshots { _ = onSnapshot(AppleAiStructuredSnapshot(json: snapshot, isComplete: false)) }
      throw error
    case .hangAfter:
      try await hang()
    case .endsQuietlyOnCancel(let first):
      _ = onSnapshot(AppleAiStructuredSnapshot(json: first, isComplete: true))
      try? await hang()
    case .snapshots:
      throw FakeFailure(code: .error)
    }
  }
}

final class FakeModelBackend: AppleAiModelBackend, @unchecked Sendable {
  var state: AppleAiModelAvailability = .available(contextTokens: 4096, languages: ["de", "it"])
  var scripts: [Script]
  var tokens: Int?
  /// Tokens of the input as the runner handed it over, when the fake counts for itself.
  var count: ((String?, [AppleAiChatTurn], String) -> Int)?
  private let lock = NSLock()
  private var opened: [FakeSession] = []

  init(_ scripts: Script...) {
    self.scripts = scripts
  }

  var sessions: [FakeSession] {
    lock.lock()
    defer { lock.unlock() }
    return opened
  }

  func availability() -> AppleAiModelAvailability { state }

  func openSession(instructions: String?, history: [AppleAiChatTurn]) -> AppleAiModelSession {
    lock.lock()
    defer { lock.unlock() }
    let session = FakeSession(script: scripts[min(opened.count, scripts.count - 1)], instructions: instructions, history: history)
    opened.append(session)
    return session
  }

  func inputTokens(instructions: String?, history: [AppleAiChatTurn], prompt: String) async -> Int? {
    count?(instructions, history, prompt) ?? tokens
  }

  func classify(_ error: Error) -> AppleAiFailureCode {
    (error as? FakeFailure)?.code ?? .error
  }
}

func textRequest(_ verb: AppleAiModelVerb = .generate, max: Int = 1000, instructions: String? = nil) -> AppleAiModelRequest {
  AppleAiModelRequest(verb: verb, instructions: instructions, prompt: "Describe the Kitchen.", maxOutputChars: max)
}

/// Two turns that were said, and the one to answer.
let kitchenTalk = [
  AppleAiChatTurn(role: .person, text: "Which room is tidy?"),
  AppleAiChatTurn(role: .assistant, text: "The Kitchen."),
]

func chatRequest(max: Int = 1000, instructions: String? = nil, history: [AppleAiChatTurn] = kitchenTalk) -> AppleAiModelRequest {
  AppleAiModelRequest(verb: .chat, instructions: instructions, history: history, prompt: "And the Hall?", maxOutputChars: max)
}

let kitchenSchema = AppleAiSchema.object(
  description: nil, properties: [AppleAiSchemaProperty(name: "room", schema: .string(description: nil, constant: nil, maxLength: nil), isOptional: false)]
)

final class FakeTranslationSession: AppleAiTranslationSession, @unchecked Sendable {
  var canRequestDownloads = false
  var answer: ([AppleAiTranslationItem]) async throws -> [AppleAiTranslationItem]
  let cancels = Counter()
  let translated = Counter()

  init(answer: @escaping ([AppleAiTranslationItem]) async throws -> [AppleAiTranslationItem]) {
    self.answer = answer
  }

  func translate(_ items: [AppleAiTranslationItem]) async throws -> [AppleAiTranslationItem] {
    translated.add()
    return try await answer(items)
  }

  func cancel() { cancels.add() }
}

final class FakeTranslationBackend: AppleAiTranslationBackend, @unchecked Sendable {
  var languages: [String] = ["de", "en", "it", "ja"]
  /// Ordered pairs that are installed, as "de>it".
  var installed: Set<String> = []
  var unsupported: Set<String> = []
  var session = FakeTranslationSession { items in items.map { AppleAiTranslationItem(id: $0.id, text: "[\($0.text)]") } }
  let opened = Counter()
  let asked = Counter()

  func supportedLanguages() async -> [String] { languages }

  func pairState(from: String, to: String) async -> AppleAiPairState {
    asked.add()
    if unsupported.contains("\(from)>\(to)") { return .unsupported }
    return installed.contains("\(from)>\(to)") ? .ready : .missing
  }

  func openSession(from: String, to: String) -> AppleAiTranslationSession {
    opened.add()
    return session
  }

  func classify(_ error: Error) -> AppleAiFailureCode {
    (error as? FakeFailure)?.code ?? .error
  }
}
