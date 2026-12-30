import Foundation

/// The hub's 425 for an artifact it is still making (planning#1754): its body, `Retry-After` and `Date`. Every part may be
/// missing or unreadable; the answer means the same without it.
public struct MediaMaking: Equatable {
  public static let status = 425
  static let usualRetry: TimeInterval = 1

  /// After this moment, on the hub's clock, the hub gives the bytes or says that they will never come.
  public let giveUpAt: Date?
  /// The hub's clock when it answered: what `giveUpAt` is measured from, so a phone with a wrong clock waits as long as another.
  public let hubNow: Date?
  public let retryAfter: TimeInterval

  public init(body: Data, retryAfter: String?, date: String?) {
    let object = body.count <= 4096 ? (try? JSONSerialization.jsonObject(with: body)) as? [String: Any] : nil
    giveUpAt = MediaMaking.moment(object?["giveUpAtMs"])
    hubNow = date.flatMap(MediaMaking.httpDate)
    let seconds = retryAfter.flatMap { Int($0.trimmingCharacters(in: .whitespaces)) } ?? 0
    self.retryAfter = seconds > 0 ? TimeInterval(seconds) : MediaMaking.usualRetry
  }

  public init(response: HTTPURLResponse, body: Data) {
    self.init(
      body: body, retryAfter: response.value(forHTTPHeaderField: "Retry-After"), date: response.value(forHTTPHeaderField: "Date"))
  }

  private static func moment(_ raw: Any?) -> Date? {
    guard let number = raw as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
    let ms = number.doubleValue
    return ms.isFinite && ms > 0 ? Date(timeIntervalSince1970: ms / 1000) : nil
  }

  private static func httpDate(_ text: String) -> Date? {
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = TimeZone(identifier: "GMT")
    formatter.dateFormat = "EEE, dd MMM yyyy HH:mm:ss zzz"
    return formatter.date(from: text)
  }
}

/// What one request for a pending item came back with.
public enum PendingMediaAnswer: Equatable {
  case ready
  case making(MediaMaking)
  /// 404 or 410: it will never come.
  case gone
  /// The device credential was refused, or there is none.
  case refused
  /// `final`: asking again would answer the same. Otherwise the hub was away or busy.
  case failed(final: Bool)

  /// The meaning of a status that is not a 2xx, a 425 or a 401.
  public static func refusal(status: Int) -> PendingMediaAnswer {
    switch status {
    case 404, 410: return .gone
    case 408, 429: return .failed(final: false)
    default: return .failed(final: (400..<500).contains(status))
    }
  }

  init(error: Error) {
    switch error as? DownloadError {
    case .making(let making)?: self = .making(making)
    case .refused(.gone)?: self = .gone
    case .refused(.credential)?: self = .refused
    case .refused(.failed(let status, _))?: self = PendingMediaAnswer.refusal(status: status)
    case .timeout?, .network?, .cancelled?: self = .failed(final: false)
    case .notDownloadable?, .tooLarge?, .fileSystem?, nil: self = .failed(final: true)
    }
  }
}

public enum PendingMediaOutcome: String, Equatable {
  case ready, gone, refused, failed
  /// The hub's time for making it is over, or ours for waiting.
  case gaveUp = "gave-up"
  /// The view went away first.
  case closed
}

/// When a pending item is asked for again, and when to stop. Time is what passed on this device since the first request; the
/// phone's date is used only when the hub's answer has none, and never believed when it cannot be right.
public struct PendingMediaWait: Equatable {
  public enum Step: Equatable {
    case ask(after: TimeInterval)
    case end(PendingMediaOutcome)
  }

  /// How long to wait when nothing usable says until when.
  public static let blindLimit: TimeInterval = 60
  /// The longest wait, whatever the hub promises.
  public static let longestWait: TimeInterval = 300
  static let failurePause: TimeInterval = 2
  static let shortestPause: TimeInterval = 0.25
  /// Requests in a row that may fail before the hub ever said that it is making the item.
  static let triesWithoutPromise = 3

  /// When to stop; nil until the hub said that it is making the item.
  private var deadline: TimeInterval?
  private var failures = 0

  public init() {}

