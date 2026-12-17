import AVFoundation
import Foundation
import WatchKit

/// Battery before and after a 5 minute load. The level moves in 1% steps, so the delta is a coarse number.
enum BatteryProbes {
  static let loadSeconds = 300

  enum Load {
    case playback
    case microphone

    var id: String { self == .playback ? "battery-playback" : "battery-mic" }
    var title: String { self == .playback ? "Battery, 5 min looped playback" : "Battery, 5 min mic capture" }
  }

  static func run(_ load: Load, seconds: Int = loadSeconds) async -> ProbeResult {
    var result = ProbeResult(id: load.id, title: load.title, status: .running)
    let device = WKInterfaceDevice.current()
    device.isBatteryMonitoringEnabled = true
    let before = device.batteryLevel
    let stateBefore = device.batteryState
    guard before >= 0 else {
      result.status = .unsupported
      result.error = "battery level unknown (simulator or monitoring refused)"
      return result
    }
    let started = Date()
    do {
      switch load {
      case .playback: try await loopPlayback(seconds: seconds)
      case .microphone: try await captureMicrophone(seconds: seconds)
      }
    } catch is CancellationError {
      result.status = .fail
      result.error = "cancelled"
      return result
    } catch {
      result.status = .unsupported
      result.error = ProbeText.describe(error)
      return result
    }
    let after = device.batteryLevel
    result.metrics = [
      ProbeMetric(name: "before %", value: String(format: "%.0f", before * 100)),
      ProbeMetric(name: "after %", value: String(format: "%.0f", after * 100)),
      ProbeMetric(name: "elapsed s", value: String(format: "%.0f", Date().timeIntervalSince(started))),
      ProbeMetric(name: "state", value: "\(describe(stateBefore)) -> \(describe(device.batteryState))"),
    ]
    // A charging watch says nothing about the load.
    result.status = stateBefore == .charging || device.batteryState == .charging ? .fail : .pass
    if result.status == .fail { result.error = "the watch was charging; the delta is meaningless" }
    return result
  }

  private static func describe(_ state: WKInterfaceDeviceBatteryState) -> String {
    switch state {
    case .charging: return "charging"
    case .full: return "full"
    case .unplugged: return "unplugged"
    default: return "unknown"
    }
  }

  private static func loopPlayback(seconds: Int) async throws {
    guard let url = Bundle.main.url(forResource: "probe-clip", withExtension: "m4a") else {
      throw NSError(domain: "watchprobe", code: 1, userInfo: [NSLocalizedDescriptionKey: "bundled clip missing"])
    }
    let session = AVAudioSession.sharedInstance()
    try session.setCategory(.playback, mode: .default)
    try session.setActive(true)
    defer { try? session.setActive(false) }
    let player = try AVAudioPlayer(contentsOf: url)
    player.numberOfLoops = -1
    player.volume = 0.05
    guard player.play() else {
      throw NSError(domain: "watchprobe", code: 2, userInfo: [NSLocalizedDescriptionKey: "play() returned false"])
    }
    defer { player.stop() }
    try await Task.sleep(nanoseconds: UInt64(seconds) * 1_000_000_000)
  }

  private static func captureMicrophone(seconds: Int) async throws {
    guard await MicrophoneAccess.request() else {
      throw NSError(domain: "watchprobe", code: 3, userInfo: [NSLocalizedDescriptionKey: "microphone permission denied"])
    }
    try MicrophoneAccess.activateRecordingSession()
    defer { try? AVAudioSession.sharedInstance().setActive(false) }
    let engine = AVAudioEngine()
    let input = engine.inputNode
    input.installTap(onBus: 0, bufferSize: 4096, format: input.outputFormat(forBus: 0)) { _, _ in }
    try engine.start()
    defer {
      engine.stop()
      input.removeTap(onBus: 0)
    }
    try await Task.sleep(nanoseconds: UInt64(seconds) * 1_000_000_000)
  }
}
