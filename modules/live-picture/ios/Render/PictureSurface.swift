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
  private let synchronizer = AVSampleBufferRenderSynchronizer()
  private var sound: AVSampleBufferAudioRenderer?
  private var format: CMVideoFormatDescription?
  private var soundFormat: CMAudioFormatDescription?
  private var waiting = PictureBacklog<CMSampleBuffer>()
  public private(set) var enqueued = 0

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
    let renderer = sound ?? makeSound()
    guard renderer.isReadyForMoreMediaData else { return }
    renderer.enqueue(sample)
  }

  /// Also takes the sound off the timeline, which then runs on the host clock.
  public func flushSound() {
    guard let sound else { return }
    sound.flush()
    synchronizer.removeRenderer(sound, at: .invalid, completionHandler: nil)
    self.sound = nil
  }

  public func stop() {
    flushSound()
    flushPictures()
    synchronizer.setRate(0, time: .invalid)
  }

  private func makeSound() -> AVSampleBufferAudioRenderer {
    let renderer = AVSampleBufferAudioRenderer()
    synchronizer.addRenderer(renderer)
    sound = renderer
    return renderer
  }
}
