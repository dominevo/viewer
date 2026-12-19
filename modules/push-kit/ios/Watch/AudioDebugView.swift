import SwiftUI

/// The audio test page, reachable only from Diagnostics: pick a source, a player and a session, play, and read where the
/// audio went. Never part of the normal UI.
struct AudioDebugView: View {
  @StateObject private var model = AudioDebugModel()

  private func text(_ label: WatchAudioDebugText.Label) -> String { WatchAudioDebugText.text(label) }

  var body: some View {
    List {
      Section {
        Picker(text(.source), selection: $model.source) {
          ForEach(AudioDebugSource.allCases, id: \.self) { Text(text($0.label)).tag($0) }
        }
        Picker(text(.player), selection: $model.player) {
          ForEach(AudioDebugPlayer.allCases, id: \.self) { Text(text($0.label)).tag($0) }
        }
        Picker(text(.session), selection: $model.session) {
          ForEach(AudioDebugSession.allCases, id: \.self) { Text(text($0.label)).tag($0) }
        }
        if model.source == .camera {
          Text("\(text(.camera)): \(model.camera.map(String.init) ?? text(.noCamera))").font(.caption2)
        }
        Button(model.playing ? text(.stop) : text(.play)) { model.toggle() }
      }
      Section {
        line(.route, model.route.isEmpty ? text(.none) : model.route)
        line(.category, model.category)
        line(.policy, model.policy)
        line(.state, text(model.state))
        if !model.received.isEmpty { line(.received, model.received) }
        if let error = model.lastError {
          Text("\(text(.lastError)): \(error)").font(.caption2).foregroundColor(WatchPalette.danger)
        }
      }
    }
    .navigationTitle(text(.title))
    .onDisappear { model.stop(reason: "page closed") }
  }

  private func line(_ label: WatchAudioDebugText.Label, _ value: String) -> some View {
    Text("\(text(label)): \(value)").font(.caption2)
  }
}
