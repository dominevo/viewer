import LiveCallCarriers
import LiveCallCore
import LivePictureCore
import LivePictureRender
import LivePictureTrial
import XCTest

/// A carrier that only remembers what it was given.
private final class QuietCarrier: Carrier {
  var events: ((CarrierEvent) -> Void)?
  var sent: [PageMessage] = []
  let waitingBytes = 0

  func open(_ events: @escaping (CarrierEvent) -> Void) { self.events = events }
  func send(_ message: PageMessage) { sent.append(message) }
  func send(_ message: Data) {}
  func close(code: Int) {}

  var intents: [WatchIntent] { sent.compactMap { if case .watch(let ask) = $0 { return ask.intent } else { return nil } } }
}

/// An owner on its queue, with the carriers it made and what it told.
private final class Owner {
  let queue = DispatchQueue(label: "live-picture.owner-test")
  var made: [QuietCarrier] = []
  var news: [LivePictureNews] = []
  var tickets = 0
  private(set) var picture: LivePicture!

  init(carriers: PictureCarriers? = nil) {
    let quiet = PictureCarriers(
      socket: { [unowned self] _, _, _ in
        let carrier = QuietCarrier()
        self.made.append(carrier)
        return carrier
      }, channel: { _, _ in nil })
    queue.sync { picture = LivePicture(queue: queue, surface: PictureSurface(), carriers: carriers ?? quiet) { [unowned self] in self.news.append($0) } }
  }

  func start(_ address: String, intent: WatchIntent = .play, channel: @escaping ChannelCarrier.Ask = { _, answered in answered(nil) }) {
    let access = PictureAccess(address: URL(string: address)!, ticket: { [unowned self] in self.tickets += 1; $0(Secret("ticket")) }, channel: channel)
    run { $0.start(access: access, ask: PictureAsk(camera: 7, quality: .auto, wantsSound: false, rule: CodecRule(decodesH265: true), intent: intent)) }
  }

  /// On the owner's queue, and then until what that put on the queue is done too.
  func run(_ step: (LivePicture) -> Void = { _ in }) {
    queue.sync { step(picture) }
    for _ in 0..<3 { queue.sync {} }
  }

  /// The hub greets on the newest carrier, and the line asks for its camera.
  func greet() {
    run { _ in
      self.made.last?.events?(.opened)
      self.made.last?.events?(.text(welcome))
    }
  }

  func hear(_ event: CarrierEvent) { run { _ in self.made.last?.events?(event) } }

  var states: [PictureState] { news.compactMap { if case .picture(.state(let state)) = $0 { return state } else { return nil } } }
}

final class OwnerTests: XCTestCase {
  private func view(overChannel: Bool) throws -> TrialResult {
    let done = expectation(description: "the trial ends")
    var result: TrialResult?
    let run = TrialRun()
    var way = TrialHub.Way()
    way.burstPictures = 10
    run.run(codec: .h264, seconds: 1.5, way: way, overChannel: overChannel) {
      result = $0
      done.fulfill()
    }
    wait(for: [done], timeout: 30)
    return try XCTUnwrap(result)
  }

  func testAViewOverADataChannelTellsWhatAViewOverASocketTells() throws {
    let socket = try view(overChannel: false)
    let channel = try view(overChannel: true)
    XCTAssertTrue(channel.states.contains("state playing"), "\(channel.states)")
    XCTAssertTrue(channel.states.contains("presented"))
    XCTAssertEqual(channel.states, socket.states)
    XCTAssertEqual(channel.aspect, socket.aspect)
    XCTAssertGreaterThan(channel.presentedPictures, 10)
    XCTAssertGreaterThan(channel.acks, 2, "what the line says reaches the hub over the channel")
    XCTAssertEqual(channel.keyframeAsks, 0)
  }

  func testMutingOpensNoOtherConnection() {
    let owner = Owner()
    owner.start("https://hub.invalid")
    owner.greet()
    owner.run { $0.setSound(true) }
    owner.run { $0.setSound(false) }
    owner.run { $0.setSound(true) }
    XCTAssertEqual(owner.made.count, 1)
    XCTAssertEqual(owner.tickets, 1)
    owner.run { $0.stop() }
  }

