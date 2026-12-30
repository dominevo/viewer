import Foundation

#if canImport(LiveCallCore)
  import LiveCallCarriers
  import LiveCallCore
#endif

/// The requests of a call to its hub. A secret is in a header or in a body, never in an address.
enum HubRequest {
  private static let timeout: TimeInterval = 8

  /// The talk session of `camera`: a new one, or `renew` once more.
  static func talk(address: URL, camera: Int, token: Secret, renew: Secret?) -> URLRequest? {
    guard var request = post(address, "addon/stream-broker/talk/\(camera)/session", token: token) else { return nil }
    if let renew { request.setValue(renew.exposed, forHTTPHeaderField: LiveProtocol.talkSessionHeader) }
    return request
  }

  static func talkReply(status: Int?, body: Data) -> TalkReply {
    if status == 201, let session = text("sid", in: object(body)) { return .granted(Secret(session)) }
    return .refused(status: status, reason: text("reason", in: object(body)))
  }

  private static func post(_ address: URL, _ path: String, token: Secret) -> URLRequest? {
    guard CarrierRoute.of(address) != nil else { return nil }
    let text = address.absoluteString
    guard let url = URL(string: (text.hasSuffix("/") ? text : text + "/") + path) else { return nil }
    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
    request.httpMethod = "POST"
    request.setValue("Bearer \(token.exposed)", forHTTPHeaderField: "Authorization")
    return request
  }

  private static func object(_ body: Data) -> [String: Any]? {
    (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
  }

  private static func text(_ name: String, in object: [String: Any]?) -> String? { object?[name] as? String }
}
