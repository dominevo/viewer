import Foundation

#if canImport(DominevoAppleAiCore)
import DominevoAppleAiCore
#endif

/// The module as the bridge sees it: dictionaries in, dictionaries out, no Expo type and no framework type.
///
/// One instance for the process: the model takes one run at a time for every caller, also across a reload of the
/// JavaScript. On a system older than the two frameworks every status says so and every run answers
/// `not-supported`; nothing below an availability check touches either framework.
///
/// Nothing here logs. A prompt, an answer and a framework's error text exist only inside a run and leave it as an
/// outcome: text on success, one code word on failure.
public final class AppleAiEngine: @unchecked Sendable {
  public static let shared = AppleAiEngine()

  private let registry = AppleAiRunRegistry()
  private let model: AppleAiModelRunner?
  private let translator: AppleAiTranslator?
  private var watcher: AnyObject?
  private let lock = NSLock()

  public init() {
    if #available(iOS 26.0, macOS 26.0, *) {
      #if canImport(FoundationModels)
      model = AppleAiModelRunner(backend: AppleFoundationModelsBackend())
      #else
      model = nil
      #endif
      // The same condition as the backend's file: see there.
      #if canImport(Translation) && compiler(>=6.2)
      translator = AppleAiTranslator(backend: AppleTranslationBackend())
      #else
      translator = nil
      #endif
    } else {
      model = nil
      translator = nil
    }
  }

  /// For tests of this facade.
  public init(model: AppleAiModelRunner?, translator: AppleAiTranslator?) {
    self.model = model
    self.translator = translator
  }

  public func modelStatus() -> [String: Any] {
    (model?.status ?? .unsupportedOS).wire
  }

  public func translatorStatus() async -> [String: Any] {
    guard let translator else { return ["state": "unsupported-os"] }
    return ["state": "available", "languages": await translator.languages().map(\.wire)]
  }

  /// `owner`: the JavaScript side that asked. `nil` for a caller that is never torn down (the tests).
  public func runModel(
    id: String, owner: AppleAiRunOwner? = nil, request wire: [String: Any], onText: @escaping @Sendable (String) -> Void
  ) async -> [String: Any] {
    guard let model else { return AppleAiOutcome.failed(.notSupported).wire }
    switch AppleAiModelRequest.parse(wire) {
    case .failure(let refusal):
      return AppleAiOutcome.failed(refusal.code).wire
    case .success(let request):
      return await registry.run(id: id, owner: owner) { await model.run(request, onText: onText) }.wire
    }
  }

  public func translate(id: String, owner: AppleAiRunOwner? = nil, request wire: [String: Any]) async -> [String: Any] {
    guard let translator else { return AppleAiOutcome.failed(.notSupported).wire }
    guard let request = AppleAiTranslateRequest.parse(wire) else { return AppleAiOutcome.failed(.badRequest).wire }
    return await registry.run(id: id, owner: owner) { await translator.translate(request) }.wire
  }

  public func cancel(id: String) {
    registry.cancel(id: id)
  }

  /// The JavaScript side behind `owner` is gone (a reload, a teardown): nobody can hear an answer or cancel a run
  /// by its id, and this instance outlives it. Its live runs end, so the next JavaScript does not find the model
  /// taken, and a run it dispatched just before, which registers only now, is cancelled without starting.
  public func close(_ owner: AppleAiRunOwner) {
    registry.close(owner)
  }

  /// Ends every run that is going, whoever started it.
  public func cancelAll() {
    registry.cancelAll()
  }

  /// Runs that are going. For tests.
  public var liveRuns: Int { registry.count }

  /// Calls `onChange` when the system's answer about the model may have changed. One watcher at a time.
  public func watch(_ onChange: @escaping @Sendable () -> Void) {
    #if canImport(FoundationModels)
    if #available(iOS 26.0, macOS 26.0, *) {
      let next = AppleAiAvailabilityWatcher(onChange: onChange)
      lock.lock()
      watcher = next
      lock.unlock()
      next.start()
    }
    #endif
  }

  public func unwatch() {
    lock.lock()
    watcher = nil
    lock.unlock()
  }
}

#if canImport(FoundationModels)
import FoundationModels
import Observation

/// Tells when the model's availability changes, through the framework's own observation (the model is
/// `Observable`). A watcher that has been released stops re-arming itself.
@available(iOS 26.0, macOS 26.0, *)
final class AppleAiAvailabilityWatcher: @unchecked Sendable {
  private let onChange: @Sendable () -> Void

  init(onChange: @escaping @Sendable () -> Void) {
    self.onChange = onChange
  }

  func start() {
    withObservationTracking {
      _ = SystemLanguageModel.default.availability
    } onChange: { [weak self] in
      // Called before the value changes, once: tell after it has, and watch again.
      DispatchQueue.main.async {
        guard let self else { return }
        self.onChange()
        self.start()
      }
    }
  }
}
#endif