  public mutating func next(after answer: PendingMediaAnswer, elapsed: TimeInterval, now: Date) -> Step {
    switch answer {
    case .ready: return .end(.ready)
    case .gone: return .end(.gone)
    case .refused: return .end(.refused)
    case .failed(final: true): return .end(.failed)
    case .failed(final: false):
      failures += 1
      // Nobody said that it will never come, so this is never `gaveUp`.
      let over = deadline.map { elapsed >= $0 } ?? (failures >= PendingMediaWait.triesWithoutPromise)
      return over ? .end(.failed) : pause(PendingMediaWait.failurePause, elapsed: elapsed)
    case .making(let making):
      let limit = PendingMediaWait.limit(making, elapsed: elapsed, now: now)
      deadline = limit
      return elapsed >= limit ? .end(.gaveUp) : pause(making.retryAfter, elapsed: elapsed)
    }
  }

  /// The last request falls on the deadline: what was ready in the last moment is not missed.
  private func pause(_ wanted: TimeInterval, elapsed: TimeInterval) -> Step {
    let left = deadline.map { $0 - elapsed } ?? wanted
    return .ask(after: max(min(wanted, left), PendingMediaWait.shortestPause))
  }

  private static func limit(_ making: MediaMaking, elapsed: TimeInterval, now: Date) -> TimeInterval {
    guard let giveUpAt = making.giveUpAt else { return blindLimit }
    // The hub never says "still being made" after `giveUpAt`: a clock that is past it is wrong, whoever wrote it (a proxy may
    // put its own date on the answer), and so is a phone that is days before it.
    if let hubNow = making.hubNow {
      let left = giveUpAt.timeIntervalSince(hubNow)
      return left > 0 ? min(elapsed + left, longestWait) : blindLimit
    }
    let left = giveUpAt.timeIntervalSince(now)
    return left > 0 && left <= longestWait ? min(elapsed + left, longestWait) : blindLimit
  }
}

public struct PendingMediaReply<Value> {
  public let answer: PendingMediaAnswer
  public let value: Value
  /// The log word of a request that brought nothing. Never a URL.
  public let reason: String

  public init(answer: PendingMediaAnswer, value: Value, reason: String) {
    self.answer = answer
    self.value = value
    self.reason = reason
  }
}

/// Asks for one pending item until its wait ends, with one log line at the start and one at the end. It stops when it is closed
/// and when nobody holds it any more.
@MainActor
public final class PendingMediaRun<Value> {
  public struct Ports {
    public let ask: @MainActor () async -> PendingMediaReply<Value>
    public let pause: @MainActor (TimeInterval) async -> Void
    /// Seconds that only go forward.
    public let uptime: () -> TimeInterval
    public let now: () -> Date
    public let log: (String, [String: Any]) -> Void

    public init(
      ask: @escaping @MainActor () async -> PendingMediaReply<Value>,
      pause: @escaping @MainActor (TimeInterval) async -> Void = { try? await Task.sleep(nanoseconds: UInt64($0 * 1_000_000_000)) },
      uptime: @escaping () -> TimeInterval = { ProcessInfo.processInfo.systemUptime }, now: @escaping () -> Date = Date.init,
      log: @escaping (String, [String: Any]) -> Void
    ) {
      self.ask = ask
      self.pause = pause
      self.uptime = uptime
      self.now = now
      self.log = log
    }
  }

  private let kind: MediaItem.Kind
  private let ports: Ports
  private var wait = PendingMediaWait()
  private var startedAt: TimeInterval = 0
  private var tries = 0
  private var task: Task<Void, Never>?
  private var ended: (@MainActor (PendingMediaOutcome, Value) -> Void)?

  public init(kind: MediaItem.Kind, ports: Ports) {
    self.kind = kind
    self.ports = ports
  }

  /// `ended` is called once, with the answer that ended it; never after `close`.
  public func start(ended: @escaping @MainActor (PendingMediaOutcome, Value) -> Void) {
    guard task == nil else { return }
    self.ended = ended
    startedAt = ports.uptime()
    ports.log("pending media started", ["kind": kind.rawValue])
    let pause = ports.pause
    task = Task { @MainActor [weak self] in
      while let seconds = await self?.turn() { await pause(seconds) }
    }
  }

  /// The view went away. The line is written before this returns: the process may be suspended right after.
  public func close() {
    guard ended != nil else { return }
    ended = nil
    task?.cancel()
    logEnd(.closed)
  }

