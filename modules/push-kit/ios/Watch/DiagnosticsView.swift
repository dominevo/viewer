import SwiftUI

/// The watch's only screen: Start, then one row per probe with its verdict, numbers and error text.
struct DiagnosticsView: View {
  @StateObject private var runner = ProbeRunner()
  @ObservedObject private var link = ProbeLink.shared
  @ObservedObject private var pairing = WatchPairingStatus.shared

  var body: some View {
    List {
      Section {
        Text(link.configLoaded ? "Config received" : "No config yet: send it from the phone")
          .font(.footnote)
        Text(pairing.paired ? "Paired with the hub" : "Pair again from the iPhone")
          .font(.footnote)
        Button(runner.busy ? "Stop" : "Start") {
          if runner.busy { runner.cancel() } else { runner.startAll() }
        }
        NavigationLink(WatchAudioDebugText.text(.title)) { AudioDebugView() }
        #if DEBUG
          NavigationLink("Row gallery") { RowGalleryView() }
        #endif
        if !runner.busy {
          Button("WebSocket, long-form audio") { runner.startSocket(.longFormPlayback) }
          Button("Battery: 5 min playback") { runner.startBattery(.playback) }
          Button("Battery: 5 min mic") { runner.startBattery(.microphone) }
        }
      }
      ForEach(runner.results) { result in
        ResultRow(result: result)
      }
    }
    .navigationTitle("Diagnostics")
    .task { await pairing.load() }
  }
}

struct ResultRow: View {
  let result: ProbeResult

  private var verdict: String {
    switch result.status {
    case .idle: return "idle"
    case .running: return "running"
    case .pass: return "PASS"
    case .fail: return "FAIL"
    case .unsupported: return "UNSUPPORTED"
    }
  }

  private var tint: Color {
    switch result.status {
    case .pass: return WatchPalette.success
    case .fail: return WatchPalette.danger
    case .unsupported: return WatchPalette.warning
    default: return WatchPalette.muted
    }
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 2) {
      Text(result.title).font(.footnote).bold()
      Text(verdict).font(.caption2).foregroundColor(tint)
      ForEach(result.metrics, id: \.name) { metric in
        Text("\(metric.name): \(metric.value)").font(.caption2)
      }
      if let error = result.error {
        Text(ProbeText.scrub(error)).font(.caption2).foregroundColor(WatchPalette.danger)
      }
    }
  }
}
