import Foundation

/// The hub's route about ONE doorbell call (`call-live/<callId>`), asked with the phone's own device credential: the
/// pass of the call, that it was answered, that this phone hung up. It goes to the hub whose key opened the ring's push,
/// over https only, like every request of an extension (`HubRoute.request`).
public enum CallLiveRequest {
  public enum Verb: Equatable {
    case get, answered, hangUp

    var method: String {
      switch self {
      case .get: return "GET"
      case .answered: return "POST"
      case .hangUp: return "DELETE"
      }
    }
  }

  public static let timeout: TimeInterval = 8

  public typealias Send = (URLRequest, @escaping (Int?, Data) -> Void) -> Void

  /// Asks with the device credential of the ring's hub. Without one that may be used here nothing is sent and the answer
  /// is that of no answer. A 401 acts on the slot, as for every request made with that credential. `answered` gets the
  /// address asked.
  public static func ask(
    callId: String, verb: Verb, credentials: ApiCredentials?, now: Date = Date(), send: Send,
    refused: CredentialRefusedHandler?, answered: @escaping (Int?, Data, URL?) -> Void
  ) {
    guard let credentials, credentials.isExtensionCredential, !credentials.isExpired(at: now),
      let request = request(callId: callId, verb: verb, credentials: credentials)
    else { return answered(nil, Data(), nil) }
    send(request) { status, body in
      if status == 401 { HubRefusal.of(status: 401, body: body).reportRefusal(token: credentials.token, to: refused) }
      answered(status, body, credentials.endpoint)
    }
  }

  /// `nil`: not an https hub, or a call id that cannot be written in a path.
  public static func request(callId: String, verb: Verb, credentials: ApiCredentials) -> URLRequest? {
    guard RingPayload.isSafeIdentifier(callId), callId != ".", callId != "..",
      var request = HubRoute.request(
        .personalDevices, segments: ["call-live", callId], method: verb.method, credentials: credentials, timeout: timeout)
    else { return nil }
    if verb == .answered {
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
      request.httpBody = Data(#"{"answered":true}"#.utf8)
    }
    return request
  }
}
