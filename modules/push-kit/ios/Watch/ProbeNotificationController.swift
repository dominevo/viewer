import AVFoundation
import AVKit
import Foundation
import ImageIO
import SwiftUI
import UserNotifications
import WatchKit
import os

/// The custom notification scene for the probe category. It logs what a mirrored notification carries, then loads the
/// scene with an animated GIF, a short mp4, a short audio clip and 60 s of long-poll, and reports each.
final class ProbeNotificationController: WKUserNotificationHostingController<ProbeNotificationView> {
  private let model = NotificationSceneModel()

  override var body: ProbeNotificationView { ProbeNotificationView(model: model) }

  override func didReceive(_ notification: UNNotification) {
    model.received(notification)
  }

  override func didDeactivate() {
    super.didDeactivate()
    Task { @MainActor [model] in model.sceneEnded() }
  }
}

@MainActor
final class NotificationSceneModel: ObservableObject {
  private let log = Logger(subsystem: "watchprobe", category: "scene")
  @Published var results: [ProbeResult] = []
  @Published var gifFrames: [CGImage] = []
  @Published var player: AVPlayer?
  private var pollTask: Task<Void, Never>?
  private var audioPlayer: AVAudioPlayer?
  private var audioReleaseTask: Task<Void, Never>?
  private var memorySampler: Task<Void, Never>?
  private var started = false
  private var configFromNotification: ProbeConfig?

  private func publish(_ result: ProbeResult) {
    if let index = results.firstIndex(where: { $0.id == result.id }) {
      results[index] = result
    } else {
      results.append(result)
    }
    if result.status != .running { ProbeLink.shared.send(result) }
  }

  nonisolated func received(_ notification: UNNotification) {
    let content = notification.request.content
    let keys = content.userInfo.keys.compactMap { $0 as? String }.sorted()
    let attachments = content.attachments.count
    let hub = content.userInfo["probeHub"] as? String
    let path = content.userInfo["probePath"] as? String
    let exp = content.userInfo["probeExp"] as? Double
    Task { @MainActor in
      var result = ProbeResult(id: "notif-content", title: "Notification content", status: .pass)
      result.metrics = [
        ProbeMetric(name: "attachments", value: "\(attachments)"),
        ProbeMetric(name: "userInfo keys", value: keys.joined(separator: ",")),
      ]
      self.log.info("notification attachments=\(attachments) keys=\(keys.joined(separator: ","), privacy: .public)")
      self.publish(result)
      if let hub, let path, let exp { self.configFromNotification = ProbeConfig(["hub": hub, "path": path, "exp": exp]) }
      self.runScene()
    }
  }

  private func runScene() {
    guard !started else { return }
    started = true
    let baseline = MemoryFootprint.megabytes()
    var peak = baseline
    memorySampler = Task { [weak self] in
      while !Task.isCancelled {
        peak = max(peak, MemoryFootprint.megabytes())
        try? await Task.sleep(nanoseconds: 250_000_000)
        _ = self
      }
    }
    showGif(baseline: baseline) { peak }
    playVideo()
    playAudio()
    runPoll()
  }

  private func showGif(baseline: Double, peak: @escaping () -> Double) {
    guard let url = Bundle.main.url(forResource: "probe-anim", withExtension: "gif"),
      let source = CGImageSourceCreateWithURL(url as CFURL, nil)
    else {
      return publish(ProbeResult(id: "scene-gif", title: "Animated GIF", status: .fail, error: "bundled gif missing"))
    }
    let count = CGImageSourceGetCount(source)
    gifFrames = (0..<count).compactMap { CGImageSourceCreateImageAtIndex(source, $0, nil) }
    Task {
      try? await Task.sleep(nanoseconds: 3_000_000_000)
      var result = ProbeResult(id: "scene-gif", title: "Animated GIF in the scene", status: gifFrames.count == count && count > 1 ? .pass : .fail)
      result.metrics = [
        ProbeMetric(name: "frames", value: "\(gifFrames.count)"),
        ProbeMetric(name: "memory before MB", value: String(format: "%.1f", baseline)),
        ProbeMetric(name: "memory peak MB", value: String(format: "%.1f", peak())),
      ]
      publish(result)
    }
  }

