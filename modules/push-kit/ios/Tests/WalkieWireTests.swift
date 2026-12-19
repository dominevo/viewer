import Foundation
import XCTest

@testable import PushKitCore

/// The hub contract v1 of the walkie, pinned against fixtures: a rename on the hub is a change to `WalkieWire` and here.
final class WalkieWireTests: XCTestCase {
  private let hub = URL(string: "https://hub.example.test")!

  private let me = WalkieIdentity(deviceId: 201, installationId: "inst-1")

  private func reply(_ json: String, status: Int = 200) -> WalkieReply {
    WalkieReply(status: status, data: Data(#"{"result":{"data":{"json":\#(json)}}}"#.utf8), hub: hub)
  }

  // Calls

  func testStartCallNamesTheKindAndTheId() throws {
    let device = try XCTUnwrap(JSONSerialization.jsonObject(with: WalkieWire.startCall(.device(101), as: me).input) as? [String: Any])
    XCTAssertEqual(device["target"] as? [String: AnyHashable], ["kind": "device", "deviceId": 101])
    let group = try XCTUnwrap(JSONSerialization.jsonObject(with: WalkieWire.startCall(.group(102), as: me).input) as? [String: Any])
    XCTAssertEqual(group["target"] as? [String: AnyHashable], ["kind": "group", "groupId": 102])
  }

  func testEveryCallCarriesTheCallersIdentityAndDndIsNamedDnd() throws {
    func input(_ call: WalkieCall) throws -> [String: AnyHashable] {
      try XCTUnwrap(JSONSerialization.jsonObject(with: call.input) as? [String: AnyHashable])
    }
    let identity: [String: AnyHashable] = ["deviceId": 201, "installationId": "inst-1"]
    XCTAssertEqual(try input(WalkieWire.targetsCall(as: me)), identity)
    XCTAssertEqual(try input(WalkieWire.releaseCall(sessionId: "s-1", as: me)), identity.merging(["sessionId": "s-1"]) { a, _ in a })
    XCTAssertEqual(try input(WalkieWire.dndCall(true, as: me)), identity.merging(["dnd": true]) { a, _ in a })
    XCTAssertEqual(try input(WalkieWire.startCall(.device(101), as: me))["installationId"], "inst-1")
  }

  func testAHubWithoutAnIdentityRefusesEveryCallBeforeTheWire() async {
    final class Spy: WalkieTransport, @unchecked Sendable {
      var sent = 0
      func send(_ call: WalkieCall) async -> WalkieReply { sent += 1; return WalkieReply(status: 0) }
    }
    let spy = Spy()
    let hub = WalkieHub(transport: spy, identity: { nil })
    let started = await hub.start(.device(101))
    XCTAssertEqual(started, .failed("no registered device"))
    let targets = await hub.targets()
    XCTAssertNil(targets)
    let released = await hub.release(sessionId: "s-1")
    XCTAssertFalse(released)
    XCTAssertEqual(spy.sent, 0)
  }

  func testAMutationIsAPostWithTheEnvelopeAndTheBearer() throws {
    let request = try XCTUnwrap(WalkieWire.urlRequest(hub: hub, token: "tok", call: WalkieWire.startCall(.device(101), as: me)))
    XCTAssertEqual(request.httpMethod, "POST")
    XCTAssertEqual(request.url?.path, "/trpc/personalDeviceApp.walkieStart")
    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer tok")
    let body = try XCTUnwrap(request.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] })
    XCTAssertNotNil(body["json"])
  }

  func testAQueryCarriesItsInputInTheUrlAndTheCredentialOnlyInTheHeader() throws {
    let request = try XCTUnwrap(WalkieWire.urlRequest(hub: hub, token: "tok", call: WalkieWire.targetsCall(as: me)))
    XCTAssertEqual(request.httpMethod, "GET")
    XCTAssertTrue(request.url?.absoluteString.contains("walkieTargets?input=") == true)
    XCTAssertFalse(request.url?.absoluteString.contains("tok") == true)
    XCTAssertNil(request.httpBody)
  }

  func testAClearTextHubGetsNoRequest() {
    XCTAssertNil(WalkieWire.urlRequest(hub: URL(string: "http://hub.example.test")!, token: "t", call: WalkieWire.targetsCall(as: me)))
  }

