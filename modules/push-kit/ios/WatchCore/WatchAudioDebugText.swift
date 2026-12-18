import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The words of the audio debug page (diagnostics only), from the app's locale files through `NativeText`.
public enum WatchAudioDebugText {
  public enum Label: String, CaseIterable, Equatable {
    case title, source, player, session, play, stop
    case sourceTone, sourceCamera
    case playerAVPlayer, playerEngine
    case sessionLongForm, sessionPlayback, sessionPlayAndRecord, sessionAmbient
    case route, category, policy, state, received, lastError, camera, none, noCamera, liveViewOpen
    case stateIdle, statePreparing, statePlaying, stateWaiting, statePaused, stateFailed
  }

  public static func text(_ label: Label, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("watch.audioDebug.\(label.rawValue)", [:], preferredLanguages: preferredLanguages)
  }
}
