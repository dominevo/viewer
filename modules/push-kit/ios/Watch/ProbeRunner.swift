import Foundation
import SwiftUI

/// Runs the probes one at a time, keeps their results for the screen and forwards each to the phone.
@MainActor
final class ProbeRunner: ObservableObject {
  @Published private(set) var results: [ProbeResult] = []
  @Published private(set) var busy = false
  private var current: Task<Void, Never>?

  private func publish(_ result: ProbeResult) {
    if let index = results.firstIndex(where: { $0.id == result.id }) {
      results[index] = result
    } else {
      results.append(result)
    }
    if result.status != .running && result.status != .idle { ProbeLink.shared.send(result) }
  }

  private func start(_ body: @escaping @MainActor () async -> Void) {
    guard !busy else { return }
    busy = true
    current = Task {
      await body()
      busy = false
    }
  }

  func cancel() {
    current?.cancel()
  }

  /// The quick set: transport and audio (about 3.5 minutes).
  func startAll() {
    start { [self] in
      guard let config = ProbeConfigStore.load() else {
        publish(missingConfig("ws-none", "WebSocket"))
        return
      }
      await runHttp(config)
      await runSocket(.none, config)
      await runSocket(.playAndRecord, config)
      await runLongPoll(config)
      publish(AudioProbes.opusDecode())
      publish(running("audio-ulaw", "Mic to mu-law 8 kHz, 3 s"))
      publish(await AudioProbes.ulawEncode())
      publish(running("audio-vpio", "Voice processing (echo cancel)"))
      publish(await AudioProbes.voiceProcessing())
    }
  }

  func startSocket(_ variant: WebSocketSessionVariant) {
    start { [self] in
      guard let config = ProbeConfigStore.load() else { return publish(missingConfig(variant.id, variant.title)) }
      await runSocket(variant, config)
    }
  }

  func startBattery(_ load: BatteryProbes.Load) {
    start { [self] in
      publish(running(load.id, load.title))
      publish(await BatteryProbes.run(load))
    }
  }

  private func runSocket(_ variant: WebSocketSessionVariant, _ config: ProbeConfig) async {
    publish(running(variant.id, variant.title))
    guard let url = config.webSocketURL else { return publish(missingConfig(variant.id, variant.title)) }
    publish(await WebSocketProbe().run(url: url, variant: variant, holdSeconds: ProbeConstants.holdSeconds))
  }

  /// The control GET (a public host) and the hub's base: one separates an app-policy refusal from an address problem.
  private func runHttp(_ config: ProbeConfig) async {
    publish(running("http-control", "HTTPS GET, public control host"))
    publish(await HttpProbe.run(id: "http-control", title: "HTTPS GET, public control host", url: HttpProbe.controlURL))
    publish(running("http-hub", "HTTPS GET, hub base"))
    let base = await WatchHub.shared.record()?.hubBase ?? config.hub
    publish(await HttpProbe.run(id: "http-hub", title: "HTTPS GET, hub base", url: URL(string: base)))
  }

  private func runLongPoll(_ config: ProbeConfig) async {
    publish(running("long-poll", "Long-poll, live plane"))
    publish(await LongPollProbe().run(config: config, holdSeconds: ProbeConstants.holdSeconds))
  }

  private func running(_ id: String, _ title: String) -> ProbeResult {
    ProbeResult(id: id, title: title, status: .running)
  }

  private func missingConfig(_ id: String, _ title: String) -> ProbeResult {
    ProbeResult(id: id, title: title, status: .fail, error: "no probe config; send it from the phone first")
  }
}
