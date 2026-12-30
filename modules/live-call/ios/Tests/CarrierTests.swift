import Security
import XCTest

@testable import LiveCallCarriers
@testable import LiveCallCore

private let ticket = "echo s3cr3t+/=&x"
private let offerText = "v=0\r\no=- 1 1 IN IP4 0.0.0.0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=mid:0\r\n"

/// Collects the events of a carrier, which come on its queue.
private final class Heard {
  let queue = DispatchQueue(label: "live-call.test")
  private var events: [CarrierEvent] = []
  var onOpened: () -> Void = {}

  func take(_ event: CarrierEvent) {
    dispatchPrecondition(condition: .onQueue(queue))
    events.append(event)
    if event == .opened { onOpened() }
  }

  var all: [CarrierEvent] { queue.sync { events } }

  func wait(_ seconds: Double = 5, until isDone: ([CarrierEvent]) -> Bool) {
    let end = Date().addingTimeInterval(seconds)
    while !isDone(all), Date() < end { usleep(5000) }
  }

  func waitForEnd() -> [CarrierEvent] {
    wait { if case .ended? = $0.last { return true } else { return false } }
    // Nothing comes after the end.
    usleep(50_000)
    return all
  }
}

final class CarrierRouteTests: XCTestCase {
  func testWhichCarrierAnAddressGets() throws {
    for vector in try Vectors.list(Vectors.protocolFile(), "routes") {
      let text = try XCTUnwrap(vector["address"] as? String)
      let expected = vector["route"] as? String
      let address = URL(string: text)
      let route = address.flatMap(CarrierRoute.of)
      XCTAssertEqual(route.map { "\($0)" }, expected, text)
      // A socket route is one that is dialled.
      let dialled = address.flatMap { SocketCarrier.url(address: $0, ticket: Secret(ticket)) }
      XCTAssertEqual(dialled?.host, route == .socket ? address?.host : nil, text)
    }
  }

  func testTheSocketIsDialledOverTlsOrNotAtAll() throws {
    func dialled(_ text: String) throws -> String? {
      SocketCarrier.url(address: try XCTUnwrap(URL(string: text)), ticket: Secret(ticket))?.absoluteString
    }
    let query = "/addon/stream-broker/live-ws?ticket=echo%20s3cr3t%2B%2F%3D%26x"
    XCTAssertEqual(try dialled("https://hub.example"), "wss://hub.example" + query)
    XCTAssertEqual(try dialled("https://hub.example:4443/base/?a=1#b"), "wss://hub.example:4443/base" + query)
    for other in ["http://hub.example", "ws://hub.example", "wss://hub.example", "https://a:b@hub.example"] {
      XCTAssertNil(try dialled(other), other)
      XCTAssertNil(SocketCarrier(address: try XCTUnwrap(URL(string: other)), ticket: Secret(ticket), queue: DispatchQueue(label: "x")))
    }
  }

  /// No file of the module writes to a log, so no secret can get into one through it.
  func testNoFileWritesToALog() throws {
    let ios = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    let android = ios.deletingLastPathComponent().appendingPathComponent("android/src/main")
    let writes = try NSRegularExpression(
      pattern: #"\b(print|debugPrint|dump|NSLog|os_log|println|printStackTrace)\s*\(|\b(Logger|OSLog|Log|Timber|System\.(out|err))\b[.(]|RTCSetMinDebugLogLevel"#)
    var files = 0
    for folder in [ios.appendingPathComponent("Core"), ios.appendingPathComponent("Carriers"), ios.appendingPathComponent("WebRTC"), android] {
      let all = try XCTUnwrap(FileManager.default.enumerator(at: folder, includingPropertiesForKeys: nil))
      for case let file as URL in all where ["swift", "kt"].contains(file.pathExtension) {
        files += 1
        let text = try String(contentsOf: file, encoding: .utf8)
        XCTAssertNil(writes.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)), file.lastPathComponent)
      }
    }
    XCTAssertGreaterThan(files, 20)
  }
}

/// Against `scripts/test-server.mjs`: `node scripts/check-swift.mjs` starts it.
final class SocketCarrierTests: XCTestCase {
  private var address: URL!
  private var anchor: SecCertificate!

  override func setUpWithError() throws {
    let environment = ProcessInfo.processInfo.environment
    guard let address = environment["LIVE_CALL_SERVER"], let authority = environment["LIVE_CALL_AUTHORITY"] else {
      throw XCTSkip("run scripts/check-swift.mjs: it starts the server")
    }
    self.address = try XCTUnwrap(URL(string: address))
    anchor = try XCTUnwrap(SecCertificateCreateWithData(nil, try Data(contentsOf: URL(fileURLWithPath: authority)) as CFData))
  }