  private func playVideo() {
    guard let url = Bundle.main.url(forResource: "probe-clip", withExtension: "mp4") else {
      return publish(ProbeResult(id: "scene-video", title: "mp4 in the scene", status: .fail, error: "bundled clip missing"))
    }
    let player = AVPlayer(url: url)
    self.player = player
    player.play()
    Task {
      try? await Task.sleep(nanoseconds: 3_000_000_000)
      let seconds = player.currentTime().seconds
      var result = ProbeResult(id: "scene-video", title: "mp4 in the scene", status: seconds > 0.5 ? .pass : .fail)
      result.metrics = [
        ProbeMetric(name: "position s", value: String(format: "%.1f", seconds)),
        ProbeMetric(name: "rate", value: String(format: "%.1f", player.rate)),
      ]
      if let failure = player.currentItem?.error { result.error = ProbeText.describe(failure) }
      publish(result)
    }
  }

  private func playAudio() {
    var result = ProbeResult(id: "scene-audio", title: "Audio clip in the scene", status: .running)
    guard let url = Bundle.main.url(forResource: "probe-clip", withExtension: "m4a") else {
      result.status = .fail
      result.error = "bundled clip missing"
      return publish(result)
    }
    do {
      let session = AVAudioSession.sharedInstance()
      try session.setCategory(.playback, mode: .default)
      try session.setActive(true)
      let player = try AVAudioPlayer(contentsOf: url)
      player.volume = 0.2
      let playing = player.play()
      audioPlayer = player
      // The clip is short: release the session once it has played out, not only when the scene goes away.
      let clipSeconds = player.duration
      audioReleaseTask = Task { [weak self] in
        try? await Task.sleep(nanoseconds: UInt64((clipSeconds + 0.3) * 1_000_000_000))
        if !Task.isCancelled { self?.releaseAudioSession() }
      }
      Task {
        try? await Task.sleep(nanoseconds: 2_000_000_000)
        result.metrics = [
          ProbeMetric(name: "play() returned", value: "\(playing)"),
          ProbeMetric(name: "position s", value: String(format: "%.1f", player.currentTime)),
        ]
        result.status = playing && player.currentTime > 0.5 ? .pass : .fail
        publish(result)
      }
    } catch {
      result.status = .unsupported
      result.error = ProbeText.describe(error)
      publish(result)
    }
  }

  private func runPoll() {
    guard let config = configFromNotification ?? ProbeConfigStore.load() else {
      return publish(ProbeResult(id: "scene-poll", title: "Long-poll in the scene", status: .fail, error: "no probe config"))
    }
    pollTask = Task {
      publish(ProbeResult(id: "scene-poll", title: "Long-poll in the scene", status: .running))
      publish(await LongPollProbe(id: "scene-poll", title: "Long-poll in the scene").run(config: config, holdSeconds: ProbeConstants.holdSeconds))
    }
  }

  /// The scene going away (wrist down, dismissed) ends the poll, and that outcome is itself a result.
  func sceneEnded() {
    pollTask?.cancel()
    memorySampler?.cancel()
    audioReleaseTask?.cancel()
    audioPlayer?.stop()
    releaseAudioSession()
    player?.pause()
  }

  private func releaseAudioSession() {
    audioPlayer = nil
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }
}

enum MemoryFootprint {
  /// Resident footprint of this process, in MB (the number the system's memory limit is judged on).
  static func megabytes() -> Double {
    var info = task_vm_info_data_t()
    var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<integer_t>.size)
    let status = withUnsafeMutablePointer(to: &info) {
      $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) }
    }
    return status == KERN_SUCCESS ? Double(info.phys_footprint) / 1_048_576 : -1
  }
}

struct ProbeNotificationView: View {
  @ObservedObject var model: NotificationSceneModel
  @State private var frame = 0
  private let ticker = Timer.publish(every: 0.125, on: .main, in: .common).autoconnect()

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      if !model.gifFrames.isEmpty {
        Image(decorative: model.gifFrames[frame % model.gifFrames.count], scale: 1)
          .resizable().scaledToFit().frame(height: 60)
          .onReceive(ticker) { _ in frame += 1 }
      }
      if let player = model.player {
        VideoPlayer(player: player).frame(height: 60)
      }
      ForEach(model.results) { ResultRow(result: $0) }
    }
    .onDisappear { model.sceneEnded() }
  }
}
