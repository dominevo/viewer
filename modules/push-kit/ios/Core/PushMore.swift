import Foundation

/// A trimmed push carries `more`: the hub path (`push/delivery/<dlv>`) of the full sealed payload. The fetch
/// is a GET with the device credential in `Authorization: Bearer`, the answer is opened with the key slot that opened
/// the push, and any failure keeps the trimmed one. A 4xx is final: it is logged with its reason and never retried.
public enum PushMore {
  public static let timeout: TimeInterval = 4
  /// A full payload is text; anything bigger is not one.
  public static let maxBodyBytes = 256 * 1024

  public static func request(path: String, credentials: ApiCredentials) -> URLRequest? {
    guard let parts = HubRoute.segments(of: path, leading: ["push", "delivery"], count: 3...3), HubRoute.isDeliveryRef(parts[2])
    else { return nil }
    return HubRoute.request(.personalDevices, path: path, method: "GET", credentials: credentials, timeout: timeout)
  }

  /// `open` must be bound to the slot that opened the push: a ciphertext sealed for another slot fails there.
  public static func resolve(
    _ trimmed: PushPayload, userInfo: [AnyHashable: Any], http: HTTPSending, credentials: ApiCredentials?,
    onCredentialRefused: CredentialRefusedHandler? = nil, open: (String) throws -> Data, language: String = ActionTitles.currentLanguage, log: PushKitLog? = nil
  ) async -> PushPayload {
    guard let raw = trimmed.more else { return trimmed }
    func keep(_ reason: String) -> PushPayload {
      log?.warning("the full payload was not fetched; showing the trimmed one", ["reason": reason])
      return trimmed
    }
    guard let credentials = credentials else { return keep("no-credentials") }
    guard let request = request(path: raw, credentials: credentials) else { return keep(HubRoute.unavailableReason(path: raw, credentials: credentials)) }
    let response: HTTPResponse
    do { response = try await http.exchange(request) } catch { return keep("network") }
    guard response.status == 200 else {
      let refusal = HubRefusal.of(status: response.status, body: response.body)
      refusal.reportRefusal(token: credentials.token, to: onCredentialRefused)
      return keep(refusal.logReason)
    }
    guard response.body.count <= maxBodyBytes else { return keep("too-large") }
    guard let object = (try? JSONSerialization.jsonObject(with: response.body)) as? [String: Any],
      let sealed = object["e"] as? String, !sealed.isEmpty
    else { return keep("bad-json") }
    // The full plaintext supersedes the trimmed push, its `act` included: only the routing keys carry over.
    var routing: [AnyHashable: Any] = ["e": sealed]
    for key in ["n", "nid", "f", "aps"] { if let value = userInfo[key] { routing[key] = value } }
    do {
      let full = try PushPayload.parse(userInfo: routing, language: language, decrypt: open)
      return full.inheritingHubAccess(from: trimmed)
    } catch {
      return keep("open-failed")
    }
  }
}