  private func carrier(_ ticket: String, _ heard: Heard, openMaxMs: Int = 5000, isTrusted: Bool = true) throws -> SocketCarrier {
    try XCTUnwrap(
      SocketCarrier(
        address: address, ticket: Secret(ticket), queue: heard.queue, openMaxMs: openMaxMs, anchor: isTrusted ? anchor : nil))
  }

  private func events(_ ticket: String, openMaxMs: Int = 5000, isTrusted: Bool = true) throws -> [CarrierEvent] {
    let heard = Heard()
    let carrier = try carrier(ticket, heard, openMaxMs: openMaxMs, isTrusted: isTrusted)
    heard.queue.sync { carrier.open(heard.take) }
    return heard.waitForEnd()
  }

  func testWhatIsSaidBeforeItOpensGoesFirstAndInOrder() throws {
    let heard = Heard()
    let carrier = try carrier(ticket, heard)
    heard.queue.sync {
      carrier.send(.hello)
      carrier.send(Data([1, 2, 3]))
      carrier.open(heard.take)
      carrier.send(.ping(id: 1))
    }
    heard.wait { $0.count == 4 }
    XCTAssertEqual(
      heard.all,
      [.opened, .text("heard " + PageMessage.hello.text), .bytes(Data([1, 2, 3])), .text("heard " + PageMessage.ping(id: 1).text)])
    XCTAssertEqual(heard.queue.sync { carrier.waitingBytes }, 0)
    heard.queue.sync {
      carrier.close(code: 1000)
      carrier.close(code: 1000)
      carrier.send(.hello)
    }
    XCTAssertEqual(heard.waitForEnd().suffix(1), [.ended(.closed(code: 1000))])
    XCTAssertEqual(heard.all.count, 5)
  }

  func testTheHubHearsTheCodeItIsClosedWith() throws {
    let heard = Heard()
    let carrier = try carrier("close-code", heard)
    heard.onOpened = { carrier.close(code: 4006) }
    heard.queue.sync { carrier.open(heard.take) }
    XCTAssertEqual(heard.waitForEnd(), [.opened, .ended(.closed(code: 4006))])
    usleep(200_000)
    let next = Heard()
    let asks = try self.carrier("closed-with", next)
    next.queue.sync { asks.open(next.take) }
    next.wait { $0.count == 2 }
    XCTAssertEqual(next.all, [.opened, .text("4006")])
    next.queue.sync { asks.close(code: 1000) }
  }

  func testTheHubClosesIt() throws {
    XCTAssertEqual(try events("closes"), [.opened, .ended(.closed(code: 4001))])
  }

  func testTheWayBreaks() throws {
    let events = try events("drops")
    XCTAssertEqual(events.first, .opened)
    XCTAssertTrue([.ended(.failed), .ended(.closed(code: 1006))].contains(events.last), "\(events)")
  }

  func testAMessageOverTheSizeOfTheProtocolEndsIt() throws {
    let events = try events("large")
    XCTAssertEqual(events.count, 2)
    XCTAssertFalse(events.contains { if case .bytes = $0 { return true } else { return false } })
  }

  func testARefusalSaysNothingOfTheTicket() throws {
    let events = try events("unknown s3cr3t")
    XCTAssertEqual(events, [.ended(.refused)])
    XCTAssertFalse("\(events)".contains("s3cr3t"))
  }

  func testARedirectIsNotFollowed() throws {
    XCTAssertEqual(try events("redirect-http"), [.ended(.refused)])
    XCTAssertEqual(try events("redirect-ws"), [.ended(.refused)])
    let heard = expectation(description: "the count of the plain port")
    let session = URLSession(configuration: .ephemeral, delegate: Trusting(anchor), delegateQueue: nil)
    var asked = ""
    session.dataTask(with: address) { data, _, _ in
      asked = String(decoding: data ?? Data(), as: UTF8.self)
      heard.fulfill()
    }.resume()
    wait(for: [heard], timeout: 5)
    XCTAssertEqual(asked, "0")
  }

  func testNoCompressionIsAskedFor() throws {
    let heard = Heard()
    let carrier = try carrier("compression", heard)
    heard.queue.sync { carrier.open(heard.take) }
    heard.wait { $0.count == 2 }
    XCTAssertEqual(heard.all, [.opened, .text("false")])
    heard.queue.sync { carrier.close(code: 1000) }
  }

  func testACompressionNobodyOfferedIsRefused() throws {
    XCTAssertEqual(try events("deflates-unasked"), [.ended(.refused)])
  }

  func testAnotherProtocolIsNoCarrier() throws {
    XCTAssertEqual(try events("no-protocol"), [.ended(.refused)])
  }

