import Foundation

/// A trimmed push carries `more`: the https URL of the full sealed payload. The fetch has no credential (the URL is
/// the authority), the answer is opened with the key slot that opened the push, and any failure keeps the trimmed one.
public enum PushMore {
  public static let timeout: TimeInterval = 4
  /// A full payload is text; anything bigger is not one.
  public static let maxBodyBytes = 256 * 1024

  /// `open` must be bound to the slot that opened the push: a ciphertext sealed for another slot fails there.
  public static func resolve(
    _ trimmed: PushPayload, userInfo: [AnyHashable: Any], http: HTTPSending, open: (String) throws -> Data,
    language: String = ActionTitles.currentLanguage, log: PushKitLog? = nil
  ) async -> PushPayload {
    guard let raw = trimmed.more else { return trimmed }
    func keep(_ reason: String) -> PushPayload {
      log?.warning("the full payload was not fetched; showing the trimmed one", ["reason": reason])
      return trimmed
    }
    guard let url = AttachmentPolicy.liveURL(raw) else { return keep("not-https") }
    var request = URLRequest(url: url)
    request.httpMethod = "GET"
    request.timeoutInterval = timeout
    let response: HTTPResponse
    do { response = try await http.exchange(request) } catch { return keep("network") }
    guard response.status == 200 else { return keep("http-\(response.status)") }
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
