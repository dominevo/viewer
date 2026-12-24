import Foundation

/// The linked-device chips of a delivery, read by the service extension (`GET controls/<dlv>`, read-only: no pass
/// is minted) so the expanded notification opens with them drawn at their real height (planning#1438). The answer is
/// kept, state-free, as a small JSON file per list version in the App Group media-cache folder. Nothing here is a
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
    /// After the still, the banner waits at most this long for the reads still running, all of them together (`DeliveryGrace`).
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

  /// The list of a delivery, once per version: a version already cached means no GET at all; otherwise one GET, stored
  /// under the version the ANSWER names (it wins over the push's), never when the answer names none. `completion` runs
  /// exactly once, with `timeout` when `bound` passes first (a request still in flight then ends on its own and may
  /// still store).
  public static func fetch(
    path: String, version: String? = nil, deviceID: Int? = nil, credentials: ApiCredentials, transport: CameraControls.Transport,
    cache: ControlsPreviewCache?, bound: TimeInterval = ControlsPreview.timeout, completion: @escaping (Result) -> Void
  ) {
    if let version, let deviceID, cache?.touch(deviceID: deviceID, version: version) == true { return completion(.cached) }
    guard let request = request(path: path, credentials: credentials) else { return completion(.skipped(reason: "bad-request")) }
    let once = Once(completion)
    DispatchQueue.global().asyncAfter(deadline: .now() + bound) { once.fire(.skipped(reason: "timeout")) }
    transport.send(request) { response in
      switch outcome(for: response) {
      case .preview(let preview):
        guard preview.version != nil else { return once.fire(.skipped(reason: "unversioned")) }
        cache?.write(preview, readAt: credentials.loadedAt)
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
    /// The push's version was already in the cache: nothing was asked of the hub.
    case cached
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

/// Whether the row ever showed chips in this open (from the cache or from a successful GET): a failed list keeps them
/// if so, and clears them only when nothing was ever drawn.
public struct ControlsDrawnRecord: Equatable {
  public private(set) var anythingDrawn = false
  public init() {}
  public mutating func drew() { anythingDrawn = true }
  /// True when the chips must be cleared because this list failed.
  public var clearsChipsOnFailedList: Bool { !anythingDrawn }
}

/// What a chip may do before the hub's own state for it has arrived. A cached list is state-free, so a device chip
/// (its run depends on the current state: toggle, slider, picker) waits for the GET; a plain action does not.
public enum ControlsTapPolicy {
  public static func isTappable(chip: ControlChip, stateKnown: Bool) -> Bool {
    chip.family == "action" || stateKnown
  }
}

/// Whether a list the hub just answered replaces what the cache holds. The hub's version does not move when only a
/// toggle's direction changes (`climate.off` becomes `climate.mode`), so an equal version is not an equal list: the
/// answer is stored again whenever its state-free form differs from the stored one, and only then (a poll that moved
/// nothing but temperatures or state writes no file).
public enum ControlsCacheStore {
  public static func shouldStore(
    _ answer: CameraControls.Preview, storedVersion: String?, storedEntries: [CameraControls.Entry]?
  ) -> Bool {
    guard let version = answer.version else { return false }
    return version != storedVersion || answer.stateFree.entries != storedEntries
  }
}

/// What the cache holds of the notification on screen, and the only way its fresh lists reach it.
public struct KeptControls {
  private var version: String?
  private var entries: [CameraControls.Entry]?
  public init() {}

  /// The row was drawn from the kept list.
  public mutating func drew(_ preview: CameraControls.Preview) {
    version = preview.version
    entries = preview.stateFree.entries
  }

  /// Keeps a list the hub answered to a read made with `credentials`, when it differs from the kept one.
  public mutating func keep(_ preview: CameraControls.Preview, readWith credentials: ApiCredentials, in cache: ControlsPreviewCache?) {
    guard ControlsCacheStore.shouldStore(preview, storedVersion: version, storedEntries: entries) else { return }
    cache?.write(preview, readAt: credentials.loadedAt)
    drew(preview)
  }
}

/// The state-free lists of the App Group media-cache folder, one small JSON file per (camera, list version): a version
/// names one content for one camera, so there is no expiry; the set is bounded by least recently used (modification time, touched on read).
public struct ControlsPreviewCache {
  /// More lists than this and the least recently used go.
  public static let maxLists = 64
  private static let prefix = "controls-"
  private let directory: URL

  public init(directory: URL) { self.directory = directory }

  public init?(appGroup: String?) {
    guard let appGroup, let base = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup)
    else { return nil }
    self.init(directory: base.appendingPathComponent(MediaCache.relativeDirectory, isDirectory: true))
  }

  /// The shape of a stored list. A file written by an earlier shape has no marker: it is a miss, deleted on sight and
  /// refetched, never read as a list (entries stored before `guarded` existed would all read as guarded).
  private static let format = 2

  private struct Stored: Codable {
    let format: Int
    let deviceID: Int
    let listedAt: Date
    let entries: [CameraControls.Entry]
  }

  /// `controls-<hash of camera and version>.json`: a name the media prune treats like any cached file.
  public static func fileName(deviceID: Int, version: String) -> String {
    "\(prefix)\(MediaCache.key(for: "\(deviceID):\(version)")).json"
  }

  private func url(deviceID: Int, version: String) -> URL {
    directory.appendingPathComponent(Self.fileName(deviceID: deviceID, version: version))
  }

  /// Stores the list read with a credential loaded at `readAt`, under its own version, state-free. A list without a version is not
  /// stored, nor one read before the last purge of any slot: it may be the purged one's.
  public func write(_ preview: CameraControls.Preview, readAt: Date) {
    guard let version = preview.version, ControlsGrant.isVersion(version) else { return }
    let list = preview.stateFree
    let encoder = JSONEncoder()
    encoder.dateEncodingStrategy = .secondsSince1970
    guard let data = try? encoder.encode(Stored(format: Self.format, deviceID: list.deviceID, listedAt: list.listedAt, entries: list.entries))
    else { return }
    SlotCaches.writeMediaCache(directory, purgeOf: nil, readAt: readAt) {
      try? FileManager.default.createDirectory(
        at: directory, withIntermediateDirectories: true,
        attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
      try? data.write(to: url(deviceID: list.deviceID, version: version), options: .atomic)
      evict()
    }
  }

  /// The cached list of a camera's version, marked as just used; nil when absent, unreadable, empty or stored for
  /// another camera.
  public func read(deviceID: Int, version: String) -> CameraControls.Preview? {
    guard let stored = load(deviceID: deviceID, version: version), !stored.entries.isEmpty else { return nil }
    markUsed(deviceID: deviceID, version: version)
    return CameraControls.Preview(deviceID: stored.deviceID, entries: stored.entries, listedAt: stored.listedAt, version: version)
  }

  /// How many chips the cache holds for a camera's version (0 = known empty), nil when not cached or unreadable.
  /// Does not mark the file used.
  public func entryCount(deviceID: Int, version: String) -> Int? {
    load(deviceID: deviceID, version: version)?.entries.count
  }

  /// The stored list of this camera and version in the current shape. A file of an earlier shape (or unreadable) is removed:
  /// the caller sees a miss and fetches.
  private func load(deviceID: Int, version: String) -> Stored? {
    guard ControlsGrant.isVersion(version) else { return nil }
    let file = url(deviceID: deviceID, version: version)
    guard let data = try? Data(contentsOf: file) else { return nil }
    let decoder = JSONDecoder()
    decoder.dateDecodingStrategy = .secondsSince1970
    guard let stored = try? decoder.decode(Stored.self, from: data), stored.format == Self.format else {
      try? FileManager.default.removeItem(at: file)
      return nil
    }
    return stored.deviceID == deviceID ? stored : nil
  }

  /// Whether the version is cached (and so needs no GET); marks it used.
  public func touch(deviceID: Int, version: String) -> Bool { read(deviceID: deviceID, version: version) != nil }

  private func markUsed(deviceID: Int, version: String) {
    try? FileManager.default.setAttributes(
      [.modificationDate: Date()], ofItemAtPath: url(deviceID: deviceID, version: version).path)
  }

  private func evict() {
    let keys: [URLResourceKey] = [.contentModificationDateKey]
    guard let files = try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: keys) else { return }
    let lists = files.filter { $0.lastPathComponent.hasPrefix(Self.prefix) && $0.pathExtension == "json" }
    guard lists.count > Self.maxLists else { return }
    let oldestFirst = lists.map { file in
      (file, (try? file.resourceValues(forKeys: Set(keys)).contentModificationDate) ?? .distantPast)
    }.sorted { $0.1 < $1.1 }
    for (file, _) in oldestFirst.prefix(lists.count - Self.maxLists) { try? FileManager.default.removeItem(at: file) }
  }
}
