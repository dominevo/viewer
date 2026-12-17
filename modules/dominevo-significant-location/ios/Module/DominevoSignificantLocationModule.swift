import ExpoModulesCore

public final class DominevoSignificantLocationModule: Module {
  public func definition() -> ModuleDefinition {
    Name("DominevoSignificantLocation")

    // Marks a binary that has the native significant-change monitor; an older one lacks it and the JS stays on
    // the low-power updates.
    Constants(["significantChangeVersion": 1])

    Events("onFix")

    OnStartObserving {
      SignificantLocationMonitor.shared.onFix = { [weak self] fix in
        self?.sendEvent("onFix", fix.asDictionary)
      }
    }
    OnStopObserving {
      SignificantLocationMonitor.shared.onFix = nil
    }

    AsyncFunction("start") { SignificantLocationMonitor.shared.start() }
    AsyncFunction("stop") { SignificantLocationMonitor.shared.stop() }
    AsyncFunction("isMonitoring") { () -> Bool in SignificantLocationMonitor.shared.isMonitoring }
    AsyncFunction("peekFixes") { () -> [[String: Double]] in SignificantLocationMonitor.shared.peek().map(\.asDictionary) }
    AsyncFunction("discardFixes") { (through: Double) in SignificantLocationMonitor.shared.discard(through: through) }
    AsyncFunction("drainFixes") { () -> [[String: Double]] in SignificantLocationMonitor.shared.drain().map(\.asDictionary) }
  }
}
