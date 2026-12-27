import Foundation

/// The review set's calls, all with the device credential: `GET review/<dlv>`, `GET review/<dlv>/frame` and
/// `POST review/<dlv>`. Nothing is minted and nothing is kept; the credential is never logged.
public enum ReviewClient {
  public static let timeout: TimeInterval = 8
  /// The largest frame the phone holds in memory.
  public static let maxFrameBytes = 6 * 1_024 * 1_024
  /// The largest picture the frame may be before it is decoded: a camera's own frame fits (8K is 7680 x 4320), a
  /// picture built to exhaust the extension's memory does not.
  public static let maxFrameSide = 8_192
  public static let maxFramePixels = 36_000_000

  /// Whether a frame of this declared size is decoded at all.
  public static func frameFits(pixelWidth: Int, pixelHeight: Int) -> Bool {
    guard pixelWidth > 0, pixelHeight > 0, pixelWidth <= maxFrameSide, pixelHeight <= maxFrameSide else { return false }
    return pixelWidth * pixelHeight <= maxFramePixels
  }

  public enum LoadFailure: Error, Equatable {
    /// The credential was refused (a 401 is reported once to `onCredentialRefused`).
    case unauthorized
    /// 404 / 410: the delivery or its set is gone.
    case gone
    /// 403 `no-access` (the camera is not the caller's) or 409 `camera-gone` / `camera-disabled`: asking again changes nothing.
    case refused(String)
    /// 400 / 413: the hub would not take THIS request as it was written. The set is still there and the caller may ask
    /// again; nothing was saved.
    case rejected(String)
    /// Anything else (a 503 `unavailable`, the network, a bad body), as a log word; the only kind worth a retry.
    case unavailable(String)

    public var logReason: String {
      switch self {
      case .unauthorized: return "unauthorized"
      case .gone: return "gone"
      case .refused(let word): return word
      case .rejected(let word): return word
      case .unavailable(let word): return word
      }
    }
  }

  public static func setRequest(path: String, credentials: ApiCredentials) -> URLRequest? {
    ReviewGrant.segments(of: path).flatMap {
      HubRoute.request(.pipelineAnalytics, segments: $0, method: "GET", credentials: credentials, timeout: timeout)
    }
  }

