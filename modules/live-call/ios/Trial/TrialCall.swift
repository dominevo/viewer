import AVFAudio
import Foundation

#if canImport(LiveCallCore)
  import LiveCallCarriers
  import LiveCallCore
#endif

/// What a trial saw. Milliseconds count from its start.
public struct TrialReport: Codable, Sendable {
  public var times: [String: Int] = [:]
  public var news: [String] = []
  public var frames = 0
  public var played = 0
  /// Frames thrown away as late.
  public var late = 0
  public var sampleRate = 0
  /// The loudness of the sound, decoded: digital silence is below -90.
  public var loudnessDb = -120.0
  public var voiceSent = 0
  public var end = ""
}

/// One call to the bench (`scripts/bench.mjs`) as the app will make it, without its audio: the sound is decoded and
/// measured, and the voice is a tone. It shows how `CallLine`, a carrier, the timers and the talk requests go together;
/// it is not part of the app.
public final class TrialCall {
  private let hub: URL
  private let queue = DispatchQueue(label: "live-call.trial")
  private let http: URLSession
  private let makeSocket: (URL, Secret, DispatchQueue) -> SocketCarrier?
  private let makePeer: () -> ChannelPeer?
  private let camera = 42
  private lazy var line = CallLine(camera: camera)
  private var carrier: Carrier?
  private var framer = VoiceFramer()
  private var buffer = JitterBuffer()
  private var decoder: SoundDecoder?
  private var energy = 0.0
  private var samples = 0
  private var spoken = 0
  private var microphone: DispatchSourceTimer?
  private var report = TrialReport()
  private var finished: ((TrialReport) -> Void)?
  private let began = DispatchTime.now()

  public init(
    hub: URL, http: URLSession,
    makeSocket: @escaping (URL, Secret, DispatchQueue) -> SocketCarrier? = { SocketCarrier(address: $0, ticket: $1, queue: $2) },
    makePeer: @escaping () -> ChannelPeer?
  ) {
    self.hub = hub
    self.http = http
    self.makeSocket = makeSocket
    self.makePeer = makePeer
  }

  /// Answers after `ringMs`, unmutes after `listenMs`, mutes again after `talkMs`, and hangs up at `callMs`.
  public func run(
    ringMs: Int = 300, listenMs: Int = 1000, talkMs: Int = 1500, callMs: Int = 4000, _ finished: @escaping (TrialReport) -> Void
  ) {
    queue.async {
      self.finished = finished
      self.connect()
      self.after(ringMs) { self.mark("answer"); self.act(self.line.answer(now: self.now)) }
      self.after(ringMs + listenMs) { self.act(self.line.setMuted(false, now: self.now)) }
      self.after(ringMs + listenMs + talkMs) { self.act(self.line.setMuted(true, now: self.now)) }
      self.after(ringMs + callMs) { self.act(self.line.hangUp(now: self.now)) }
    }
  }

  private var now: Int { Int((DispatchTime.now().uptimeNanoseconds - began.uptimeNanoseconds) / 1_000_000) }

  private func mark(_ what: String) { if report.times[what] == nil { report.times[what] = now } }

  private func after(_ ms: Int, _ run: @escaping () -> Void) {
    queue.asyncAfter(deadline: .now() + .milliseconds(ms), execute: run)
  }

  // MARK: - The way there

  private func connect() {
    switch CarrierRoute.of(hub) {
    case .socket:
      post("bench/ticket") { [self] _, body in
        guard let ticket = body["ticket"], let socket = makeSocket(hub, Secret(ticket), queue) else { return over("no socket") }
        mark("ticket")
        open(socket)
      }
    case .channel:
      guard let peer = makePeer() else { return over("no peer") }
      open(
        ChannelCarrier(peer: peer, queue: queue) { [self] offer, answered in
          queue.async { self.mark("offer") }
          post("bench/channel", offer.exposed) { status, body in
            self.mark("hub answered")
            answered(status == 200 ? body["answer"].map(Secret.init) : nil)
          }
        })
    case nil: over("no route")
    }
  }

  private func open(_ carrier: Carrier) {
    self.carrier = carrier
    carrier.open { [self] event in
      switch event {
      case .opened:
        mark("carrier open")
        act(line.carrierOpened(now: now))
      case .text(let text): act(line.text(text, now: now))
      case .bytes(let bytes): act(line.binary(bytes, now: now))
      case .ended(let reason):
        report.news.append("carrier \(reason)")
        act(line.carrierEnded(now: now))
        over(report.end)
      }
    }
  }

