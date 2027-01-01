import Foundation

#if canImport(LiveCallCore)
  import LiveCallCore
#elseif canImport(DominevoLiveCall)
  import DominevoLiveCall
#endif

public struct PictureAsk: Equatable, Sendable {
  public let camera: Int
  public var quality: PictureQuality
  public var wantsSound: Bool
  public let rule: CodecRule
  /// `glance` for a dial that follows a lost one: nobody asked again, so a sleeping camera is not woken.
  public let intent: WatchIntent

  public init(camera: Int, quality: PictureQuality, wantsSound: Bool, rule: CodecRule, intent: WatchIntent) {
    self.camera = camera
    self.quality = quality
    self.wantsSound = wantsSound
    self.rule = rule
    self.intent = intent
  }
}

extension WatchIntent {
  /// What the outside named. Only `play` wakes a sleeping camera, so anything else, and nothing, is a glance.
  public static func named(_ word: String?) -> WatchIntent { word == WatchIntent.play.rawValue ? .play : .glance }
}

public enum PictureEnd: Equatable, Sendable {
  /// `stop` was called.
  case stopped
  /// The carrier ended under the view. Another line on another carrier may follow.
  case connectionLost
  /// No greeting, or no picture, in the time each has.
  case late
  /// The address of the hub is one no carrier leads to from this device.
  case noWay
  /// The hub's own word: of a `bye`, an `ended` or a `refused`.
  case hub(String)
}

public enum PictureState: Equatable, Sendable {
  case connecting
  case waking
  case loading
  case converting
  case playing
  /// It played, and no picture has come for `stallMs`.
  case stalled
  case ended(PictureEnd)
}

public struct PresentedPicture: Equatable, Sendable {
  /// When the camera took the picture that is on the screen, epoch ms. `nil`: the hub has not said.
  public let momentMs: Int?
  /// The same picture on the stream's own timeline.
  public let streamMs: Int

  public init(momentMs: Int?, streamMs: Int) {
    self.momentMs = momentMs
    self.streamMs = streamMs
  }
}

public enum PictureEvent: Equatable, Sendable {
  case state(PictureState)
  /// Of the coded picture, each time a decoder is given another one.
  case aspect(width: Int, height: Int)
  case quality(ServedPicture)
  case sound(isOn: Bool, reason: String?)
  case heard(SoundReport)
  case presented(PresentedPicture)
  /// Pictures the hub left out because this side fell behind.
  case dropped(pictures: Int)
}

public enum PictureEffect: Equatable, Sendable {
  case send(PageMessage)
  case configure(PictureConfig)
  /// `showAtMs` `nil`: decode, do not show.
  case picture(PictureUnit, showAtMs: Int?)
  case soundConfig(SoundConfig)
  case sound(Data, atMs: Int)
  /// Nobody listens any more, or the source starts again: the sound leaves the timeline.
  case flushSound
  /// The timeline goes forward by so much at once, with all that is on it: delay nobody needs any more. What the layer
  /// holds stays in its order, and the newest of what is over is shown.
  case skip(ms: Int)
  /// How fast the timeline runs from now on, 1 being its own clock: a camera whose clock drifts is followed by it.
  case rate(Double)
  case event(PictureEvent)
  case close(code: Int)
}

/// One view of one camera on one carrier, from the greeting to its end. Like `CallLine` it holds no clock and no
/// timer: it is given `now` (of the timeline the layer and the sound share, in ms), answers with effects, and says
/// with `nextMs` when it wants a `tick`. A lost carrier ends it; a new line on a new carrier is the owner's business.
public struct PictureLine: Sendable {
  static let greetingMaxMs = 3000
  static let pictureMaxMs = 20_000
  static let wakingMaxMs = 30_000
  public static let stallMs = 3000
  /// How often the picture on the screen is told to the outside.
  public static let presentedEveryMs = 100
  static let reopenAfterMs = 1000
  static let reopensMax = 5