  func testAnOfferTheHubDoesNotAnswerIsALostConnectionAndTheNextDialAsksAgain() throws {
    guard let footage = TrialFootage.make(codec: .h264, width: 640, height: 360, seconds: 1) else { throw XCTSkip("no encoder for it here") }
    var owner: Owner!
    var offers = 0
    let carriers = PictureCarriers(socket: { _, _, _ in nil }) { ask, queue in
      ChannelCarrier(peer: TrialPeer(hub: TrialHub(queue: queue, footage: footage)), queue: queue, ask: ask)
    }
    owner = Owner(carriers: carriers)
    owner.start("http://hub.invalid") { offer, answered in
      offers += 1
      XCTAssertEqual(offer, TrialPeer.description)
      answered(offers == 1 ? nil : TrialPeer.description)
    }
    let played = expectation(description: "it plays after the second offer")
    func look() {
      owner.queue.asyncAfter(deadline: .now() + .milliseconds(50)) { if owner.states.contains(.playing) { played.fulfill() } else { look() } }
    }
    look()
    wait(for: [played], timeout: 10)
    owner.run { $0.stop() }
    XCTAssertEqual(offers, 2)
    XCTAssertEqual(owner.tickets, 0, "a data channel is not opened with the ticket of a socket")
    XCTAssertEqual(Array(owner.news.prefix(3)), [.picture(.state(.connecting)), .reconnecting, .picture(.quality(ServedPicture(served: "high", codecPath: "as-is", reduced: nil, profiles: ["high", "low"], autoStep: nil)))])
  }

  func testAnAddressNoCarrierLeadsToEndsAtOnceAndIsNotDialledAgain() {
    for address in ["http://hub.invalid", "ftp://hub.invalid", "https://person:word@hub.invalid"] {
      // No data channel on this device, and the socket's maker is never asked for these.
      let owner = Owner(carriers: .system())
      owner.start(address)
      XCTAssertEqual(owner.news, [.picture(.state(.connecting)), .picture(.state(.ended(.noWay)))], address)
      usleep(400_000)
      owner.run()
      XCTAssertEqual(owner.news.count, 2, address)
    }
  }

  func testOnlyADialSomebodyAskedForWakesACamera() {
    let owner = Owner()
    owner.start("https://hub.invalid", intent: .play)
    owner.greet()
    XCTAssertEqual(owner.made.map(\.intents), [[.play]])

    // The carrier is lost: the dial that follows was asked for by nobody.
    owner.hear(.ended(.failed))
    XCTAssertEqual(owner.news.last, .reconnecting)
    usleep(450_000)
    owner.run()
    owner.greet()
    XCTAssertEqual(owner.made.map(\.intents), [[.play], [.glance]])

    // The hub ends it. The same camera is an equal source to the outside, so it is asked again by name.
    owner.hear(.text(#"{"t":"bye","reason":"hub-stopping"}"#))
    XCTAssertEqual(owner.states.last, .ended(.hub("hub-stopping")))
    owner.run { $0.reopen(intent: .glance) }
    owner.greet()
    owner.run { $0.reopen(intent: .play) }
    owner.greet()
    XCTAssertEqual(owner.made.map(\.intents), [[.play], [.glance], [.glance], [.play]])
    XCTAssertEqual(owner.tickets, 4, "a ticket for each dial")

    owner.run { $0.stop() }
    owner.run { $0.reopen(intent: .play) }
    XCTAssertEqual(owner.made.count, 4, "after stop there is no camera to ask again")
  }

  func testOnlyTheWordPlayIsAPersonAsking() {
    XCTAssertEqual(WatchIntent.named("play"), .play)
    XCTAssertEqual(WatchIntent.named("glance"), .glance)
    XCTAssertEqual(WatchIntent.named(nil), .glance)
    XCTAssertEqual(WatchIntent.named("Play"), .glance)
  }

  /// The audio session and the life of the app belong to the app: this module reads and sets neither. One file hears
  /// the system's word that a call has the sound, and reaches for no session to do so.
  func testNothingOfThePlayerTouchesTheAudioSessionOrTheAppsLife() throws {
    let ios = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    var read = 0
    for part in ["Core", "Render", "Pip", "Module"] {
      for file in try FileManager.default.contentsOfDirectory(at: ios.appendingPathComponent(part), includingPropertiesForKeys: nil) where file.pathExtension == "swift" {
        let code = try String(contentsOf: file, encoding: .utf8).split(separator: "\n").filter { !$0.trimmingCharacters(in: .whitespaces).hasPrefix("//") }.joined(separator: "\n")
        read += 1
        let heardOnly = file.lastPathComponent == "SoundHold.swift" ? ["AVAudioSession", "NotificationCenter"] : []
        for name in ["AVAudioSession", "UIApplication", "NotificationCenter", "UIScene", "sharedInstance", "setActive", "setCategory"] where !heardOnly.contains(name) {
          XCTAssertFalse(code.contains(name), "\(file.lastPathComponent) names \(name)")
        }
      }
    }
    XCTAssertGreaterThan(read, 10)
  }
}
