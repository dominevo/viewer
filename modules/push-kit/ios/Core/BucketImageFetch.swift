import Foundation

/// A push whose bucket image the app has not downloaded yet (`bi=asset:<hash>` and a cache miss): the service
/// extension fetches the PNG itself, with the credentials it already reads for the app's API calls, and stores it so
/// the next push and the content extension hit the cache. Every failure is one redacted log line, never a throw.
public enum BucketImageFetch {
  /// Well inside the extension's budget; the same bound the full-payload fetch uses.
  public static let timeout: TimeInterval = 4
  /// The hub route the app's own foreground sync reads (`bucket-image-download.ts`).
  public static let path = "/addon/provider-personal-devices/bucket-asset"

  public enum Outcome: Equatable {
    /// The file was already in the app group: nothing was fetched.
    case cached
    /// Downloaded, validated and written.
    case fetched
    /// Nothing was stored; the reason is the log category.
    case failed(String)
  }

  public static func request(hash: String, credentials: ApiCredentials) -> URLRequest? {
    guard BucketImageStore.isValidHash(hash) else { return nil }
    let text = credentials.endpoint.absoluteString
    let base = text.hasSuffix("/") ? String(text.dropLast()) : text
    guard let url = URL(string: "\(base)\(path)/\(hash)") else { return nil }
    var request = URLRequest(url: url)
    request.httpMethod = "GET"
    request.timeoutInterval = timeout
    request.setValue("Bearer \(credentials.token)", forHTTPHeaderField: "Authorization")
    return request
  }

  /// `reason` of a 401 body, restricted to the four the hub speaks: anything else (or no body) reads as `unknown`, so
  /// nothing the hub put in the body can reach a log or the slot.
  static func refusalReason(_ body: Data) -> String {
    let known: Set<String> = ["revoked", "rotated", "expired", "scope"]
    guard let object = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any],
      let reason = object["reason"] as? String, known.contains(reason)
    else { return "unknown" }
    return reason
  }

  @discardableResult
  public static func ensure(
    hash: String, store: BucketImageStore, credentials: ApiCredentials?,
    onCredentialRefused: CredentialRefusedHandler? = nil, now: Date = Date(),
    http: HTTPSending, log: PushKitLog? = nil
  ) async -> Outcome {
    if store.url(for: hash) != nil { return .cached }
    func fail(_ reason: String) -> Outcome {
      log?.warning("bucket image not fetched", ["reason": reason])
      return .failed(reason)
    }
    // No credential in the slot is the normal state until the hub issues one (planning#1285): info, not a warning.
    guard let credentials = credentials else {
      log?.info("bucket image not fetched", ["reason": "no-credentials"])
      return .failed("no-credentials")
    }
    // A credential past its life is not worth a round trip the hub would answer 401.
    if credentials.isExpired(at: now) {
      log?.info("bucket image not fetched", ["reason": "credential-expired-local"])
      return .failed("credential-expired-local")
    }
    guard let request = request(hash: hash, credentials: credentials) else { return fail("bad-request") }
    let response: HTTPResponse
    do { response = try await http.exchange(request) } catch { return fail(PushActionAccess.category(of: error)) }
    if response.status == 401 {
      let reason = refusalReason(response.body)
      HubRefusal.credential(reason).reportRefusal(token: credentials.token, to: onCredentialRefused)
      return fail("credential-\(reason)")
    }
    guard response.status == 200 else { return fail(response.status == 429 ? "rate-limited" : "http-\(response.status)") }
    do { try store.write(response.body, hash: hash) } catch let error as BucketImageError {
      switch error {
      case .tooLarge: return fail("too-large")
      case .notPNG: return fail("not-png")
      case .invalidHash: return fail("bad-hash")
      }
    } catch { return fail("write") }
    log?.info("bucket image fetched", ["bytes": response.body.count])
    return .fetched
  }
}

/// What the avatar of a bucket is drawn from, in order: its own image, its glyph, the first letter of its name.
public enum BucketAvatarPlan: Equatable {
  case picture(URL)
  case glyph(BucketGlyph)
  case initial(Character)

  /// `skippingPicture` is the second pass after the cached file would not decode.
  public static func plan(for bucket: BucketIdentity, store: BucketImageStore?, skippingPicture: Bool = false)
    -> BucketAvatarPlan?
  {
    if !skippingPicture, let hash = bucket.assetHash, let file = store?.url(for: hash) { return .picture(file) }
    if let glyph = bucket.glyph { return .glyph(glyph) }
    guard let first = bucket.name.first(where: { !$0.isWhitespace }) else { return nil }
    return .initial(String(first).uppercased().first ?? first)
  }
}