  public private(set) var ask: PictureAsk
  public private(set) var state: PictureState = .connecting
  private var stream = 0
  private var isOpen = false
  private var answers = CodecAnswers()
  private var assembly = PieceAssembly()
  private var gate = PictureGate()
  private var clock = PictureClock()
  private var track = PresentedTrack()
  private var moments = RunMoments()
  private var ackPace = AckPace()
  private var deadlineMs: Int?
  private var reopenAtMs: Int?
  private var reopens = 0
  private var lastPictureMs: Int?
  private var presentedAtMs: Int?
  private var askedKeyframeAtMs: Int?
  private var hasSoundConfig = false
  /// What the hub was told last of the sound, by the opening or since.
  private var saidSound = false
  private var tally: SoundTally?
  /// The system has the sound, or its renderer failed: the owner's word.
  private var isSoundTaken = false
  /// The speed the timeline was told last.
  private var rate = 1.0

  public init(ask: PictureAsk) { self.ask = ask }

  public var isOver: Bool { if case .ended = state { return true } else { return false } }
  /// How often the timeline had to move: a measure of an uneven way.
  public var clockMoves: Int { clock.moves }
  /// The speed of the timeline this line asked for last.
  public var clockRate: Double { rate }
  /// How long the pictures wait now, evened out: the delay of the view behind what reaches it.
  public var waitedMs: Int { clock.waitedMs }

  public var nextMs: Int? {
    guard !isOver else { return nil }
    let presented = isOpen ? (presentedAtMs.map { $0 + Self.presentedEveryMs } ?? track.nextAtMs) : nil
    return [deadlineMs, reopenAtMs, presented, track.nextAtMs, isOpen ? tally?.nextMs : nil].compactMap { $0 }.min()
  }

  public mutating func carrierOpened(now: Int) -> [PictureEffect] {
    guard !isOver else { return [] }
    deadlineMs = now + Self.greetingMaxMs
    return [.send(.hello)]
  }

  public mutating func carrierEnded(now: Int) -> [PictureEffect] { isOver ? [] : end(.connectionLost, close: nil) }

  public mutating func stop(now: Int) -> [PictureEffect] {
    guard !isOver else { return [] }
    let goodbye: [PictureEffect] = isOpen ? [.send(.close(stream: stream))] : []
    return goodbye + [.send(.bye(reason: "normal"))] + end(.stopped, close: LiveProtocol.CloseCode.normal)
  }

  public mutating func setQuality(_ quality: PictureQuality) -> [PictureEffect] {
    guard quality != ask.quality else { return [] }
    ask.quality = quality
    return isOpen ? [.send(.setProfile(stream: stream, profile: quality))] : []
  }

  public mutating func setSound(_ isOn: Bool, now: Int) -> [PictureEffect] {
    guard isOn != ask.wantsSound else { return [] }
    ask.wantsSound = isOn
    clock.listens(isOn && !isSoundTaken)
    tally = isOn ? SoundTally(askedAtMs: now) : nil
    return tellSound() + (isOn ? [] : [.flushSound])
  }

  /// The sound was taken from the view (a call, a renderer that failed), or is back. Without it the pictures do not
  /// wait for it; back, the first frame that is heard is said as after an unmute.
  public mutating func soundTaken(_ isTaken: Bool, now: Int) {
    guard isTaken != isSoundTaken else { return }
    isSoundTaken = isTaken
    clock.listens(ask.wantsSound && !isTaken)
    if ask.wantsSound, !isTaken, !isOver { tally = SoundTally(askedAtMs: now) }
  }

  /// Between an opening and its answer nothing can be said: then it is said with the answer.
  private mutating func tellSound() -> [PictureEffect] {
    guard isOpen, saidSound != ask.wantsSound else { return [] }
    saidSound = ask.wantsSound
    return [.send(.setAudio(stream: stream, isOn: saidSound))]
  }

  /// The layer says it cannot go on: nothing is given to it before the next keyframe, which is asked for.
  public mutating func decoderLost(now: Int) -> [PictureEffect] {
    guard !isOver else { return [] }
    gate.decoderLost()
    return askKeyframe(now: now)
  }

