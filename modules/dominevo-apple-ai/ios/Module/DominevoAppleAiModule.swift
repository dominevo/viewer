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

  public func definition() -> ModuleDefinition {
    Name("DominevoAppleAi")

    // The shape of the answers below. A change that an older JavaScript would misread raises it.
    Constants(["protocolVersion": 1])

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
      AppleAiEngine.shared.unwatch()
      if let foreground = self.foreground { NotificationCenter.default.removeObserver(foreground) }
      self.foreground = nil
    }

    AsyncFunction("modelStatus") { () -> [String: Any] in
      AppleAiEngine.shared.modelStatus()
    }
    AsyncFunction("translatorStatus") { () async -> [String: Any] in
      await AppleAiEngine.shared.translatorStatus()
    }
    AsyncFunction("translatorPairState") { (from: String, to: String) async -> String in
      await AppleAiEngine.shared.translatorPairState(from: from, to: to)
    }
    AsyncFunction("runModel") { (runId: String, request: [String: Any]) async -> [String: Any] in
      await AppleAiEngine.shared.runModel(id: runId, request: request) { [weak self] text in
        self?.sendEvent("onRunText", ["runId": runId, "text": text])
      }
    }
    AsyncFunction("translate") { (runId: String, request: [String: Any]) async -> [String: Any] in
      await AppleAiEngine.shared.translate(id: runId, request: request)
    }
    AsyncFunction("cancelRun") { (runId: String) in
      AppleAiEngine.shared.cancel(id: runId)
    }
  }
}
