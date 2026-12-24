import Foundation

/// Reads the content area of the notification on screen (planning#1502) and says what is to be drawn. It owns the
/// `NotificationContentLoad`: a read is begun, answered once, and an answer that reaches it after `replaced()` (or after a
/// newer `start`) is dropped and never drawn. The file the service extension kept when the push arrived comes first: with
/// one, the area is drawn at once and nothing is asked of the hub. Every failure, and a build that cannot draw the area, leaves the display at
/// `.none`: the notification stays title and text, with no box, no spinner and no reserved height.
///
/// One log line per outcome: the refusal word (`ContentRefusal.rawValue` or the reason it was not asked), the delivery
/// reference, the elapsed milliseconds, and for a drawn area where it came from and whether the height cap cut it. Never a title, a text, a host or
/// a name: the answer's own words are not read.
public final class ContentCoordinator {
  public enum Display: Equatable {
    /// Nothing to draw: no reference, a failure, or the notification was replaced.
    case none
    /// The read is in flight. Nothing is drawn and no height is held (the loading look is none).
    case loading
    case shown(NotificationContent)
  }

  public typealias Log = (String, [String: Any]) -> Void

  /// Where a drawn area came from.
  enum Source: String { case file, hub }

  /// Why a build that cannot draw the area never asks for it.
  static let unsupportedReason = "unsupported-os"

  private var load = NotificationContentLoad()
  private let transport: CameraControls.Transport
  private let cache: NotificationContentCache?
  private let log: Log
  private let now: () -> Date
  private let onMain: (@escaping () -> Void) -> Void
  private var delivery = ""
  private var startedAt = Date()
  private var source = Source.hub
  /// What the last report said: nil until the area is drawn, then the clipped flag it had.
  private var reportedClipped: Bool?

  /// The display changed (an answer arrived): the layout may have.
  public var onChange: (() -> Void)?

  public init(
    transport: CameraControls.Transport, cache: NotificationContentCache? = nil, log: @escaping Log, now: @escaping () -> Date = Date.init,
    onMain: @escaping (@escaping () -> Void) -> Void = { DispatchQueue.main.async(execute: $0) }
  ) {
    self.transport = transport
    self.cache = cache
    self.log = log
    self.now = now
    self.onMain = onMain
  }

  public var display: Display {
    switch load.phase {
    case .none, .refused: return .none
    case .loading: return .loading
    case .shown(let content): return .shown(content)
    }
  }

  /// A notification came up. `path` nil means the push carries no content (nothing is asked, nothing is logged);
  /// `supported` is false where the area cannot be drawn (below iOS 16): the same, with one line saying why. `slot` is the
  /// hub that sent it. A kept file is drawn before this returns (`onChange` included), with or without a credential.
  public func start(
    path: String?, slot: PushSlot, credentials: ApiCredentials?, supported: Bool, onCredentialRefused: CredentialRefusedHandler? = nil
  ) {
    reportedClipped = nil
    startedAt = now()
    source = .hub
    delivery = path.flatMap { NotificationContentClient.segments(of: $0)?[1] } ?? ""
    guard supported, let path else {
      load.replaced()
      if path != nil { logOutcome("content unavailable", reason: Self.unsupportedReason) }
      return
    }
    if let kept = cache?.read(slot: slot, path: path), let ticket = load.begin(reference: path, hasCredentials: true) {
      source = .file
      return finish(ticket, .success(kept))
    }
    guard let ticket = load.begin(reference: path, hasCredentials: credentials != nil), let credentials else {
      if case .refused(let reason) = load.phase { logOutcome("content unavailable", reason: reason.rawValue) }
      return
    }
    let readAt = startedAt
    NotificationContentClient.load(
      path: path, credentials: credentials, transport: transport, onCredentialRefused: onCredentialRefused,
      store: { [cache] in cache?.write($0, slot: slot, path: path, readAt: readAt) }
    ) { [weak self] result in
      self?.onMain { self?.finish(ticket, result) }
    }
  }

  /// The notification on screen was replaced or went away: a read in flight is stale and the area is released.
  public func replaced() {
    load.replaced()
    reportedClipped = nil
  }

  /// The host drew the area, and again after each measure (called by whoever measured it): the first call of a read is the
  /// shown outcome; a later one is logged only when the clipped flag changed (a text size change while open).
  public func drawn(clipped: Bool) {
    guard case .shown = load.phase, reportedClipped != clipped else { return }
    let first = reportedClipped == nil
    reportedClipped = clipped
    var fields: [String: Any] = ["delivery": delivery, "clipped": clipped, "ms": elapsedMs()]
    if first { fields["source"] = source.rawValue }
    log(first ? "content shown" : "content resized", fields)
  }

  private func finish(_ ticket: NotificationContentLoad.Ticket, _ result: Result<NotificationContent, ContentRefusal>) {
    guard load.finish(ticket, result) else { return }
    if case .failure(let reason) = result { logOutcome("content unavailable", reason: reason.rawValue) }
    onChange?()
  }

  private func logOutcome(_ message: String, reason: String) {
    log(message, ["reason": reason, "delivery": delivery, "ms": elapsedMs()])
  }

  private func elapsedMs() -> Int { max(0, Int((now().timeIntervalSince(startedAt) * 1000).rounded())) }
}
