import AVFoundation
import CoreMedia
import Foundation

#if canImport(LiveCallCore)
  import LiveCallCore
#elseif canImport(DominevoLiveCall)
  import DominevoLiveCall
#endif
#if canImport(LivePictureCore)
  import LivePictureCore
#endif

/// Where the pictures and the sound of one view go: a display layer and, while there is sound, a sound renderer, on
/// ONE timeline. With sound the timeline runs on the sound hardware's clock, so the sound is the master; muted, it runs
/// on the host clock and the picture is alone. No UIKit: the layer is handed to whoever has a view.
///
/// Everything but `layer` is called on the owner's queue. The layer takes sample buffers from any thread.
public final class PictureSurface {
  public let layer = AVSampleBufferDisplayLayer()
  let synchronizer = AVSampleBufferRenderSynchronizer()
  private(set) var sound: AVSampleBufferAudioRenderer?
  private var format: CMVideoFormatDescription?
  private var soundFormat: CMAudioFormatDescription?
  private var waiting = PictureBacklog<CMSampleBuffer>()
  public private(set) var enqueued = 0
  public private(set) var enqueuedSounds = 0
  /// Why no sound is heard although frames are placed. `nil`: nothing known speaks against it.
  public private(set) var trouble: SoundReport.Word?
  private var stoodSince: DispatchTime?
  private var soundAgainAt: DispatchTime?
  private var soundWaitMs = PictureSurface.soundWaitMinMs
  private var soundMadeAt: DispatchTime?

  /// The system stops the timeline for a moment at each change of speed.
  static let standsMaxMs = 700
  /// A new renderer stops it too, until the sound goes: 600 ms on a simulator, and a headset may take longer. Given up
  /// too early it would never be heard.
  static let startsMaxMs = 2000
  /// A renderer that failed or stopped the timeline is not made again at once: in a phone call each one would.
  static let soundWaitMinMs = 1000
  static let soundWaitMaxMs = 8000
  /// A new renderer that goes on for so long is well.
  static let soundWellMs = 3000

  public init() {
    layer.videoGravity = .resizeAspect
    synchronizer.addRenderer(layer)
    // The timeline is the clock of the whole view from the first moment, with or without a picture to show.
    synchronizer.delaysRateChangeUntilHasSufficientMediaData = false
    synchronizer.setRate(1, time: .zero)
  }

  /// The timeline, in ms since this surface was made.
  public var nowMs: Int { Int((CMTimebaseGetTime(synchronizer.timebase).seconds * 1000).rounded()) }

  /// How fast the timeline runs against its clock, the sound's or the host's. Picture and sound are on it together,
  /// so they stay together at any speed.
  /// What it was told last: the synchronizer's own answer lags behind a change.
  public private(set) var rate = 1.0

  public func setRate(_ next: Double) {
    guard next != rate else { return }
    rate = next
    synchronizer.rate = Float(next)
  }

  /// The layer cannot go on with what it has: flush it and give it a keyframe.
  public var isLost: Bool { layer.status == .failed || layer.requiresFlushToResumeDecoding }

  /// `false`: the system does not take these parameter sets.
  public func configure(_ config: PictureConfig) -> Bool {
    format = PictureBuffers.format(config)
    return format != nil
  }

  /// `false`: nothing of it will be decoded, and the next one it takes must be a keyframe.
  public func picture(_ unit: PictureUnit, showAtMs: Int?) -> Bool {
    guard let format, let sample = PictureBuffers.picture(unit, format: format, atMs: showAtMs ?? nowMs, isShown: showAtMs != nil) else {
      return false
    }
    guard waiting.add(sample, bytes: unit.payload.count) else { return false }
    drain()
    return true
  }

  /// Gives the layer what it had no room for. Called again whenever a picture comes and on every tick.
  public func drain() {
    while layer.isReadyForMoreMediaData, let next = waiting.next() {
      layer.enqueue(next)
      enqueued += 1
    }
  }

  public func flushPictures() {
    waiting.clear()
    layer.flush()
  }

  public func soundConfig(_ config: SoundConfig) { soundFormat = PictureBuffers.soundFormat(config) }

  public func sound(_ frame: Data, atMs: Int) {
    guard let soundFormat, let sample = PictureBuffers.sound(frame, format: soundFormat, atMs: atMs) else { return }
    if sound == nil, let soundAgainAt, .now() < soundAgainAt { return }
    let renderer = sound ?? makeSound()
    guard renderer.isReadyForMoreMediaData else { return }
    renderer.enqueue(sample)
    enqueuedSounds += 1
  }

  /// Also takes the sound off the timeline, which then runs on the host clock.
  public func flushSound() {
    removeSound()
    trouble = nil
    soundAgainAt = nil
    soundWaitMs = Self.soundWaitMinMs
  }

  /// What is placed is no longer true; the next frames are. The renderer stays on the timeline.
  public func replaceSound() { sound?.flush() }

  /// Brings back what the system took: a sound renderer that failed is taken off and made again with a later frame,
  /// and a timeline that the system stopped (a phone call, an app that wants the sound alone) goes on without sound,
  /// because the picture stands with it. Called on every tick and with everything that comes.
  public func mend(now: DispatchTime = .now()) {
    if let sound, sound.status == .failed {
      removeSound()
      later(.rendererFailed((sound.error as NSError?)?.code ?? 0), now)
    }
    guard rate != 0, synchronizer.rate == 0 else {
      stoodSince = nil
      if trouble != nil, sound != nil, let soundMadeAt, now >= soundMadeAt + .milliseconds(Self.soundWellMs) {
        trouble = nil
        soundWaitMs = Self.soundWaitMinMs
      }
      return
    }
    let since = stoodSince ?? now
    stoodSince = since
    let isNew = sound != nil && soundMadeAt.map { now < $0 + .milliseconds(Self.soundWellMs) } ?? false
    guard now >= since + .milliseconds(isNew ? Self.startsMaxMs : Self.standsMaxMs) else { return }
    stoodSince = nil
    removeSound()
    later(.timelineStopped, now)
    synchronizer.rate = Float(rate)
  }

  private func later(_ why: SoundReport.Word, _ now: DispatchTime) {
    trouble = why
    soundAgainAt = now + .milliseconds(soundWaitMs)
    soundWaitMs = min(Self.soundWaitMaxMs, soundWaitMs * 2)
  }

  private func removeSound() {
    guard let sound else { return }
    sound.flush()
    synchronizer.removeRenderer(sound, at: .invalid, completionHandler: nil)
    self.sound = nil
  }

  public func stop() {
    flushSound()
    flushPictures()
    rate = 0
    synchronizer.setRate(0, time: .invalid)
  }

  private func makeSound() -> AVSampleBufferAudioRenderer {
    let renderer = AVSampleBufferAudioRenderer()
    synchronizer.addRenderer(renderer)
    sound = renderer
    soundMadeAt = .now()
    return renderer
  }
}