  func testACertificateNobodyTrustsEndsIt() throws {
    XCTAssertEqual(try events(ticket, isTrusted: false), [.ended(.failed)])
  }

  func testItOpensInTimeOrNotAtAll() throws {
    let began = Date()
    XCTAssertEqual(try events("silent", openMaxMs: 300), [.ended(.late)])
    XCTAssertLessThan(Date().timeIntervalSince(began), 2)
  }

  func testClosedBeforeItOpened() throws {
    let heard = Heard()
    let carrier = try carrier(ticket, heard)
    heard.queue.sync {
      carrier.open(heard.take)
      carrier.close(code: 1000)
    }
    XCTAssertEqual(heard.waitForEnd(), [.ended(.closed(code: 1000))])
  }
}

final class Trusting: NSObject, URLSessionDelegate {
  private let anchor: SecCertificate
  init(_ anchor: SecCertificate) { self.anchor = anchor }

  func urlSession(
    _ session: URLSession, didReceive challenge: URLAuthenticationChallenge,
    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
  ) {
    guard let trust = challenge.protectionSpace.serverTrust else { return completionHandler(.cancelAuthenticationChallenge, nil) }
    SecTrustSetAnchorCertificates(trust, [anchor] as CFArray)
    completionHandler(.useCredential, URLCredential(trust: trust))
  }
}

/// A peer without a network.
private final class FakePeer: ChannelPeer {
  var offered: Secret? = Secret(offerText)
  var isAnswerTaken = true
  var isFull = false
  var waitingBytes = 0
  private(set) var log: [String] = []
  private(set) var events: ((ChannelPeerEvent) -> Void)?

  func offer(_ events: @escaping (ChannelPeerEvent) -> Void, _ made: @escaping (Secret?) -> Void) {
    log.append("offer")
    self.events = events
    made(offered)
  }

  func accept(answer: Secret, _ taken: @escaping (Bool) -> Void) {
    log.append("accept")
    taken(isAnswerTaken)
  }

  func send(text: String) -> Bool { given("text \(text)") }
  func send(bytes: Data) -> Bool { given("bytes \(bytes.hex)") }
  func closeChannel() { log.append("close channel") }
  func close() { log.append("close") }

  private func given(_ what: String) -> Bool {
    if !isFull { log.append(what) }
    return !isFull
  }
}

final class ChannelCarrierTests: XCTestCase {
  private let heard = Heard()
  private let peer = FakePeer()
  /// Whoever makes a carrier holds it.
  private var held: [ChannelCarrier] = []

  private func carrier(
    openMaxMs: Int = 5000, closeGraceMs: Int = 5000, ask: @escaping ChannelCarrier.Ask = { $1(Secret(offerText)) }
  ) -> ChannelCarrier {
    let carrier = ChannelCarrier(peer: peer, queue: heard.queue, openMaxMs: openMaxMs, closeGraceMs: closeGraceMs, ask: ask)
    held.append(carrier)
    return carrier
  }

  private func open(_ carrier: ChannelCarrier) { heard.queue.sync { carrier.open(heard.take) } }
  /// Everything that was put on the queue is done.
  private func settle() { for _ in 0..<6 { heard.queue.sync {} } }

  func testWhatIsSaidBeforeItOpensGoesFirstAndInOrder() {
    let carrier = carrier()
    heard.queue.sync { carrier.send(.hello) }
    open(carrier)
    heard.queue.sync { carrier.send(Data([7])) }
    settle()
    XCTAssertEqual(peer.log, ["offer", "accept"])
    peer.events?(.opened)
    peer.events?(.text("a"))
    peer.events?(.bytes(Data([1])))
    settle()
    heard.queue.sync { carrier.send(.ping(id: 2)) }
    XCTAssertEqual(peer.log, ["offer", "accept", "text \(PageMessage.hello.text)", "bytes 07", "text \(PageMessage.ping(id: 2).text)"])
    XCTAssertEqual(heard.all, [.opened, .text("a"), .bytes(Data([1]))])
  }

  /// The owner may drop a carrier as soon as it closed it.
  func testACarrierThatIsDroppedAfterCloseStillEndsAndIsThenReleased() {
    weak var dropped: ChannelCarrier?
    autoreleasepool {
      let carrier = ChannelCarrier(peer: peer, queue: heard.queue, openMaxMs: 5000, closeGraceMs: 100) { $1(Secret(offerText)) }
      dropped = carrier
      open(carrier)
      settle()
      peer.events?(.opened)
      settle()
      heard.queue.sync { carrier.close(code: 1000) }
    }
    XCTAssertEqual(heard.waitForEnd(), [.opened, .ended(.closed(code: nil))])
    XCTAssertEqual(peer.log.suffix(2), ["close channel", "close"])
    settle()
    XCTAssertNil(dropped)
  }