  /// One request; the seconds to the next one, nil when there is none.
  private func turn() async -> TimeInterval? {
    guard ended != nil else { return nil }
    tries += 1
    let reply = await ports.ask()
    guard let ended else { return nil }
    switch wait.next(after: reply.answer, elapsed: ports.uptime() - startedAt, now: ports.now()) {
    case .ask(let seconds): return seconds
    case .end(let outcome):
      self.ended = nil
      logEnd(outcome, reason: outcome == .failed || outcome == .refused ? reply.reason : nil)
      ended(outcome, reply.value)
      return nil
    }
  }

  private func logEnd(_ outcome: PendingMediaOutcome, reason: String? = nil) {
    var fields: [String: Any] = [
      "kind": kind.rawValue, "outcome": outcome.rawValue, "tries": tries, "ms": Int(((ports.uptime() - startedAt) * 1000).rounded()),
    ]
    if let reason { fields["reason"] = reason }
    ports.log("pending media ended", fields)
  }
}

/// What the end of a wait does to the strip.
public enum PendingMediaEnd: Equatable {
  /// The item came: the strip with its tile as any other.
  case arrived(MediaTileModel)
  /// It will never come: the strip without its tile.
  case dropped(MediaTileModel)
  /// It will never come and there is nothing else to show: the tile stays, to say so.
  case gone
  /// It could not be fetched; a tap asks again.
  case failed
  case closed
}

/// The strip and the pane around an item that is not there yet.
extension MediaTileModel {
  /// The tiles that are asked for until they come, from the moment the notification opens.
  public var pendingTiles: [MediaTile] { tiles.filter { $0.item?.pending == true } }

  /// The item came: its tile is what it would have been from the start, in the place it has. The picture the hub was still
  /// making takes the place of the still, which becomes one of the other pictures.
  public func arrived(_ id: String) -> MediaTileModel {
    guard let tile = tile(id: id), let item = tile.item, item.pending else { return self }
    let still = tile.takesStillPlace ? tiles.first { $0.kind == .still }?.id : nil
    return MediaTileModel(
      tiles: tiles.map { other in
        if other.id == id {
          return MediaTile(
            id: id, kind: tile.takesStillPlace ? .still : tile.kind, item: item.ready, posterID: tile.posterID, name: tile.name)
        }
        guard let still, still != id else { return other }
        return MediaTile(
          id: other.id, kind: other.id == still ? .otherStill : other.kind, item: other.item,
          posterID: other.posterID == still ? id : other.posterID, name: other.name, takesStillPlace: other.takesStillPlace)
      })
  }

  /// The item will never come: the strip without its tile. nil when nothing else can be put in the pane, because a live view
  /// never starts on its own and the review is never the only tile: then the tile stays, to say so.
  public func losing(_ id: String) -> MediaTileModel? {
    let rest = tiles.filter { $0.id != id }
    guard rest.contains(where: { $0.kind != .live && $0.kind != .review }) else { return nil }
    return MediaTileModel(
      tiles: rest.map { other in
        guard other.posterID == id else { return other }
        return MediaTile(
          id: other.id, kind: other.kind, item: other.item, posterID: nil, name: other.name, takesStillPlace: other.takesStillPlace)
      })
  }

  public func ending(_ id: String, _ outcome: PendingMediaOutcome) -> PendingMediaEnd {
    switch outcome {
    case .ready: return .arrived(arrived(id))
    case .gone, .gaveUp: return losing(id).map(PendingMediaEnd.dropped) ?? .gone
    case .refused, .failed: return .failed
    case .closed: return .closed
    }
  }

  /// The strip once no camera was found: what came and what was given up meanwhile stays as it is.
  public func withoutLive() -> MediaTileModel { MediaTileModel(tiles: tiles.filter { $0.kind != .live }) }

  /// Whether the item that just came is shown by itself. `picked`: the person tapped a tile, and what they chose stays. It only
  /// takes the place of a picture: a live view, a clip or a review the notification opened on keeps the pane.
  public func arrivalTakesPane(_ id: String, selected: String?, picked: Bool) -> Bool {
    guard !picked, id != selected, let kind = tile(id: id)?.kind, kind == .gif || kind == .still else { return false }
    guard let current = selected.flatMap({ tile(id: $0) })?.kind else { return true }
    return current == .still || current == .otherStill
  }
}
