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