  func testAnOfferThatIsNotOneChannelIsNeverAsked() {
    let audio = "m=audio 9 UDP/TLS/RTP/SAVPF 111\r\n"
    let bad = [
      audio + offerText, offerText + audio, offerText + offerText, "v=0\r\n", "",
      offerText + String(repeating: "a", count: LiveProtocol.offerMaxChars),
    ]
    for offer in bad {
      let heard = Heard()
      let peer = FakePeer()
      peer.offered = Secret(offer)
      var asked = 0
      let carrier = ChannelCarrier(peer: peer, queue: heard.queue) { _, _ in asked += 1 }
      held.append(carrier)
      heard.queue.sync { carrier.open(heard.take) }
      XCTAssertEqual(heard.waitForEnd(), [.ended(.refused)], String(offer.prefix(40)))
      XCTAssertEqual(asked, 0)
      XCTAssertEqual(peer.log, ["offer", "close"])
    }
  }

  func testAnAnswerThatIsNotOneChannelIsNotTaken() {
    for answer in [nil, "", offerText + "m=audio 9 UDP/TLS/RTP/SAVPF 111\r\n", offerText + String(repeating: "a", count: LiveProtocol.textMaxChars)] {
      let heard = Heard()
      let peer = FakePeer()
      let carrier = ChannelCarrier(peer: peer, queue: heard.queue) { $1(answer.map(Secret.init)) }
      held.append(carrier)
      heard.queue.sync { carrier.open(heard.take) }
      XCTAssertEqual(heard.waitForEnd(), [.ended(.refused)])
      XCTAssertEqual(peer.log, ["offer", "close"])
    }
  }

  func testTheWaysItDoesNotOpen() {
    peer.offered = nil
    open(carrier())
    XCTAssertEqual(heard.waitForEnd(), [.ended(.failed)])
    peer.offered = Secret(offerText)
    peer.isAnswerTaken = false
    open(carrier())
    heard.wait { $0.count == 2 }
    XCTAssertEqual(heard.all, [.ended(.failed), .ended(.refused)])
  }

  func testItOpensInTimeOrNotAtAll() {
    let carrier = carrier(openMaxMs: 60) { _, _ in }
    open(carrier)
    XCTAssertEqual(heard.waitForEnd(), [.ended(.late)])
    peer.events?(.opened)
    settle()
    XCTAssertEqual(heard.all, [.ended(.late)])
    XCTAssertEqual(peer.log, ["offer", "close"])
  }

  func testTheWayFailsWhileItOpensAndAfter() {
    let first = carrier()
    open(first)
    settle()
    peer.events?(.ended)
    XCTAssertEqual(heard.waitForEnd(), [.ended(.failed)])
    let second = carrier()
    open(second)
    settle()
    peer.events?(.opened)
    peer.events?(.ended)
    heard.wait { $0.count == 3 }
    XCTAssertEqual(heard.all, [.ended(.failed), .opened, .ended(.closed(code: nil))])
  }

  func testAFullBufferEndsIt() {
    let carrier = carrier()
    open(carrier)
    settle()
    peer.events?(.opened)
    settle()
    peer.isFull = true
    heard.queue.sync { carrier.send(.hello) }
    XCTAssertEqual(heard.waitForEnd(), [.opened, .ended(.failed)])
  }

  func testWhatWasSaidLastStillLeaves() {
    let carrier = carrier()
    open(carrier)
    settle()
    peer.events?(.opened)
    settle()
    heard.queue.sync {
      carrier.send(.bye(reason: "normal"))
      carrier.close(code: 1000)
      carrier.send(.hello)
    }
    peer.events?(.text("too late"))
    settle()
    XCTAssertEqual(Array(peer.log.suffix(2)), ["text \(PageMessage.bye(reason: "normal").text)", "close channel"])
    XCTAssertEqual(heard.all, [.opened])
    peer.events?(.ended)
    XCTAssertEqual(heard.waitForEnd(), [.opened, .ended(.closed(code: nil))])
    XCTAssertEqual(peer.log.last, "close")
  }

  func testAHubThatDoesNotCloseItsSideIsNotWaitedForLong() {
    let carrier = carrier(closeGraceMs: 60)
    open(carrier)
    settle()
    peer.events?(.opened)
    settle()
    heard.queue.sync { carrier.close(code: 1000) }
    XCTAssertEqual(heard.waitForEnd(), [.opened, .ended(.closed(code: nil))])
    XCTAssertEqual(peer.log.last, "close")
  }
}
