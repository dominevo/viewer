import Foundation

/// The linked-device chips of a delivery, read by the service extension (`GET controls/<dlv>`, read-only: no pass
/// is minted) so the expanded notification opens with them drawn at their real height (planning#1438). The answer is
/// kept as a small JSON file in the App Group media-cache folder, so the media prune clears it. Nothing here is a
/// credential: the extension's own device credential makes the GET, and no token is stored or logged.
public enum ControlsPreview {
  /// What a GET answered, as the extension acts on it.
  public enum Outcome: Equatable {
    case preview(CameraControls.Preview)
    /// 404 `unknown` / `expired`: the delivery is gone.
    case gone
    /// A hub without the endpoint (404 / 405 with no JSON reason): there is simply no prefetch.
    case unsupported
    /// Any other refusal: the status and the hub's reason word, when it sent one.
    case refused(status: Int, reason: String?)
    case network
    case badBody
  }

  public static let timeout: TimeInterval = 4

  public static func request(path: String, credentials: ApiCredentials) -> URLRequest? {
    ControlsGrant.segments(of: path).flatMap {
      HubRoute.request(.pipelineAnalytics, segments: $0, method: "GET", credentials: credentials, timeout: timeout)
    }
  }

  public static func outcome(for response: LiveGrant.Response) -> Outcome {
    guard let status = response.status else { return .network }
    if status == 200 { return CameraControls.parsePreview(response.body).map(Outcome.preview) ?? .badBody }
    let reason = reasonWord(response.body)
    if status == 404 || status == 405 {
      guard let reason else { return .unsupported }
      return reason == "unknown" || reason == "expired" ? .gone : .refused(status: status, reason: reason)
    }
    return .refused(status: status, reason: reason)
  }

  /// A short lowercase word only: nothing else the hub wrote reaches a log.
  private static func reasonWord(_ body: Data) -> String? {
    guard !body.isEmpty, body.count <= 4096,
      let object = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any],
      let word = (object["reason"] as? String) ?? (object["error"] as? String),
      !word.isEmpty, word.count <= 40, word.allSatisfy({ $0.isLetter || $0 == "-" })
    else { return nil }
    return word.lowercased()
  }

  /// Why the service extension did or did not ask, decided before any call is made.
  public enum Budget {
    public static let extensionBudget: TimeInterval = 30
    /// Below this much left, nothing new is started.
    public static let reserve: TimeInterval = 8
    /// After the still, the banner waits for a read still running at most this long.
    public static let joinGrace: TimeInterval = 1

    public enum Decision: Equatable {
      case run
      case skip(reason: String)
    }

    public static func decide(controlsPath: String?, hasCredentials: Bool, elapsed: TimeInterval) -> Decision {
      guard let controlsPath, ControlsGrant.segments(of: controlsPath) != nil else {
        return .skip(reason: "no-controls-reference")
      }
      guard hasCredentials else { return .skip(reason: "no-credentials") }
      guard elapsed + ControlsPreview.timeout + reserve <= extensionBudget else { return .skip(reason: "no-time-left") }
      return .run
    }

    /// How long the delivery waits for a read that has not finished when the still is done: never past the read's own
    /// bound, never more than the grace, nothing when the extension is short of time.
    public static func joinWait(readElapsed: TimeInterval, extensionElapsed: TimeInterval) -> TimeInterval {
      guard extensionElapsed + joinGrace + reserve <= extensionBudget else { return 0 }
      return max(0, min(ControlsPreview.timeout - readElapsed, joinGrace))
    }
  }

  /// One GET, stored on a 200. `completion` runs exactly once, with `timeout` when `bound` passes first (a request
  /// still in flight then ends on its own and may still store).
  public static func fetch(
    path: String, credentials: ApiCredentials, transport: CameraControls.Transport, cache: ControlsPreviewCache?,
    bound: TimeInterval = ControlsPreview.timeout, completion: @escaping (Result) -> Void
  ) {
    guard let ref = ControlsGrant.segments(of: path)?[1], let request = request(path: path, credentials: credentials)
    else { return completion(.skipped(reason: "bad-request")) }
    let once = Once(completion)
    DispatchQueue.global().asyncAfter(deadline: .now() + bound) { once.fire(.skipped(reason: "timeout")) }
    transport.send(request) { response in
      switch outcome(for: response) {
      case .preview(let preview):
        cache?.write(preview, ref: ref)
        once.fire(.stored(entries: preview.entries.count))
      case .gone: once.fire(.skipped(reason: "gone"))
      case .unsupported: once.fire(.skipped(reason: "unsupported-hub"))
      case .refused(let status, let reason): once.fire(.skipped(reason: "refused-\(status)-\(reason ?? "none")"))
      case .network: once.fire(.skipped(reason: "network"))
      case .badBody: once.fire(.skipped(reason: "bad-body"))
      }
    }
  }

  /// The fresh list the expanded notification takes (and every re-list): the same GET, the device credential as the
  /// bearer. 401 and 403 are the credential (a 401 is reported to `onCredentialRefused`, once, no retry); any other
  /// refusal, an old hub or a network failure is "not now".
  public static func list(
    path: String, credentials: ApiCredentials, transport: CameraControls.Transport,
    onCredentialRefused: CredentialRefusedHandler? = nil,
    completion: @escaping (Swift.Result<CameraControls.Preview, CameraControls.Failure>) -> Void
  ) {
    guard let request = request(path: path, credentials: credentials) else { return completion(.failure(.unavailable)) }
    transport.send(request) { response in
      switch outcome(for: response) {
      case .preview(let preview): completion(.success(preview))
      case .refused(let status, _) where status == 401 || status == 403:
        HubRefusal.of(status: status, body: response.body).reportRefusal(token: credentials.token, to: onCredentialRefused)
        completion(.failure(.unauthorized))
      default: completion(.failure(.unavailable))
      }
    }
  }

  public enum Result: Equatable {
    case stored(entries: Int)
    case skipped(reason: String)
  }

  private final class Once {
    private let lock = NSLock()
    private var completion: ((Result) -> Void)?
    init(_ completion: @escaping (Result) -> Void) { self.completion = completion }
    func fire(_ result: Result) {
      lock.lock()
      let call = completion
      completion = nil
      lock.unlock()
      call?(result)
    }
  }
}

