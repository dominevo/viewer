import AVFoundation
import Foundation
import os

/// Plays the listen stream: `WalkiePlayoutQueue` decides what is ready (prebuffer, replay burst, overflow), this class
/// turns µ-law frames into PCM buffers on an `AVAudioPlayerNode`. The audio session is the host's (the system's Push to
/// Talk session on the phone, `LiveAudioSession` on the watch): never touched here.
final class WalkiePlayer: @unchecked Sendable {
  private let log = Logger(subsystem: "walkie", category: "player")
  private let engine = AVAudioEngine()
  private let node = AVAudioPlayerNode()
  private let format: AVAudioFormat
  private let lock = NSLock()
  private var queue = WalkiePlayoutQueue()
  private var scheduled = 0
  private var stopped = false
  private var drainReported = false
  private let onDrained: @Sendable () -> Void

  private static let maxScheduled = 6
  private static let chunkFrames = 2

  /// `onDrained` fires once, after `finish()`, when everything queued has been played.
  init?(onDrained: @escaping @Sendable () -> Void) {
    guard let format = AVAudioFormat(
      commonFormat: .pcmFormatFloat32, sampleRate: Double(WalkieAudio.sampleRate), channels: 1, interleaved: false)
    else { return nil }
    self.format = format
    self.onDrained = onDrained
    engine.attach(node)
    engine.connect(node, to: engine.mainMixerNode, format: format)
  }

  func start() throws {
    try engine.start()
    node.play()
  }

  func push(_ data: Data) {
    let dropped = lock.withLock { queue.push(data) }
    if dropped > 0 { log.warning("playout overflow: dropped \(dropped, privacy: .public) frames") }
    pump()
  }

  func finish() {
    lock.withLock { queue.finish() }
    pump()
  }

  func stop() {
    lock.withLock { stopped = true }
    node.stop()
    if engine.isRunning { engine.stop() }
  }

  private func pump() {
    while true {
      let chunk: Data? = lock.withLock {
        guard !stopped, scheduled < WalkiePlayer.maxScheduled else { return nil }
        guard let data = queue.pull(maxFrames: WalkiePlayer.chunkFrames) else { return nil }
        scheduled += 1
        return data
      }
      guard let chunk = chunk else { break }
      schedule(chunk)
    }
    let drained: Bool = lock.withLock {
      guard !stopped, !drainReported, scheduled == 0, queue.isDrained else { return false }
      drainReported = true
      return true
    }
    if drained { onDrained() }
  }

  private func schedule(_ chunk: Data) {
    let count = chunk.count
    guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(count)),
      let samples = buffer.floatChannelData?[0]
    else {
      lock.withLock { scheduled -= 1 }
      return
    }
    buffer.frameLength = AVAudioFrameCount(count)
    var index = 0
    for byte in chunk {
      samples[index] = Float(MuLaw.decode(byte)) / 32768
      index += 1
    }
    node.scheduleBuffer(buffer) { [weak self] in
      guard let self = self else { return }
      self.lock.withLock { self.scheduled -= 1 }
      self.pump()
    }
  }
}