  // Start

  func testAGrantedStartIsReadWithAnAbsoluteOrRelativeSendUrl() {
    let absolute = reply(#"{"ok":true,"sessionId":"s-1","sendUrl":"wss://hub.example.test/addon/personal-devices/walkie/s-1/send","codec":"g711-ulaw-8k","frameMs":20,"woken":2,"skipped":0}"#)
    XCTAssertEqual(
      WalkieWire.decodeStart(absolute),
      .started(WalkieSession(sessionId: "s-1", sendURL: URL(string: "wss://hub.example.test/addon/personal-devices/walkie/s-1/send")!, woken: 2)))
    let relative = reply(#"{"ok":true,"sessionId":"s-1","sendUrl":"/addon/personal-devices/walkie/s-1/send","codec":"g711-ulaw-8k"}"#)
    XCTAssertEqual(
      WalkieWire.decodeStart(relative),
      .started(WalkieSession(sessionId: "s-1", sendURL: URL(string: "wss://hub.example.test/addon/personal-devices/walkie/s-1/send")!)))
  }

  func testAStartKeepsHowManyWereWokenAndWhyTheOthersWereSkipped() {
    let granted = reply(#"{"ok":true,"sessionId":"s-1","sendUrl":"wss://hub.example.test/x","codec":"g711-ulaw-8k","frameMs":20,"woken":1,"skipped":[{"deviceId":103,"reason":"dnd"},{"reason":"no id"}]}"#)
    guard case .started(let session) = WalkieWire.decodeStart(granted) else { return XCTFail("expected a start") }
    XCTAssertEqual(session.woken, 1)
    XCTAssertEqual(session.skipped, [WalkieSkipped(deviceId: 103, reason: "dnd")])
  }

  func testEveryRefusalWordIsNamedAndAnUnknownOneIsKept() {
    for (word, expected) in [
      ("busy", WalkieRefusal.busy), ("unavailable", .unavailable), ("no-target", .noTarget),
      ("no-transport", .noTransport), ("brand-new", .other("brand-new")),
    ] {
      XCTAssertEqual(WalkieWire.decodeStart(reply(#"{"ok":false,"refused":"\#(word)"}"#)), .refused(expected))
    }
  }

  func testAnotherCodecAClearTextSocketAndAMissingAnswerAreNotAStart() {
    XCTAssertEqual(
      WalkieWire.decodeStart(reply(#"{"ok":true,"sessionId":"s-1","sendUrl":"wss://h.test/x","codec":"opus"}"#)),
      .failed("codec Optional(opus)"))
    XCTAssertEqual(
      WalkieWire.decodeStart(reply(#"{"ok":true,"sessionId":"s-1","sendUrl":"ws://hub.example.test/x","codec":"g711-ulaw-8k"}"#)),
      .failed("no usable send url"))
    XCTAssertEqual(WalkieWire.decodeStart(WalkieReply(status: 0)), .failed("unreachable"))
    XCTAssertEqual(WalkieWire.decodeStart(WalkieReply(status: 503, data: Data(), hub: hub)), .failed("status 503"))
  }

  func testAProxyDeliveredErrorWithStatus200IsStillAnError() {
    let body = Data(#"{"error":{"json":{"data":{"httpStatus":401}}}}"#.utf8)
    XCTAssertEqual(WalkieWire.decodeStart(WalkieReply(status: 200, data: body, hub: hub)), .failed("status 401"))
  }

  // Targets

  func testTargetsAreReadFromDevicesAndGroupsOnlyAndTheMalformedAreSkipped() {
    let body = reply(#"{"devices":[{"deviceId":101,"name":"Kitchen","ownerName":"Anna","available":true},{"deviceId":103,"name":"Hall","ownerName":"Bruno","available":false,"reason":"dnd"},{"name":"No id","available":true},{"deviceId":104,"name":" ","available":true}],"groups":[{"groupId":102,"name":"Family","memberCount":3}]}"#)
    XCTAssertEqual(
      WalkieWire.decodeTargets(body),
      [
        WalkieTargetEntry(target: .group(102), name: "Family"),
        WalkieTargetEntry(target: .device(101), name: "Kitchen", ownerName: "Anna", available: true),
        WalkieTargetEntry(target: .device(103), name: "Hall", ownerName: "Bruno", available: false),
      ])
    XCTAssertNil(WalkieWire.decodeTargets(WalkieReply(status: 500, data: Data(), hub: hub)))
  }

  func testTheGuessedTargetShapesAreNoLongerRead() {
    XCTAssertNil(WalkieWire.decodeTargets(reply(#"[{"kind":"device","deviceId":101,"name":"Kitchen"}]"#)))
    XCTAssertNil(WalkieWire.decodeTargets(reply(#"{"targets":[{"target":{"kind":"device","deviceId":101},"name":"Kitchen"}]}"#)))
  }

  // The push

  private func wake(_ overrides: [String: Any] = [:]) -> [AnyHashable: Any] {
    var wake: [String: Any] = [
      "v": 1, "kind": "walkie", "sessionId": "s-1", "from": ["deviceId": 101, "name": "Anna"],
      "target": ["kind": "group", "name": "Family"], "listenUrl": "wss://hub.example.test/addon/personal-devices/walkie/s-1/listen",
      "listenToken": "tok-1", "codec": "g711-ulaw-8k", "frameMs": 20, "startedAt": 1_000,
    ]
    for (key, value) in overrides { wake[key] = value }
    return ["e": "sealed", "n": "s-1", "f": "fp"].merging(["wake": wake]) { a, _ in a }
  }

  private func parse(_ push: [AnyHashable: Any]) -> WalkieWakeParsed {
    let plain = (push["wake"] as? [String: Any]).flatMap { try? JSONSerialization.data(withJSONObject: $0) } ?? Data()
    var clean = push
    clean["wake"] = nil
    return WalkieWire.parseWake(userInfo: clean) { _ in plain }
  }

  func testAWakeCarriesTheSpeakerTheTargetAndAListenAddressWithItsToken() {
    guard case .voice(let voice) = parse(wake()) else { return XCTFail("expected a voice") }
    XCTAssertEqual(voice.sessionId, "s-1")
    XCTAssertEqual(voice.speakerName, "Anna")
    XCTAssertEqual(voice.targetName, "Family")
    XCTAssertEqual(voice.fromDeviceId, 101)
    XCTAssertEqual(voice.listenURL.absoluteString, "wss://hub.example.test/addon/personal-devices/walkie/s-1/listen?lt=tok-1")
  }

  func testAWakeThatCannotBeUsedIsNamedNeverIgnored() {
    XCTAssertEqual(parse(wake(["v": 2])), .invalid(.unsupportedVersion))
    XCTAssertEqual(parse(wake(["codec": "opus"])), .invalid(.malformed))
    XCTAssertEqual(parse(wake(["listenToken": ""])), .invalid(.malformed))
    XCTAssertEqual(parse(wake(["kind": "ring"])), .invalid(.malformed))
    XCTAssertEqual(WalkieWire.parseWake(userInfo: ["x": 1]) { _ in Data() }, .invalid(.notAWake))
    XCTAssertEqual(
      WalkieWire.parseWake(userInfo: ["e": "sealed"]) { _ in throw EnvelopeError.keyUnwrapFailed }, .invalid(.decryptionFailed))
  }

  func testTheClearSessionIdMustAgreeWithTheSealedOne() {
    var push = wake()
    push["n"] = "s-other"
    XCTAssertEqual(parse(push), .invalid(.malformed))
  }

  // The listen socket

  func testListenMessages() {
    XCTAssertEqual(WalkieWire.decodeListen(text: #"{"t":"hello","frames":3}"#), .ignored)
    XCTAssertEqual(WalkieWire.decodeListen(text: #"{"t":"ended","reason":"idle"}"#), .ended(reason: "idle"))
    XCTAssertEqual(WalkieWire.decodeListen(text: "not json"), .ignored)
    XCTAssertEqual(WalkieWire.decodeListen(binary: Data(count: 160)), .frames(Data(count: 160)))
    XCTAssertEqual(WalkieWire.decodeListen(binary: Data()), .ignored)
  }
}
