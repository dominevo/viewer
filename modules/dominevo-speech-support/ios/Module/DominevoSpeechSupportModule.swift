import ExpoModulesCore

/// Read-only speech capability probes (planning#1466). No permission, no audio session, no state.
public final class DominevoSpeechSupportModule: Module {
  public func definition() -> ModuleDefinition {
    Name("DominevoSpeechSupport")

    AsyncFunction("onDeviceRecognitionSupported") { (languageTag: String) -> Bool in
      OnDeviceRecognitionSupport.isSupported(languageTag: languageTag)
    }
  }
}
