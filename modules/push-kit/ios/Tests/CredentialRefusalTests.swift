import XCTest

@testable import PushKitCore

private final class GrantTransport: LiveGrant.Transport {
  let answer: LiveGrant.Response
  init(_ answer: LiveGrant.Response) { self.answer = answer }
  func get(_ request: URLRequest, completion: @escaping (LiveGrant.Response) -> Void) { completion(answer) }
}

/// Every hub 401 acts on the device credential slot like the bucket image fetch does (planning#1285): `revoked`,
/// `expired` and `rotated` reach the handler with the token that was refused, `scope` and an unknown body do not.
final class CredentialRefusalTests: XCTestCase {
  private let creds = ApiCredentials(endpoint: URL(string: "https://hub.example.com")!, token: "DEVICE-TOKEN")
  private let body: (String) -> Data = { Data(#"{"error":"nope","reason":"\#($0)"}"#.utf8) }

  private let cases: [(String, CredentialRefusal?)] = [
    ("revoked", .revoked), ("expired", .drop), ("rotated", .rotated), ("scope", nil), ("surprise", nil),
  ]

  func testTheMappingIsOneTable() {
    for (reason, expected) in cases {
      XCTAssertEqual(HubRefusal.of(status: 401, body: body(reason)).slotAction, expected, reason)
    }
    XCTAssertNil(HubRefusal.of(status: 410).slotAction)
    XCTAssertNil(HubRefusal.of(status: 409, body: body("revoked")).slotAction, "only a 401 speaks for the credential")
  }

  func testTheHandlerAppliesEachRefusalToTheSlot() throws {
    let config = PushKitConfig(
      appGroup: "group.test", keychainGroup: "test.pushkit", servicePrefix: "pk-test", databasePath: "x/y.db",
      darwinNotificationName: "test.saved", categoryId: "DYNAMIC", teamId: "TEAM123456")
    let store = InMemorySecretStore()
    let registration = RegistrationStore(config: config, store: store, slot: .hub(key: "a"), cacheDirectory: TestCaches.directory)
    try registration.write(Registration(apiEndpoint: "https://hub.example", accessToken: "tok", expiresAt: 1_900_000_000_000))
    let handler = registration.credentialRefused()
    handler(.rotated, "tok")
    XCTAssertEqual(try registration.accessToken(), "tok", "a rotated copy stays, marked expired")
    XCTAssertNotEqual(try registration.credentialExpiresAt(), Date(timeIntervalSince1970: 1_900_000_000))
    handler(.revoked, "tok")
    XCTAssertTrue(try registration.isCredentialRevoked())
    handler(.drop, "tok")
    XCTAssertNil(try registration.accessToken())
  }

  private func moreFetch(_ reason: String) async throws -> [(CredentialRefusal, String)] {
    let info: [AnyHashable: Any] = ["e": "trimmed", "n": "dlv_AbCdEfGhIjKlMnOpQrStUv"]
    let blob = try JSONSerialization.data(
      withJSONObject: ["tit": "short", "more": "push/delivery/dlv_AbCdEfGhIjKlMnOpQrStUv"])
    let payload = try PushPayload.parse(userInfo: info) { _ in blob }
    let http = BodyHTTP()
    http.status = 401
    http.body = body(reason)
    var seen: [(CredentialRefusal, String)] = []
    _ = await PushMore.resolve(
      payload, userInfo: info, http: http, credentials: creds, onCredentialRefused: { seen.append(($0, $1)) },
      open: { _ in Data() })
    return seen
  }

  func testAPushMoreRefusalActsOnTheSlot() async throws {
    for (reason, expected) in cases {
      let seen = try await moreFetch(reason)
      XCTAssertEqual(seen.map(\.0), expected.map { [$0] } ?? [], "more \(reason)")
      XCTAssertTrue(seen.allSatisfy { $0.1 == "DEVICE-TOKEN" })
    }
  }

  func testARuleActionRefusalActsOnTheSlot() async {
    for (reason, expected) in cases {
      var seen: [(PushSlot?, CredentialRefusal, String)] = []
      let http = BodyHTTP()
      http.status = 401
      http.body = body(reason)
      let executor = ActionExecutor(
        intents: nil, http: http, credentials: nil, hubCredentialsForSlot: { [creds] _ in creds },
        onCredentialRefused: { seen.append(($0, $1, $2)) }, removeDelivered: { _ in })
      let action = ActionModel(type: .rule, value: nil, title: "Close", ruleCode: "close-gate")
      _ = await executor.execute(action, notificationId: "dlv_AbCdEfGhIjKlMnOpQrStUv", tapURL: nil, slot: .hub(key: "a"))
      XCTAssertEqual(seen.map(\.1), expected.map { [$0] } ?? [], "rule \(reason)")
      XCTAssertTrue(seen.allSatisfy { $0.0 == .hub(key: "a") && $0.2 == "DEVICE-TOKEN" })
    }
  }

  func testALiveGrantRefusalActsOnTheSlot() {
    for (reason, expected) in cases {
      var seen: [CredentialRefusal] = []
      let broker = LivePassBroker(cache: nil, transport: GrantTransport(.init(status: 401, body: body(reason))))
      broker.pass(
        id: "n1", path: "live/dlv_AbCdEfGhIjKlMnOpQrStUv", credentials: creds, onCredentialRefused: { refusal, token in
          XCTAssertEqual(token, "DEVICE-TOKEN")
          seen.append(refusal)
        }
      ) { _ in }
      XCTAssertEqual(seen, expected.map { [$0] } ?? [], "live \(reason)")
    }
  }

  func testAMediaDownloadRefusalActsOnTheSlot() {
    for (reason, expected) in cases {
      var seen: [CredentialRefusal] = []
      DownloadError.refused(HubRefusal.of(status: 401, body: body(reason))).reportRefusal(token: "DEVICE-TOKEN") {
        refusal, token in
        XCTAssertEqual(token, "DEVICE-TOKEN")
        seen.append(refusal)
      }
      XCTAssertEqual(seen, expected.map { [$0] } ?? [], "media \(reason)")
    }
    var other = 0
    DownloadError.timeout.reportRefusal(token: "t") { _, _ in other += 1 }
    DownloadError.refused(.gone).reportRefusal(token: "t") { _, _ in other += 1 }
    XCTAssertEqual(other, 0)
  }
}
