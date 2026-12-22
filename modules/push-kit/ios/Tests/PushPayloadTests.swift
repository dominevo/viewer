import XCTest

@testable import PushKitCore

final class PushPayloadTests: XCTestCase {
  private func parse(_ name: String) throws -> PushPayload {
    let vector = try Fixtures.vector(name)
    let decryptor = try Fixtures.decryptor(vector.keyFile)
    return try PushPayload.parse(userInfo: vector.userInfo) { try decryptor.decrypt($0) }
  }

  func testSealedPayloadWithSealedAndPublicActions() throws {
    let payload = try parse("dominevo-actions")
    XCTAssertTrue(payload.wasEncrypted)
    XCTAssertEqual(payload.title, "Front door")
    XCTAssertEqual(payload.body, "Person detected")
    XCTAssertEqual(payload.subtitle, "Camera 1")
    XCTAssertEqual(payload.notificationId, "3f2b8c1e-5d4a-4e7b-9a10-0c6d2e8f1a42")
    XCTAssertNil(payload.bucketId, "a bucket id in the clear root is not the sealed identity")
    XCTAssertEqual(payload.deliveryType, 0)
    XCTAssertEqual(
      payload.attachments,
      [PushAttachment(mediaType: "IMAGE", value: "https://hub.example.test/media/snap.jpg?sig=SIGNATURE-VALUE-1")])
    XCTAssertEqual(payload.tapAction?.type, .navigate)
    // Sealed actions first, then the clear ones.
    XCTAssertEqual(payload.actions.map(\.type), [.backgroundCall, .openNotification])
    XCTAssertEqual(payload.actions[0].authenticationRequired, true)
    XCTAssertEqual(payload.actions[1].value, payload.notificationId)
  }

  func testTheNeutralLineStaysOnlyWhenTheBodyIsUnknown() throws {
    func body(_ info: [String: Any]) throws -> String {
      try PushPayload.parse(userInfo: info) { _ in Data() }.bannerBody(neutral: "Open the app")
    }
    XCTAssertEqual(try body(["tit": "T", "bdy": "Person detected"]), "Person detected")
    XCTAssertEqual(try body(["tit": "T", "bdy": ""]), "", "an empty body is empty")
    XCTAssertEqual(try body(["tit": "T"]), "", "no body, nothing trimmed")
    XCTAssertEqual(
      try body(["tit": "T", "more": "push/delivery/dlv_AbCdEfGhIjKlMnOpQrStUv"]), "Open the app",
      "a trimmed push whose full payload was not fetched")
  }

  func testArtifactAttachmentSplitsAtTheFirstColonAndALivePageKeepsItsOwn() throws {
    let payload = try PushPayload.parse(
      userInfo: ["tit": "T", "att": ["IMAGE:artifact:art_01HX", "LIVE:https://hub.example.com:8443/embed?x=1"]]
    ) { _ in Data() }
    XCTAssertEqual(
      payload.attachments,
      [
        PushAttachment(mediaType: "IMAGE", value: "artifact:art_01HX"),
        PushAttachment(mediaType: "LIVE", value: "https://hub.example.com:8443/embed?x=1"),
      ])
    XCTAssertEqual(HubRoute.artifactId(of: payload.attachments[0].value), "art_01HX")
    XCTAssertEqual(payload.liveURL?.absoluteString, "https://hub.example.com:8443/embed?x=1")
  }

  func testIPv6BackgroundCallComesThroughTheWholePath() throws {
    let payload = try parse("ipv6-background-call")
    guard case .backgroundCall(let call) = payload.actions[0].resolve(hasToken: false) else {
      return XCTFail("expected a background call")
    }
    XCTAssertEqual(call.method, "POST")
    XCTAssertEqual(call.url.host, "::1")
    XCTAssertEqual(call.url.port, 8080)
    XCTAssertEqual(call.url.query, "sig=SIGNATURE-VALUE-3")
  }

  func testApiActionsStayPublicAndNeedAToken() throws {
    let payload = try parse("unicode-and-api-actions")
    XCTAssertEqual(payload.actions.map(\.type), [.delete, .markAsRead, .snooze])
    XCTAssertTrue(payload.actions.allSatisfy { $0.resolve(hasToken: false) == .unavailable(.tokenRequired) })
    XCTAssertEqual(payload.actions[0].destructive, true)
    XCTAssertNil(payload.subtitle, "an empty subtitle is no subtitle")
    XCTAssertEqual(payload.title, "Cancello — città")
  }