  private func post(_ path: String, _ body: String = "", headers: [String: String] = [:], _ answered: @escaping (Int?, [String: String]) -> Void) {
    guard let url = URL(string: path, relativeTo: hub.appendingPathComponent("")) else { return answered(nil, [:]) }
    var request = URLRequest(url: url)
    request.httpMethod = "POST"
    request.httpBody = Data(body.utf8)
    for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }
    http.dataTask(with: request) { [queue] data, response, _ in
      let fields = data.flatMap { try? JSONDecoder().decode([String: String].self, from: $0) } ?? [:]
      queue.async { answered((response as? HTTPURLResponse)?.statusCode, fields) }
    }.resume()
  }

  private func askTalk(_ session: Secret?, _ ask: TalkAsk) {
    let headers = session.map { [LiveProtocol.talkSessionHeader: $0.exposed] } ?? [:]
    post("addon/stream-broker/talk/\(camera)/session", headers: headers) { [self] status, body in
      if status == 201, let sid = body["sid"] {
        act(line.sessionGranted(Secret(sid), ask: ask, now: now))
      } else {
        act(line.sessionRefused(status: status, reason: body["reason"], ask: ask, now: now))
      }
    }
  }

  // MARK: - What the line wants

  private func act(_ effects: [CallEffect]) {
    for effect in effects {
      switch effect {
      case .send(let message): carrier?.send(message)
      case .sendVoice(let message):
        report.voiceSent += 1
        carrier?.send(message)
      case .closeCarrier(let code):
        if let carrier { carrier.close(code: code) } else { over("") }
      case .askTalkSession(let ask): askTalk(nil, ask)
      case .renewTalkSession(let session, let ask): askTalk(session, ask)
      case .soundConfig(let config):
        report.sampleRate = config.sampleRate
        decoder = SoundDecoder(config)
      case .sound(let frame):
        mark("first sound")
        report.frames += 1
        if !buffer.arrived(frame, now: now) { report.late += 1 }
      case .told(let news): heard(news)
      }
    }
    tickLater()
  }

  private func heard(_ news: CallNews) {
    report.news.append("\(news)")
    switch news {
    case .ready: mark("ready")
    case .opened: mark("opened")
    case .talk(.talking):
      mark("talking")
      startMicrophone()
    case .talk(.ended), .talk(.refused): stopMicrophone()
    case .ended(let reason):
      stopMicrophone()
      report.end = "\(reason)"
    default: break
    }
  }

  private func tickLater() {
    guard finished != nil else { return }
    if let at = buffer.nextAtMs { after(max(0, at - now)) { [self] in play() } }
    if let at = line.nextMs { after(max(1, at - now)) { [self] in if let due = line.nextMs, due <= now { act(line.tick(now: now)) } } }
  }

  private func play() {
    for frame in buffer.due(now: now) {
      mark("first played")
      report.played += 1
      guard let sound = decoder?.decode(frame.payload) else { continue }
      energy += sound.reduce(0) { $0 + Double($1) * Double($1) }
      samples += sound.count
    }
  }

  /// A tone in pieces of 20 ms, as a microphone gives them.
  private func startMicrophone() {
    let timer = DispatchSource.makeTimerSource(queue: queue)
    timer.schedule(deadline: .now(), repeating: .milliseconds(20))
    timer.setEventHandler { [self] in
      let tone = (0..<160).map { Int16(12_000 * sin(2 * .pi * 600 * Double(spoken + $0) / 8000)) }
      spoken += tone.count
      for frame in framer.add(tone, endedAtMs: now) {
        act(line.voice(frame, now: now, waitingBytes: carrier?.waitingBytes ?? 0))
      }
    }
    timer.resume()
    microphone = timer
  }

  private func stopMicrophone() {
    microphone?.cancel()
    microphone = nil
    framer.clear()
  }

  private func over(_ reason: String) {
    guard let finished else { return }
    self.finished = nil
    if report.end.isEmpty { report.end = reason }
    if samples > 0 { report.loudnessDb = 10 * log10(max(energy / Double(samples), 1e-12)) }
    finished(report)
  }
}

/// AAC to samples, with nothing but a converter: no audio session and no engine.
private final class SoundDecoder {
  private let from: AVAudioFormat
  private let to: AVAudioFormat
  private let converter: AVAudioConverter

  init?(_ config: SoundConfig) {
    var format = AudioStreamBasicDescription()
    format.mFormatID = kAudioFormatMPEG4AAC
    format.mSampleRate = Double(config.sampleRate)
    format.mChannelsPerFrame = UInt32(config.channels)
    format.mFramesPerPacket = 1024
    guard let from = AVAudioFormat(streamDescription: &format),
      let to = AVAudioFormat(standardFormatWithSampleRate: format.mSampleRate, channels: format.mChannelsPerFrame),
      let converter = AVAudioConverter(from: from, to: to)
    else { return nil }
    self.from = from
    self.to = to
    self.converter = converter
  }

  func decode(_ frame: Data) -> [Float]? {
    let packet = AVAudioCompressedBuffer(format: from, packetCapacity: 1, maximumPacketSize: max(frame.count, 1))
    frame.copyBytes(to: packet.data.assumingMemoryBound(to: UInt8.self), count: frame.count)
    packet.byteLength = UInt32(frame.count)
    packet.packetCount = 1
    packet.packetDescriptions?.pointee = AudioStreamPacketDescription(
      mStartOffset: 0, mVariableFramesInPacket: 0, mDataByteSize: UInt32(frame.count))
    guard let pcm = AVAudioPCMBuffer(pcmFormat: to, frameCapacity: 2048) else { return nil }
    var isGiven = false
    let status = converter.convert(to: pcm, error: nil) { _, state in
      state.pointee = isGiven ? .noDataNow : .haveData
      defer { isGiven = true }
      return isGiven ? nil : packet
    }
    guard status != .error, let samples = pcm.floatChannelData else { return nil }
    return Array(UnsafeBufferPointer(start: samples[0], count: Int(pcm.frameLength)))
  }
}
