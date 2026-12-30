import AVFAudio
import AVFoundation
import Foundation

#if canImport(LiveCallCore)
  import LiveCallCore
#endif

public enum MicrophoneAccess: Equatable, Sendable {
  case granted, denied, undetermined
}

/// May the microphone be heard? Never assumed: without it the system gives silence and no error.
struct MicrophoneLaw {
  let status: () -> MicrophoneAccess
  /// May answer on any thread.
  let ask: (_ answered: @escaping (Bool) -> Void) -> Void

  static let system = MicrophoneLaw(
    status: {
      switch AVCaptureDevice.authorizationStatus(for: .audio) {
      case .authorized: return .granted
      case .notDetermined: return .undetermined
      default: return .denied
      }
    },
    ask: { answered in AVCaptureDevice.requestAccess(for: .audio, completionHandler: answered) })
}

/// What is asked of the system's engine and notifications, so that a test can stand in.
struct AudioSystem {
  /// The rate the hardware gives the input node now.
  var inputRate: (AVAudioInputNode) -> Double
  var removeTap: (AVAudioInputNode) -> Void
  /// The media services were reset.
  var resetName: Notification.Name?

  static let real: AudioSystem = {
    var system = AudioSystem(
      inputRate: { $0.inputFormat(forBus: 0).sampleRate }, removeTap: { $0.removeTap(onBus: 0) }, resetName: nil)
    #if os(iOS)
      system.resetName = AVAudioSession.mediaServicesWereResetNotification
    #endif
    return system
  }()
}

/// One `AVAudioEngine` for both directions, with the system's voice processing, which is what cancels the echo of the
/// speaker in the microphone. A new engine at every `start`: that is also how it is rebuilt after a change of route or
/// of hardware. It never activates the audio session, and configures it only after a reset of the media services, with
/// what `CallAudioSession` set before.
public final class EngineCallAudio: CallAudio {
  enum Mode {
    case device
    /// For a test: nothing of the hardware is opened, and there is no voice processing. `input` stands in for the
    /// microphone.
    case manual(output: AVAudioFormat, input: AVAudioIONodeInputBlock?)
  }

  private let queue: DispatchQueue
  private let mode: Mode
  private let access: MicrophoneLaw
  private let system: AudioSystem
  private(set) var engine: AVAudioEngine?
  private var player = AVAudioPlayerNode()
  private var playerFormat: AVAudioFormat?
  private var config: SoundConfig?
  private var decoder: AacDecoder?
  private var events: ((CallAudioEvent) -> Void)?
  private var observers: [NSObjectProtocol] = []
  private var route = CallRoute.automatic
  private var isVoiceProcessing = false
  private(set) var hasTap = false
  /// Counts every open and close of the microphone: what was asked or heard before the last one is nobody's.
  private var microphone = 0
  private var voice = TapVoice()

  public convenience init(queue: DispatchQueue) {
    self.init(queue: queue, mode: .device, access: .system)
  }

  init(queue: DispatchQueue, mode: Mode, access: MicrophoneLaw, system: AudioSystem = .real) {
    self.system = system
    self.queue = queue
    self.mode = mode
    self.access = access
  }

  public func start(_ events: @escaping (CallAudioEvent) -> Void) -> Bool {
    stop()
    let engine = AVAudioEngine()
    guard prepare(engine) else { return false }
    let rate = engine.outputNode.outputFormat(forBus: 0).sampleRate
    guard rate > 0, let format = AVAudioFormat(standardFormatWithSampleRate: rate, channels: 1) else { return false }
    let player = AVAudioPlayerNode()
    engine.attach(player)
    engine.connect(player, to: engine.mainMixerNode, format: format)
    engine.prepare()
    do { try engine.start() } catch { return false }
    player.play()
    self.engine = engine
    self.player = player
    self.events = events
    playerFormat = format
    decoder = config.flatMap { AacDecoder($0, to: format) }
    observe(engine, rate: rate)
    observeReset(engine)
    applyRoute()
    return true
  }

  /// Dropped without `stop`: the engine, the tap and the observers go all the same. Nothing that could run beside
  /// this holds the object, so it is safe on any thread.
  deinit { stop() }

  public func stop() {
    closeMicrophone()
    observers.forEach(NotificationCenter.default.removeObserver)
    observers = []
    player.stop()
    engine?.stop()
    engine = nil
    decoder = nil
    events = nil
  }

  public func sound(_ config: SoundConfig) {
    self.config = config
    decoder = playerFormat.flatMap { AacDecoder(config, to: $0) }
  }

  @discardableResult
  public func play(_ frame: Data) -> Bool {
    guard let engine, engine.isRunning, let pcm = decoder?.decode(frame) else { return false }
    player.scheduleBuffer(pcm, completionHandler: nil)
    return true
  }

  public func openMicrophone(_ opened: @escaping (MicrophoneStart) -> Void) {
    // A tap that is there stays: a new count would leave it unheard.
    guard !hasTap else { return opened(.open) }
    microphone += 1
    let asked = microphone
    switch access.status() {
    case .denied: opened(.denied)
    case .granted: opened(tap())
    case .undetermined:
      access.ask { [weak self, queue] isGranted in
        queue.async {
          guard let self, self.microphone == asked else { return }
          opened(isGranted ? self.tap() : .denied)
        }
      }
    }
  }

  public func closeMicrophone() {
    microphone += 1
    guard hasTap else { return }
    if let node = engine?.inputNode { system.removeTap(node) }
    hasTap = false
  }