  /// `width`: the most the caller draws (`?w=`, planning#1634). A hub that does not resize the frame sends it whole; the boxes
  /// are fractions of the picture, so they fit either.
  public static func frameRequest(path: String, width: Int? = nil, credentials: ApiCredentials) -> URLRequest? {
    guard let segments = ReviewGrant.frameSegments(of: path),
      var request = HubRoute.request(.pipelineAnalytics, segments: segments, method: "GET", credentials: credentials, timeout: timeout)
    else { return nil }
    let query = HubRoute.artifactQuery(width: width, mediaType: "IMAGE")
    guard !query.isEmpty, let url = request.url, var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return request }
    parts.queryItems = query
    request.url = parts.url
    return request
  }

  public static func submitRequest(
    path: String, answers: [ReviewAnswerChoice], count: ReviewCountAnswer? = nil, credentials: ApiCredentials
  ) -> URLRequest? {
    guard !answers.isEmpty || count != nil, let segments = ReviewGrant.segments(of: path),
      var request = HubRoute.request(
        .pipelineAnalytics, segments: segments, method: "POST", credentials: credentials, timeout: timeout)
    else { return nil }
    var body: [String: Any] = [:]
    if !answers.isEmpty { body["answers"] = answers.map(wire) }
    if let count { body["count"] = wire(count) }
    guard let data = try? JSONSerialization.data(withJSONObject: body, options: [.sortedKeys]) else { return nil }
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = data
    return request
  }

  /// The two marks are there only when they are true: an older hub never sees them, it sends no labels to set them on.
  private static func wire(_ answer: ReviewAnswerChoice) -> [String: Any] {
    var entry: [String: Any] = ["boxId": answer.boxID, "answerId": answer.answerID]
    if answer.boxOff { entry["boxOff"] = true }
    if answer.untouched { entry["untouched"] = true }
    return entry
  }

  private static func wire(_ count: ReviewCountAnswer) -> [String: Any] {
    switch count {
    case .right: return ["right": true]
    case .wrong(let actual): return ["right": false, "actual": actual]
    }
  }

  // MARK: reading an answer

  /// The body of a 200, or why there is none. Pure: a caller with a transport of its own (the watch's hub client, which
  /// owns the credential) reads its answers through here, so both devices judge a status the same way.
  public static func body(of response: LiveGrant.Response) -> Swift.Result<Data, LoadFailure> {
    guard response.status == 200 else { return .failure(failure(response)) }
    return response.overCap ? .failure(.unavailable("too-large")) : .success(response.body)
  }

  /// A body that does not read as a usable set of version 1 is `unavailable("bad-body")`.
  public static func set(from result: Swift.Result<Data, LoadFailure>, reference: String) -> Swift.Result<ReviewSet, LoadFailure> {
    result.flatMap { body in
      ReviewSetDecoder.decode(body, reference: reference).map { .success($0) } ?? .failure(.unavailable("bad-body"))
    }
  }

  public static func frame(from result: Swift.Result<Data, LoadFailure>) -> Swift.Result<Data, LoadFailure> {
    result.flatMap { $0.isEmpty || $0.count > maxFrameBytes ? .failure(.unavailable("bad-body")) : .success($0) }
  }

  public static func outcome(from result: Swift.Result<Data, LoadFailure>) -> ReviewSendOutcome {
    switch result {
    case .success(let body): return parseResults(body).map { .results($0, count: parseCount(body)) } ?? .notSent
    case .failure(.unauthorized): return .credentialRefused
    case .failure(.gone), .failure(.refused): return .unavailable
    // Never sent again on its own; the panel says the answers were not saved and stays usable.
    case .failure(.rejected): return .refused
    case .failure(.unavailable): return .notSent
    }
  }

  private static func failure(_ response: LiveGrant.Response) -> LoadFailure {
    guard let status = response.status else { return .unavailable("network") }
    let refusal = HubRefusal.of(status: status, body: response.body)
    switch refusal {
    case .credential: return .unauthorized
    case .gone: return .gone
    case .failed(let status, let reason):
      // 403 / 409 say the camera is not reachable for this caller; 400 / 413 say this one request was not taken.
      if status == 403 || status == 409 { return .refused(reason ?? "refused") }
      if status == 400 || status == 413 { return .rejected(reason ?? "rejected") }
      return .unavailable(refusal.logReason)
    }
  }

  /// `maxBodyBytes` is the transport's to enforce: the transfer stops there, and the answer is `too-large`.
  private static func send(
    _ request: URLRequest?, path: String, maxBodyBytes: Int = ReviewSetDecoder.maxBodyBytes, credentials: ApiCredentials,
    transport: CameraControls.Transport, onCredentialRefused: CredentialRefusedHandler?,
    completion: @escaping (Swift.Result<Data, LoadFailure>) -> Void
  ) {
    guard let request else { return completion(.failure(.unavailable(HubRoute.unavailableReason(path: path, credentials: credentials)))) }
    transport.send(request, maxBodyBytes: maxBodyBytes) { response in
      if let status = response.status, status != 200 {
        HubRefusal.of(status: status, body: response.body).reportRefusal(token: credentials.token, to: onCredentialRefused)
      }
      completion(body(of: response))
    }
  }

  /// The set; a body that does not read as a usable set of version 1 is `unavailable("bad-body")`.
  public static func load(
    path: String, credentials: ApiCredentials, transport: CameraControls.Transport,
    onCredentialRefused: CredentialRefusedHandler? = nil, completion: @escaping (Swift.Result<ReviewSet, LoadFailure>) -> Void
  ) {
    send(
      setRequest(path: path, credentials: credentials), path: path, credentials: credentials, transport: transport,
      onCredentialRefused: onCredentialRefused
    ) { completion(set(from: $0, reference: path)) }
  }

  /// The frame's bytes, as sent: nothing is drawn on them.
  public static func loadFrame(
    path: String, credentials: ApiCredentials, transport: CameraControls.Transport,
    onCredentialRefused: CredentialRefusedHandler? = nil, completion: @escaping (Swift.Result<Data, LoadFailure>) -> Void
  ) {
    send(
      frameRequest(path: path, credentials: credentials), path: path, maxBodyBytes: maxFrameBytes, credentials: credentials,
      transport: transport, onCredentialRefused: onCredentialRefused
    ) { completion(frame(from: $0)) }
  }

  public static func submit(
    path: String, answers: [ReviewAnswerChoice], count: ReviewCountAnswer? = nil, credentials: ApiCredentials, transport: CameraControls.Transport,
    onCredentialRefused: CredentialRefusedHandler? = nil, completion: @escaping (ReviewSendOutcome) -> Void
  ) {
    send(
      submitRequest(path: path, answers: answers, count: count, credentials: credentials), path: path, credentials: credentials,
      transport: transport, onCredentialRefused: onCredentialRefused
    ) { completion(outcome(from: $0)) }
  }

  /// The per-box results of a POST answer; nil when the body is not one. An entry this build cannot read is left out
  /// (its box then counts as not answered by the hub), the others stand.
  public static func parseResults(_ body: Data) -> [ReviewResultEntry]? {
    guard body.count <= ReviewSetDecoder.maxBodyBytes,
      let root = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any], let list = root["results"] as? [Any]
    else { return nil }
    return list.compactMap { entry in
      guard let object = entry as? [String: Any], let box = text(object["boxId"]), let status = object["status"] as? String
      else { return nil }
      switch status {
      case "saved": return ReviewResultEntry(boxID: box, result: .saved)
      case "already": return ReviewResultEntry(boxID: box, result: .already(answered(object["answered"])))
      case "refused": return ReviewResultEntry(boxID: box, result: .refused(text: text(object["text"])))
      default: return nil
      }
    }
  }

  /// What a POST answer says about the count, when one was sent.
  static func parseCount(_ body: Data) -> ReviewCountResult? {
    ((try? JSONSerialization.jsonObject(with: body)) as? [String: Any]).flatMap { ReviewCountDecoder.result($0["count"]) }
  }

  private static func text(_ raw: Any?) -> String? {
    guard let value = (raw as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !value.isEmpty else { return nil }
    return String(value.prefix(200))
  }

  private static func answered(_ raw: Any?) -> ReviewAnswered? {
    guard let object = raw as? [String: Any], let id = text(object["answerId"]) else { return nil }
    return ReviewAnswered(answerID: id, text: text(object["text"]), boxOff: (object["boxOff"] as? Bool) ?? false)
  }
}