/// What the expanded notification may draw at open.
public enum ControlsCacheDecision: Equatable {
  case draw
  case miss(reason: String)

  /// A stored list older than this is not worth showing even as a stand-in.
  public static let maxListAge: TimeInterval = 600

  public static func evaluate(listedAt: Date?, entries: Int?, now: Date) -> ControlsCacheDecision {
    guard let listedAt, let entries else { return .miss(reason: "no-list") }
    guard entries > 0 else { return .miss(reason: "empty-list") }
    guard now.timeIntervalSince(listedAt) <= maxListAge, listedAt <= now.addingTimeInterval(60) else {
      return .miss(reason: "list-too-old")
    }
    return .draw
  }
}

/// A chip drawn from the cache is a picture of the past: no tap until a fresh list has answered.
public enum ControlsTapGate {
  public static func allows(freshListAnswered: Bool) -> Bool { freshListAnswered }
}

/// The preview of one delivery, a small JSON file in the App Group media-cache folder.
public struct ControlsPreviewCache {
  private let directory: URL

  public init(directory: URL) { self.directory = directory }

  public init?(appGroup: String?) {
    guard let appGroup, let base = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup)
    else { return nil }
    self.init(directory: base.appendingPathComponent(MediaCache.relativeDirectory, isDirectory: true))
  }

  private struct Stored: Codable {
    let deviceID: Int
    let listedAt: Date
    let entries: [CameraControls.Entry]
  }

  /// `controls-<hash of the reference>.json`: a name the media prune treats like any cached file.
  public static func fileName(ref: String) -> String { "controls-\(MediaCache.key(for: ref)).json" }

  public func write(_ preview: CameraControls.Preview, ref: String) {
    let encoder = JSONEncoder()
    encoder.dateEncodingStrategy = .secondsSince1970
    guard let data = try? encoder.encode(Stored(deviceID: preview.deviceID, listedAt: preview.listedAt, entries: preview.entries))
    else { return }
    try? FileManager.default.createDirectory(
      at: directory, withIntermediateDirectories: true,
      attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
    try? data.write(to: directory.appendingPathComponent(Self.fileName(ref: ref)), options: .atomic)
  }

  /// The stored preview when it is still worth drawing, else why not.
  public func read(ref: String, now: Date = Date()) -> (preview: CameraControls.Preview?, decision: ControlsCacheDecision) {
    let decoder = JSONDecoder()
    decoder.dateDecodingStrategy = .secondsSince1970
    let stored = (try? Data(contentsOf: directory.appendingPathComponent(Self.fileName(ref: ref))))
      .flatMap { try? decoder.decode(Stored.self, from: $0) }
    let decision = ControlsCacheDecision.evaluate(listedAt: stored?.listedAt, entries: stored?.entries.count, now: now)
    guard decision == .draw, let stored else { return (nil, decision) }
    return (CameraControls.Preview(deviceID: stored.deviceID, entries: stored.entries, listedAt: stored.listedAt), decision)
  }
}