  public mutating func tick(now: Int) -> [PictureEffect] {
    guard !isOver else { return [] }
    if let deadlineMs, now >= deadlineMs { return end(.late, close: LiveProtocol.CloseCode.normal) }
    var effects: [PictureEffect] = []
    if let reopenAtMs, now >= reopenAtMs {
      self.reopenAtMs = nil
      effects += open(now: now, intent: .glance)
    }
    if isOpen, let report = tally?.tick(now: now) { effects.append(.event(.heard(report))) }
    let changed = track.advance(now: now)
    if changed, state != .playing {
      state = .playing
      deadlineMs = nil
      reopens = 0
      effects.append(.event(.state(.playing)))
    }
    if let shown = track.shown, changed || presentedAtMs.map({ now - $0 >= Self.presentedEveryMs }) ?? true, isOpen {
      presentedAtMs = now
      effects.append(.event(.presented(PresentedPicture(momentMs: moments.moment(timeMs: shown.timeMs, run: shown.run), streamMs: shown.timeMs))))
    }
    if state == .playing, let lastPictureMs, now - lastPictureMs >= Self.stallMs {
      state = .stalled
      effects.append(.event(.state(.stalled)))
      effects += askKeyframe(now: now)
    }
    return effects
  }

  public mutating func text(_ text: String, now: Int) -> [PictureEffect] {
    guard !isOver, let word = PictureWord.read(text) else { return [] }
    switch word {
    case .welcome:
      guard stream == 0 else { return [] }
      return open(now: now, intent: ask.intent)
    case .bye(let reason): return end(.hub(reason), close: LiveProtocol.CloseCode.normal)
    case .opened(let number, let served, let hasSound, let unasked):
      guard number == stream else { return [] }
      isOpen = true
      if ask.wantsSound { tally = SoundTally(askedAtMs: now) }
      let said: [PictureEffect] = [.event(.quality(served))] + (hasSound ? [] : [.event(.sound(isOn: false, reason: "no-track"))])
      return said + move(to: .loading) + answer(unasked) + tellSound()
    case .profile(let number, let served, let unasked):
      guard number == stream else { return [] }
      return [.event(.quality(served))] + answer(unasked)
    case .refused(let number, let command, let reason, let codec):
      guard number == stream else { return [] }
      guard command == "open" else { return [] }
      if reason == "codec-unasked", let codec, reopens < Self.reopensMax, !answers.yes.contains(codec), !answers.no.contains(codec) {
        note(codec)
        reopens += 1
        return open(now: now, intent: ask.intent)
      }
      return end(.hub(reason), close: LiveProtocol.CloseCode.normal)
    case .state(let number, let word):
      guard number == stream, state != .playing else { return [] }
      switch word {
      case "waking":
        deadlineMs = now + Self.wakingMaxMs
        return move(to: .waking)
      case "converting": return move(to: .converting)
      case "loading", "live": return move(to: .loading)
      default: return []
      }
    case .run(let number, let run, let atMs, let rate, let ptsBase):
      guard number == stream else { return [] }
      moments.told(run: run, atMs: atMs, rate: rate, ptsBase: ptsBase)
      return []
    case .drop(let number, let pictures): return number == stream ? [.event(.dropped(pictures: pictures))] : []
    case .audio(let number, let isOn, let reason): return number == stream ? [.event(.sound(isOn: isOn, reason: reason))] : []
    case .ended(let number, let reason, let fallback):
      guard number == stream else { return [] }
      isOpen = false
      // The camera went away under the view and the same way may work again: asked anew, under another number.
      guard reason == "source-lost", !fallback, reopens < Self.reopensMax else {
        return end(.hub(reason), close: LiveProtocol.CloseCode.normal)
      }
      reopens += 1
      reopenAtMs = now + Self.reopenAfterMs
      deadlineMs = nil
      assembly.clear()
      return move(to: .loading) + [.flushSound]
    }
  }

  public mutating func bytes(_ message: Data, now: Int) -> [PictureEffect] {
    guard !isOver, isOpen, case .success(let read) = MediaWire.read(message), Int(read.header.stream) == stream else { return [] }
    let header = read.header
    switch header.kind {
    case .videoConfig:
      if case .success(let config) = PictureConfig.read(read.payload) { gate.config(config, epoch: Int(header.epoch)) }
      return []
    case .videoUnit: return picture(header, read.payload, now: now)
    case .audioConfig:
      guard case .success(let config) = SoundConfig.read(read.payload) else { return [] }
      hasSoundConfig = true
      return [.soundConfig(config)]
    case .audioFrame:
      guard ask.wantsSound, hasSoundConfig, let atMs = clock.soundAt(timeMs: Int(header.timeMs), now: now) else { return [] }
      tally?.came(leadMs: atMs - now, now: now)
      // Taken, every frame is given: the owner tries with them whether the sound is back.
      return atMs >= now || isSoundTaken ? [.sound(read.payload, atMs: atMs)] : []
    case .still, .voice: return []
    }
  }