  func testPlaintextPayloadReadsTheRoot() throws {
    let payload = try parse("plaintext-payload")
    XCTAssertFalse(payload.wasEncrypted)
    XCTAssertEqual(payload.title, "Front door")
    XCTAssertEqual(payload.tapAction?.type, .openNotification)
    XCTAssertEqual(payload.tapAction?.value, payload.notificationId)
    XCTAssertEqual(payload.actions.map(\.type), [.backgroundCall])
  }

  func testPlaintextPayloadNeverCallsTheDecryptor() throws {
    let vector = try Fixtures.vector("plaintext-payload")
    _ = try PushPayload.parse(userInfo: vector.userInfo) { _ in XCTFail("decryptor must not run"); return Data() }
  }

  func testUndecryptableSealedPartThrowsInsteadOfReturningAHollowPayload() throws {
    let vector = try Fixtures.vector("sealed-for-another-key")
    let decryptor = try Fixtures.decryptor()
    XCTAssertThrowsError(try PushPayload.parse(userInfo: vector.userInfo) { try decryptor.decrypt($0) }) { error in
      XCTAssertEqual(error as? PushPayloadError, .decryptionFailed)
    }
  }

  func testSealedPartThatIsNotAJSONObjectThrows() throws {
    let vector = try Fixtures.vector("dominevo-actions")
    XCTAssertThrowsError(try PushPayload.parse(userInfo: vector.userInfo) { _ in Data("[1,2]".utf8) }) { error in
      XCTAssertEqual(error as? PushPayloadError, .malformedEncryptedBlob)
    }
  }

  func testLongAndShortFieldNamesAreBothRead() throws {
    let payload = try PushPayload.parse(
      userInfo: [
        "nid": "0123456789abcdef0123456789abcdef", "bid": "b", "dty": 2,
        "tit": "T", "bdy": "B", "att": ["VIDEO:https://h.example.test/v.mp4", "garbage"],
        "act": [["type": "NAVIGATE", "value": "/x"]],
      ]
    ) { _ in Data() }
    XCTAssertEqual(payload.notificationId, "01234567-89ab-cdef-0123-456789abcdef")
    XCTAssertEqual(payload.deliveryType, 2)
    XCTAssertEqual(payload.attachments, [PushAttachment(mediaType: "VIDEO", value: "https://h.example.test/v.mp4")])
    XCTAssertEqual(payload.actions.map(\.type), [.navigate])
  }

  // MARK: sender descriptor (communication style)

  func testSenderDescriptorIsNilForAThreadOnlySealedPayload() throws {
    // The vector carries a thread id and no bucket id: a plain notification.
    XCTAssertNil(try parse("dominevo-actions").senderDescriptor())
  }

  func testSenderDescriptorSkipsWhenAskedAndWhenThereIsNoIdentity() throws {
    func payload(_ extra: [String: Any]) throws -> PushPayload {
      try PushPayload.parse(userInfo: ["tit": "T", "bdy": "B", "bid": "b-1"].merging(extra) { $1 }) { _ in Data() }
    }
    XCTAssertNil(try payload(["skipSendMessageIntent": true]).senderDescriptor())
    XCTAssertNil(try payload(["selfDownload": true]).senderDescriptor())
    XCTAssertNil(try payload(["bid": "", "b": ""]).senderDescriptor())
    XCTAssertNil(try payload(["tit": ""]).senderDescriptor())
    XCTAssertNotNil(try payload([:]).senderDescriptor())
  }

  func testAThreadIdAloneIsAPlainNotification() throws {
    let threaded = try PushPayload.parse(
      userInfo: ["tit": "T", "bdy": "B", "aps": ["thread-id": "thread-7"]]
    ) { _ in Data() }
    XCTAssertNil(threaded.senderDescriptor(), "no bucket id: no communication style")
  }

  func testABucketIdKeepsTheCommunicationStyle() throws {
    let bucketed = try PushPayload.parse(
      userInfo: ["tit": "T", "bdy": "B", "bid": "b-1", "aps": ["thread-id": "thread-7"]]
    ) { _ in Data() }
    let sender = try XCTUnwrap(bucketed.senderDescriptor())
    XCTAssertEqual(sender.senderId, "b-1")
    XCTAssertEqual(sender.displayName, "T")
  }
}
