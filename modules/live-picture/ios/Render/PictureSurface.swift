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
  /// A timeline nothing waits for, on which a renderer is tried after trouble (`SoundCare`). Made with the first such try.
  private(set) var aside: AVSampleBufferRenderSynchronizer?
  private(set) var sound: AVSampleBufferAudioRenderer?
  private var format: CMVideoFormatDescription?
  private var soundFormat: CMAudioFormatDescription?
  private var waiting = PictureBacklog<CMSampleBuffer>()
  private var care = SoundCare()
  public private(set) var enqueued = 0
  public private(set) var enqueuedSounds = 0
  /// Frames the renderer did not take because it was not ready for more.
  public private(set) var refusedSounds = 0

  /// Why no sound is heard although frames are placed. `nil`: nothing known speaks against it.
  public var trouble: SoundReport.Word? { care.trouble }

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

  public func sound(_ frame: Data, atMs: Int, now: Int = PictureSurface.deviceMs) {
    guard let soundFormat, let sample = PictureBuffers.sound(frame, format: soundFormat, atMs: atMs) else { return }
    if let place = care.makes(now: now) {
      makeSound(place)
      care.made(place, now: now)
    }
    guard let sound else { return }
    guard sound.isReadyForMoreMediaData else { return refusedSounds += 1 }
    sound.enqueue(sample)
    enqueuedSounds += 1
  }

  /// Also takes the sound off the timeline, which then runs on the host clock.
  public func flushSound() {
    removeSound()
    care.clear()
  }

  /// The timeline goes forward at once, with all that is on it. The layer shows the newest of what is over then, and
  /// the sound goes on from there: nothing is given to either again.
  public func skip(ms: Int) {
    synchronizer.setRate(Float(rate), time: CMTimeAdd(CMTimebaseGetTime(synchronizer.timebase), CMTime(value: CMTimeValue(ms), timescale: 1000)))
  }

  /// The system's word that something else has the phone's sound, or that it is over.
  public func held(_ isOn: Bool, now: Int = PictureSurface.deviceMs) { take(care.held(isOn, now: now)) }

  /// Brings back what the system took: a sound renderer that failed is taken off, and a timeline that the system
  /// stopped (a phone call, an app that wants the sound alone) goes on without sound, because the picture stands with
  /// it. The sound is then tried aside, where it stops nothing, and comes back to the timeline once it runs there.
  /// Called on every tick and with everything that comes.
  public func mend(now: Int = PictureSurface.deviceMs) {
    let failed = sound.flatMap { $0.status == .failed ? ($0.error as NSError?)?.code ?? 0 : nil }
    let stands = care.place == .aside ? aside?.rate == 0 : rate != 0 && synchronizer.rate == 0
    take(care.look(failed: failed, stands: stands, now: now))
    // With no sound on it nothing holds the timeline.
    if care.place != .timeline, rate != 0, synchronizer.rate == 0 { synchronizer.rate = Float(rate) }
  }

  /// This device's own time in ms: the timeline may stand.
  public static var deviceMs: Int { Int(DispatchTime.now().uptimeNanoseconds / 1_000_000) }

  private func take(_ step: SoundCare.Step) {
    guard step != .none else { return }
    removeSound()
    if rate != 0, synchronizer.rate == 0 { synchronizer.rate = Float(rate) }
  }

  private func removeSound() {
    guard let sound else { return }
    sound.flush()
    for timeline in [synchronizer, aside].compactMap({ $0 }) where timeline.renderers.contains(where: { $0 === sound }) {
      timeline.removeRenderer(sound, at: .invalid, completionHandler: nil)
    }
    self.sound = nil
  }

  public func stop() {
    flushSound()
    flushPictures()
    rate = 0
    synchronizer.setRate(0, time: .invalid)
  }

  private func makeSound(_ place: SoundCare.Place) {
    let renderer = AVSampleBufferAudioRenderer()
    // The pitch stays what it is at any speed of the timeline: a wait that is worn off is heard as speech a little faster.
    renderer.audioTimePitchAlgorithm = .timeDomain
    switch place {
    case .timeline: synchronizer.addRenderer(renderer)
    case .aside:
      let timeline = aside ?? AVSampleBufferRenderSynchronizer()
      aside = timeline
      timeline.delaysRateChangeUntilHasSufficientMediaData = false
      timeline.addRenderer(renderer)
      // At the moment of the pictures' timeline, so that the frames of the view are in time on it as well.
      timeline.setRate(1, time: CMTimebaseGetTime(synchronizer.timebase))
    }
    sound = renderer
  }
}
