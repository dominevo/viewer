import ExpoModulesCore
import UIKit

/// The system language model and the system translation engine (planning#1520). Glue only: every rule lives in
/// `Core/`, the two frameworks in `System/`.
///
/// No function here rejects with a message. A run that fails resolves `{ status: "failed", code }`, and the code
/// is one word of a closed list: a prompt, an answer and a framework's error text never cross the bridge as a
/// failure and are never logged.
public final class DominevoAppleAiModule: Module {
  private var foreground: NSObjectProtocol?
  /// This JavaScript side, for the engine that outlives it: closed in `OnDestroy`.
  private let owner = AppleAiRunOwner()

  public func definition() -> ModuleDefinition {
    Name("DominevoAppleAi")

    // The shape of the answers below. Any change of it raises this number, also a field that is only added: the
    // JavaScript side takes exactly the number it was written for and leaves any other binary alone. So the
    // Assistant page goes on only in a native release that moves `runtimeVersion`: an update over the air would
    // otherwise reach a binary with the old number, where this engine is not there.
    Constants(["protocolVersion": 2])

    Events("onRunText", "onStatusMayHaveChanged")

    OnStartObserving {
      let changed: @Sendable () -> Void = { [weak self] in self?.sendEvent("onStatusMayHaveChanged", [:]) }
      AppleAiEngine.shared.watch(changed)
      // The person may have switched the model on, or downloaded a language, in the system settings.
      self.foreground = NotificationCenter.default.addObserver(
        forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main
      ) { _ in changed() }
    }
    OnStopObserving {
      self.stopWatching()
    }
    // A reload of the JavaScript destroys this module and not the engine, which is the process's. Without this a
    // run started before the reload keeps the model taken (every new run answers `busy`) until it ends by itself,
    // and the watcher and the observer keep a dead module's closure. Closing the owner also covers the run that
    // was dispatched just before this and reaches the engine only afterwards: it is cancelled without starting.
    OnDestroy {
      AppleAiEngine.shared.close(self.owner)
      self.stopWatching()
    }

    AsyncFunction("modelStatus") { () -> [String: Any] in
      AppleAiEngine.shared.modelStatus()
    }
    AsyncFunction("translatorStatus") { () async -> [String: Any] in
      await AppleAiEngine.shared.translatorStatus()
    }
    AsyncFunction("runModel") { (runId: String, request: [String: Any]) async -> [String: Any] in
      await AppleAiEngine.shared.runModel(id: runId, owner: self.owner, request: request) { [weak self] text in
        self?.sendEvent("onRunText", ["runId": runId, "text": text])
      }
    }
    AsyncFunction("translate") { (runId: String, request: [String: Any]) async -> [String: Any] in
      await AppleAiEngine.shared.translate(id: runId, owner: self.owner, request: request)
    }
    AsyncFunction("cancelRun") { (runId: String) in
      AppleAiEngine.shared.cancel(id: runId)
    }
  }

  private func stopWatching() {
    AppleAiEngine.shared.unwatch()
    if let foreground { NotificationCenter.default.removeObserver(foreground) }
    foreground = nil
  }
}