  private mutating func picture(_ header: MediaHeader, _ payload: Data, now: Int) -> [PictureEffect] {
    guard case .whole(let unit) = assembly.take(header, payload) else { return [] }
    lastPictureMs = now
    let isDue = ackPace.isDue(now: now, size: unit.payload.count)
    var now = now
    let effects = decode(unit, now: &now)
    // After the picture is placed: what waits here includes it.
    let waitingMs = max(0, (track.newestAtMs ?? now) - now)
    return effects + (isDue ? [.send(.ack(stream: stream, seq: unit.seq, bufferMs: waitingMs))] : [])
  }

  /// `now` goes forward with the timeline where that skips.
  private mutating func decode(_ unit: PictureUnit, now: inout Int) -> [PictureEffect] {
    guard case .success(let steps) = gate.unit(unit) else { return gate.needsKeyframe ? askKeyframe(now: now) : [] }
    var effects: [PictureEffect] = []
    for step in steps {
      switch step {
      case .configure(let config):
        effects += [.configure(config), .event(.aspect(width: config.width, height: config.height))]
      case .decode(let unit):
        let (placement, skipMs) = clock.place(unit, now: now)
        if skipMs > 0 {
          tally?.flushed(now: now)
          effects.append(.skip(ms: skipMs))
          now += skipMs
        }
        if clock.rate != rate {
          rate = clock.rate
          effects.append(.rate(rate))
        }
        guard case .show(let atMs) = placement else {
          effects.append(.picture(unit, showAtMs: nil))
          continue
        }
        track.placed(atMs: atMs, timeMs: unit.timeMs, run: unit.run)
        effects.append(.picture(unit, showAtMs: atMs))
      }
    }
    return effects
  }

  private mutating func open(now: Int, intent: WatchIntent) -> [PictureEffect] {
    stream += 1
    isOpen = false
    hasSoundConfig = false
    gate = PictureGate()
    assembly.clear()
    clock.clear()
    clock.listens(ask.wantsSound && !isSoundTaken)
    saidSound = ask.wantsSound
    tally = nil
    deadlineMs = now + Self.pictureMaxMs
    let ask = WatchAsk(
      stream: stream, camera: ask.camera, intent: intent, profile: ask.quality, answers: answers, wantsSound: ask.wantsSound)
    return [.send(.watch(ask))]
  }

  /// One request a second at most: a keyframe takes the camera a while.
  private mutating func askKeyframe(now: Int) -> [PictureEffect] {
    guard isOpen, askedKeyframeAtMs.map({ now - $0 >= 1000 }) ?? true else { return [] }
    askedKeyframeAtMs = now
    return [.send(.keyframe(stream: stream))]
  }

  private mutating func note(_ codec: String) {
    if ask.rule.decodes(codec) { answers.yes.append(codec) } else { answers.no.append(codec) }
  }

  private mutating func answer(_ unasked: String?) -> [PictureEffect] {
    guard let unasked, !answers.yes.contains(unasked), !answers.no.contains(unasked) else { return [] }
    note(unasked)
    let one = ask.rule.decodes(unasked) ? CodecAnswers(yes: [unasked]) : CodecAnswers(no: [unasked])
    return [.send(.accept(stream: stream, answers: one))]
  }

  private mutating func move(to next: PictureState) -> [PictureEffect] {
    guard state != next else { return [] }
    state = next
    return [.event(.state(next))]
  }

  private mutating func end(_ end: PictureEnd, close code: Int?) -> [PictureEffect] {
    state = .ended(end)
    isOpen = false
    assembly.clear()
    return [.flushSound, .event(.state(state))] + (code.map { [.close(code: $0)] } ?? [])
  }
}