  public func setRoute(_ route: CallRoute) {
    self.route = route
    #if os(iOS)
      guard case .device = mode, engine != nil else { return }
      try? AVAudioSession.sharedInstance().overrideOutputAudioPort(route == .speaker ? .speaker : .none)
    #endif
  }

  // MARK: -

  /// What has to be done while the engine is stopped.
  private func prepare(_ engine: AVAudioEngine) -> Bool {
    isVoiceProcessing = false
    switch mode {
    case .device:
      // A person who said no keeps the input untouched, and hears the visitor all the same.
      if access.status() != .denied {
        isVoiceProcessing = (try? engine.inputNode.setVoiceProcessingEnabled(true)) != nil
      }
    case .manual(let output, let input):
      do {
        try engine.enableManualRenderingMode(.offline, format: output, maximumFrameCount: 4096)
      } catch { return false }
      if let input {
        guard engine.inputNode.setManualRenderingInputPCMFormat(output, inputBlock: input) else { return false }
        // Pulled and not heard, so that the tap of a test has something to see.
        let silent = AVAudioMixerNode()
        engine.attach(silent)
        engine.connect(engine.inputNode, to: silent, format: output)
        engine.connect(silent, to: engine.mainMixerNode, format: output)
        silent.outputVolume = 0
      }
    }
    return true
  }

  private func tap() -> MicrophoneStart {
    guard let engine, engine.isRunning else { return .failed }
    guard !hasTap else { return .open }
    // Without voice processing the visitor would hear themself.
    if case .device = mode, !isVoiceProcessing { return .failed }
    let node = engine.inputNode
    let format = node.outputFormat(forBus: 0)
    // No input gives a format of nothing, and a tap with it ends the app.
    guard format.sampleRate > 0, format.channelCount > 0 else { return .failed }
    // The hardware changed its rate under this engine: a tap now raises an exception that Swift cannot catch.
    guard system.inputRate(node) == format.sampleRate else {
      events?(.changed)
      return .failed
    }
    let asked = microphone
    voice = TapVoice()
    // No format of our own: each piece says its own.
    node.installTap(onBus: 0, bufferSize: Self.tapFrames(rate: format.sampleRate), format: nil) { [weak self, queue] buffer, when in
      // The audio thread copies the processed voice, which is the first channel, and leaves.
      guard let channel = buffer.floatChannelData?[0] else { return }
      let samples = (0..<Int(buffer.frameLength)).map { channel[$0 * buffer.stride] }
      let rate = buffer.format.sampleRate
      let capturedAt = when.isHostTimeValid ? AVAudioTime.seconds(forHostTime: when.hostTime) : nil
      queue.async {
        guard let self, self.microphone == asked else { return }
        let now = AVAudioTime.seconds(forHostTime: mach_absolute_time())
        let ageMs = Self.ageMs(capturedAt: capturedAt, now: now, frames: samples.count, rate: rate)
        self.events?(.microphone(self.voice.convert(samples, rate: rate), ageMs: ageMs))
      }
    }
    hasTap = true
    return .open
  }

  /// 100 ms, the shortest piece `installTap` supports (it takes 100 to 400 ms). So a voice leaves the phone at least
  /// that long after it was spoken, and the system may still hand over longer pieces.
  static func tapFrames(rate: Double) -> AVAudioFrameCount { AVAudioFrameCount(rate / 10) }

  /// How long ago the first sample of a piece was captured. Both times are host time, in seconds. Without a capture
  /// time the piece is taken to be twice its length old.
  static func ageMs(capturedAt: Double?, now: Double, frames: Int, rate: Double) -> Int {
    let age = capturedAt.map { now - $0 } ?? 2 * Double(frames) / rate
    return max(0, Int((age * 1000).rounded()))
  }

  /// The system's notifications come on threads of its own.
  private func observe(_ engine: AVAudioEngine, rate: Double) {
    let center = NotificationCenter.default
    observers = [
      center.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: nil) { [weak self, weak engine, queue] _ in
        queue.async {
          guard let self, let engine, engine === self.engine else { return }
          // Voice processing says this once by itself after a start: an engine that still runs as built stays.
          if !engine.isRunning || engine.outputNode.outputFormat(forBus: 0).sampleRate != rate { self.events?(.changed) }
        }
      }
    ]
    #if os(iOS)
      guard case .device = mode else { return }
      observers.append(
        center.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: nil) { [weak self, weak engine, queue] note in
          let word = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt
          let reason = word.flatMap(AVAudioSession.RouteChangeReason.init(rawValue:))
          guard reason == .newDeviceAvailable || reason == .oldDeviceUnavailable || reason == .override else { return }
          queue.async {
            guard let self, let engine, engine === self.engine else { return }
            self.events?(.changed)
          }
        })
    #endif
  }

  /// After a reset of the media services every audio object is dead, the category of the session too.
  private func observeReset(_ engine: AVAudioEngine) {
    guard let name = system.resetName else { return }
    observers.append(
      NotificationCenter.default.addObserver(forName: name, object: nil, queue: nil) { [weak self, weak engine, queue] _ in
        queue.async {
          guard let self, let engine, engine === self.engine else { return }
          #if os(iOS)
            if case .device = self.mode { try? CallAudioSession.prepare() }
          #endif
          self.events?(.changed)
        }
      })
  }

  /// A new engine finds the route as the system left it: the person's choice is made again, if it is gone.
  private func applyRoute() {
    #if os(iOS)
      guard case .device = mode, route == .speaker else { return }
      let outputs = AVAudioSession.sharedInstance().currentRoute.outputs
      if !outputs.contains(where: { $0.portType == .builtInSpeaker }) { setRoute(.speaker) }
    #endif
  }
}
