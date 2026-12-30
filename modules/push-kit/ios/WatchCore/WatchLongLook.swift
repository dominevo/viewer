import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The pure half of the watch's notification long look (planning#1242). The tile model, its order, the default pick,
/// the one-tile rule and the labels are the phone's own (`MediaTileModel`, `MediaHandOver`, `MediaText` in the shared
/// core): this file adds only what is the watch's own, the lazy-fetch policy, the per-tile states, the scene state
/// and the pager step. No network, no UI.

/// What one tile of the strip shows.
public enum WatchTileState: Equatable {
  /// Nothing requested yet; the poster (or the empty frame) shows.
  case idle
  case loading
  case ready
  /// The hub answered with an error: a tap fetches it again.
  case failed
  /// No hub address answered: a tap fetches it again.
  case unreachable
  /// 404 / 410 on the item: never fetched again.
  case gone
  /// A kind this build does not play on the wrist (it plays on the iPhone); nothing is ever requested for it.
  case disabled
  /// The watch holds no credential, or the hub revoked it.
  case notPaired
}

/// Which GIF frames to decode and at what size.
public struct WatchGifPlan: Equatable {
  public let frameIndices: [Int]
  public let maxPixelSize: Int
  public let frameBytes: Int
  public var decodedBytes: Int { frameBytes * frameIndices.count }
}

public enum WatchTilePolicy {
  /// The kinds this build shows: stills, fetched when the long look opens, live, which waits for a tap, and GIF,
  /// fetched on its first selection. Clip and audio arrive in later phases; until then they stay in the strip, dimmed,
  /// and nothing is requested for them.
  public static func isShownOnWatch(_ kind: MediaTileKind) -> Bool {
    kind == .still || kind == .otherStill || kind == .live || kind == .gif
  }

  /// A tile fetched the first time it is selected, never at open: a swipe past it costs nothing.
  public static func fetchesOnSelection(_ kind: MediaTileKind) -> Bool { kind == .gif }

  /// Whether a tile in this state starts its fetch when it is selected (or tapped): a GIF nobody has asked for yet. A
  /// failed one is NOT started again by a swipe back; only a tap retries it (`startsOnTap`).
  public static func startsOnSelection(_ kind: MediaTileKind, state: WatchTileState) -> Bool {
    fetchesOnSelection(kind) && state == .idle
  }

  /// A tap fetches a tile that failed, and a GIF that was never fetched.
  public static func startsOnTap(_ kind: MediaTileKind, state: WatchTileState) -> Bool {
    retries(state) || startsOnSelection(kind, state: state)
  }

  /// Decoded bytes the watch holds for one animation, all frames together. The long look shares the watch's small
  /// memory limit with the response body and the published copy, so the frames get a modest share.
  public static let gifWatchByteBudget = 8 * 1024 * 1024
  /// The longest side of a GIF frame, as the pane's still: twice the widest screen.
  public static let gifFrameMaxPixels = 420
  public static let gifMaxFrames = 30

  /// The frames to decode for an animation, or nil when it is shown as frame 0 only: a single frame is a still, and
  /// the budget must hold at least two. Frames are spread evenly over the clip and thinned until they fit.
  public static func gifFramePlan(
    frameCount: Int, width: Int, height: Int, budget: Int = gifWatchByteBudget
  ) -> WatchGifPlan? {
    guard frameCount > 1, width > 0, height > 0 else { return nil }
    let longest = max(width, height)
    let scale = min(Double(gifFrameMaxPixels) / Double(longest), 1)
    let frameBytes = max(Int((Double(width) * scale).rounded(.up) * (Double(height) * scale).rounded(.up) * 4), 1)
    let kept = min(frameCount, gifMaxFrames, budget / frameBytes)
    guard kept > 1 else { return nil }
    return WatchGifPlan(
      frameIndices: (0..<kept).map { $0 * frameCount / kept }, maxPixelSize: min(longest, gifFrameMaxPixels),
      frameBytes: frameBytes)
  }

  /// The tile a freshly opened long look fetches at once because it is selected from the start, or nil. A GIF that is
  /// the default (or the only) tile never gets a pager selection change, so the open itself starts it.
  public static func selectedAtOpenFetch(_ model: MediaTileModel) -> String? {
    guard let id = model.defaultID, let tile = model.tile(id: id), fetchesOnSelection(tile.kind), tile.item?.pending != true
    else { return nil }
    return id
  }

  /// A tile that is fetched when the long look opens (the lazy kinds wait for their first selection; live waits for a
  /// tap, so a swipe across it, or a grid, never wakes a camera).
  public static func fetchesAtOpen(_ kind: MediaTileKind) -> Bool { kind == .still || kind == .otherStill }

  /// Whether the hub resizes this kind on request (`?w=`): the bytes that arrive are then not the original's.
  public static func isResizedByHub(_ kind: MediaTileKind) -> Bool {
    switch kind {
    case .still, .otherStill, .gif: return true
    case .clip, .audio, .live, .review: return false
    }
  }

  /// A tile whose payload hint says it is over the byte cap of what the watch would receive. Only a kind the hub
  /// sends unresized is judged: a resized still or GIF arrives far under the original's size. Unknown size: not over.
  public static func exceedsCap(_ tile: MediaTile) -> Bool {
    guard let item = tile.item, let bytes = item.bytes, !isResizedByHub(tile.kind) else { return false }
    return bytes > item.byteCap
  }

  /// A tile that is fetched when the long look opens, given what the payload said about it. One the hub is still making is
  /// asked for on its own (`PendingMediaRun`).
  public static func fetchesAtOpen(_ tile: MediaTile) -> Bool {
    fetchesAtOpen(tile.kind) && !exceedsCap(tile) && tile.item?.pending != true
  }

  public static func initialState(for kind: MediaTileKind) -> WatchTileState {
    isShownOnWatch(kind) ? .idle : .disabled
  }

  public static func initialState(for tile: MediaTile) -> WatchTileState {
    if tile.item?.pending == true { return .loading }
    return exceedsCap(tile) ? .disabled : initialState(for: tile.kind)
  }

  /// The width a tile is first fetched at: the default still is the pane; any other still is a strip thumbnail until it
  /// is selected. nil for a kind with no `?w=`.
  public static func openWidth(for kind: MediaTileKind) -> Int? {
    switch kind {
    case .still, .gif: return WatchHubWire.StillWidth.pane
    case .otherStill: return WatchHubWire.StillWidth.thumbnail
    default: return nil
    }
  }

  /// Only a tap on a tile that failed fetches it again; a gone tile never does.
  public static func retries(_ state: WatchTileState) -> Bool { state == .failed || state == .unreachable }

  /// The state a hub answer leaves a tile in. A 401 never reaches here: the hub client turns it into `.notPaired`.
  public static func state(forStatus status: Int) -> WatchTileState {
    switch status {
    case 200..<300: return .ready
    case 404, 410: return .gone
    // 400 `invalid-width` included: the widths are constants, so it is a build fault, not something to try again.
    default: return .failed
    }
  }

  /// The corner badge of a tile, or nil: a still carries none.
  public static func badge(for kind: MediaTileKind) -> MediaText.Label? {
    switch kind {
    case .live: return .live
    case .gif: return .gif
    case .clip: return .clip
    case .audio: return .audio
    case .still, .otherStill, .review: return nil
    }
  }
}

/// What the whole scene says, on top of its tiles.
public enum WatchSceneState: Equatable {
  case normal
  case notPaired
  case homeUnreachable
  /// Every item the watch could fetch is gone: the delivery itself is.
  case noLongerAvailable
}

public enum WatchLongLook {
  public static func scene(tiles: [MediaTile], states: [String: WatchTileState]) -> WatchSceneState {
    let fetched = tiles.filter { WatchTilePolicy.fetchesAtOpen($0) }.map { states[$0.id] ?? .idle }
    guard !fetched.isEmpty else { return .normal }
    if fetched.contains(.notPaired) { return .notPaired }
    if fetched.allSatisfy({ $0 == .gone }) { return .noLongerAvailable }
    if fetched.allSatisfy({ $0 == .unreachable }) { return .homeUnreachable }
    return .normal
  }

  /// The tile `delta` pages away in strip order, clamped at both ends. nil when there is no tile.
  public static func step(from id: String?, in model: MediaTileModel, by delta: Int) -> String? {
    guard !model.tiles.isEmpty else { return nil }
    let index = model.tiles.firstIndex { $0.id == id } ?? 0
    return model.tiles[min(max(index + delta, 0), model.tiles.count - 1)].id
  }

  /// The tile model of a forwarded notification: the same list the phone's strip is built from, and live only when the
  /// payload carried a live grant.
  public static func model(userInfo: [AnyHashable: Any]) -> MediaTileModel {
    MediaTileModel.build(
      items: MediaHandOver.items(fromUserInfo: userInfo),
      hasLive: userInfo[PushKitUserInfo.liveGrantPath] != nil)
  }

  /// Where the camera of a long look comes from.
  public enum CameraSource: Equatable {
    /// The sealed `deviceId`: trusted as a camera unless the device list positively says it is something else.
    case sealed(Int)
    /// No usable sealed id, but a live grant: the exchange answer (`live/<dlv>`) names the camera (`deviceId`).
    case exchange(path: String)
    /// Neither: there is no camera, and a Live tile would do nothing.
    case none
  }

  /// The camera the linked-device rows and the live session are built for. The sealed `deviceId` is used when present;
  /// the device list (`kindOf`, nil for an id it does not know or an empty or stale list) can only veto it, by saying
  /// the id is a lock, a sensor or anything but a camera. A trimmed push carries no `deviceId`, so the live grant's
  /// exchange answer is asked instead. The watch opens its own live session on this camera with its own credential,
  /// never with the phone's grant.
  public static func cameraSource(userInfo: [AnyHashable: Any], delivery: DeliveryFacts, kindOf: (Int) -> String?)
    -> CameraSource
  {
    if let id = delivery.deviceId, id > 0, kindOf(id) ?? "camera" == "camera" { return .sealed(id) }
    if let path = userInfo[PushKitUserInfo.liveGrantPath] as? String, LiveGrant.segments(of: path) != nil {
      return .exchange(path: path)
    }
    return .none
  }

  /// The send time and lifetime the payload carried, as `isMissed` takes them: absent keys leave both nil.
  public static func isMissed(facts: DeliveryFacts, now: Date) -> Bool {
    isMissed(sentAt: facts.sentAt, ttlSeconds: facts.ttlSeconds, now: now)
  }

  /// The watch's clock and the hub's can differ: a notification is missed only this much past its time to live.
  public static let clockSkewToleranceSeconds: Double = 60

  /// A notification past its time to live (plus the skew tolerance) is "missed". Without both facts it is not.
  public static func isMissed(sentAt: Date?, ttlSeconds: Double?, now: Date) -> Bool {
    guard let sentAt, let ttlSeconds, ttlSeconds > 0 else { return false }
    return now.timeIntervalSince(sentAt) > ttlSeconds + clockSkewToleranceSeconds
  }

  /// Buttons that answer the event (a rule button) make no sense once it is missed; media and the rest stay.
  public static func keepsAction(_ type: ActionType, missed: Bool) -> Bool {
    !(missed && type == .rule)
  }

  /// The identifiers of the buttons a missed notification drops. The alarm's own stay: the hub decides whether a code still
  /// counts, and an expired one is said (planning#1550).
  public static func droppedActionIdentifiers(userInfo: [AnyHashable: Any], missed: Bool) -> Set<String> {
    Set(ButtonRecord.decode(userInfo: userInfo).filter { !$0.isAlarm && !keepsAction($0.action.type, missed: missed) }.map(\.identifier))
  }

  /// Seconds since the notification, as the short "camera · age" suffix.
  public static func ageText(seconds: Double, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    let italian = preferredLanguages.first.map { $0.lowercased().hasPrefix("it") } ?? false
    let minutes = Int(max(seconds, 0) / 60)
    switch minutes {
    case 0: return italian ? "ora" : "now"
    case 1..<60: return italian ? "\(minutes) min fa" : "\(minutes) min ago"
    case 60..<1440: return italian ? "\(minutes / 60) h fa" : "\(minutes / 60) h ago"
    default: return italian ? "\(minutes / 1440) g fa" : "\(minutes / 1440) d ago"
    }
  }
}

/// The watch's own short texts; the badges and the failure words come from `MediaText`.
public enum WatchText {
  public enum Label: Equatable {
    case pairWatch, homeUnreachable, tapToRetry, playsOnPhone, loading, openDevice, openNotification, device, notification
    case otherActionsOnPhone, actionUsed, showFullText
    case missed(event: String)
  }

  public static func text(_ label: Label, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    func t(_ key: String, _ values: [String: String] = [:]) -> String {
      NativeText.text(key, values, preferredLanguages: preferredLanguages)
    }
    switch label {
    case .pairWatch: return t("watch.common.pairWatch")
    case .homeUnreachable: return t("watch.common.homeUnreachable")
    case .tapToRetry: return t("watch.common.tapToRetry")
    case .playsOnPhone: return t("watch.common.playsOnPhone")
    case .loading: return t("watch.common.loading")
    case .openDevice: return t("watch.common.openDevice")
    case .openNotification: return t("watch.common.openNotification")
    case .device: return t("watch.common.device")
    case .notification: return t("watch.common.notification")
    case .actionUsed: return t("watch.common.actionUsed")
    case .otherActionsOnPhone: return t("watch.common.otherActionsOnPhone")
    case .showFullText: return t("watch.common.showFullText")
    case .missed(let event): return t("watch.common.missed", ["event": event])
    }
  }

  /// What the pane says over a tile that has no picture of its own, or nil when it shows one.
  public static func paneNotice(for state: WatchTileState, preferredLanguages: [String] = Locale.preferredLanguages)
    -> String?
  {
    switch state {
    case .idle, .ready: return nil
    case .loading: return text(.loading, preferredLanguages: preferredLanguages)
    case .failed:
      return "\(MediaText.text(.unavailable, preferredLanguages: preferredLanguages)) · \(text(.tapToRetry, preferredLanguages: preferredLanguages))"
    case .unreachable:
      return "\(text(.homeUnreachable, preferredLanguages: preferredLanguages)) · \(text(.tapToRetry, preferredLanguages: preferredLanguages))"
    case .gone: return MediaText.text(.gone, preferredLanguages: preferredLanguages)
    case .disabled: return text(.playsOnPhone, preferredLanguages: preferredLanguages)
    case .notPaired: return text(.pairWatch, preferredLanguages: preferredLanguages)
    }
  }
}

/// What one fetch of a tile came back with, after the body was bounded and (for a 2xx) decoded.
public enum WatchFetchResult: Equatable {
  case body(status: Int, decodable: Bool)
  case unreachable
  /// The watch holds no credential (or the hub revoked it).
  case unpaired
  /// A 2xx body past the byte cap: never read.
  case oversize
}

/// What a fetch of an item the hub is still making means (planning#1754).
public enum WatchPendingMedia {
  public static func answer(_ result: WatchFetchResult, making: MediaMaking?) -> PendingMediaAnswer {
    switch result {
    case .unpaired, .body(status: 401, _): return .refused
    case .unreachable: return .failed(final: false)
    case .oversize: return .failed(final: true)
    case .body(status: 200..<300, _): return .ready
    case .body(let status, _):
      if status == MediaMaking.status, let making { return .making(making) }
      return PendingMediaAnswer.refusal(status: status)
    }
  }

  /// Whether a GIF that just came is decoded at once: only for the pane, which it has or is about to take. Any other is decoded
  /// when it is selected, like a GIF that was there from the start.
  public static func decodesOnArrival(_ id: String, in model: MediaTileModel, selected: String?, picked: Bool) -> Bool {
    selected == id || model.arrivalTakesPane(id, selected: selected, picked: picked)
  }
}

/// A GIF that came and is not decoded yet, kept on disk so that it costs no memory and no second download. The file goes with
/// this object.
public final class WatchKeptBody {
  private let url: URL

  /// nil when it could not be written: then the GIF is fetched again when it is wanted.
  public init?(_ data: Data, in directory: URL = FileManager.default.temporaryDirectory) {
    url = directory.appendingPathComponent("pending-\(UUID().uuidString)")
    do { try data.write(to: url) } catch { return nil }
  }

  public func read() -> Data? { try? Data(contentsOf: url, options: .mappedIfSafe) }

  deinit { try? FileManager.default.removeItem(at: url) }
}

/// The per-tile states of one long look and every transition between them, so the view model only performs effects.
public struct WatchTileBoard: Equatable {
  public private(set) var states: [String: WatchTileState]
  private let fetchable: [String]

  public init(tiles: [MediaTile]) {
    states = Dictionary(uniqueKeysWithValues: tiles.map { ($0.id, WatchTilePolicy.initialState(for: $0)) })
    fetchable = tiles.filter { WatchTilePolicy.fetchesAtOpen($0) }.map(\.id)
  }

  public func state(of id: String) -> WatchTileState { states[id] ?? .idle }

  /// Claims a tile for a fetch: only an idle or retryable one, and `.loading` is set at once, so a second tap while it
  /// is in flight is refused.
  public mutating func begin(_ id: String) -> Bool {
    let current = state(of: id)
    guard current == .idle || WatchTilePolicy.retries(current) else { return false }
    states[id] = .loading
    return true
  }

  /// The picture came from somewhere that needed no request (the notification's own attachment).
  public mutating func showLocal(_ id: String) { states[id] = .ready }

  public mutating func finish(_ id: String, _ result: WatchFetchResult) {
    switch result {
    case .body(let status, let decodable):
      let next = WatchTilePolicy.state(forStatus: status)
      states[id] = next == .ready && !decodable ? .failed : next
    case .unreachable: states[id] = .unreachable
    case .oversize: states[id] = .failed
    case .unpaired:
      // Every tile still waiting on the hub reads "Pair this watch": the credential is gone, nothing asks again.
      for other in fetchable where state(of: other) != .ready { states[other] = .notPaired }
    }
  }

  /// The wait for an item the hub was making is over; `last` is the fetch that ended it.
  public mutating func endPending(_ id: String, _ outcome: PendingMediaOutcome, last: WatchFetchResult) {
    switch outcome {
    case .gone, .gaveUp: states[id] = .gone
    case .ready, .refused, .failed:
      finish(id, last)
      if last == .unpaired { states[id] = .notPaired }
    case .closed: break
    }
  }

  /// It came and is not decoded yet: from now on the tile is a GIF nobody has selected.
  public mutating func arrivedUndecoded(_ id: String) { states[id] = .idle }
}

/// A body read as a stream, bounded: the cap is checked on every byte, while the bytes gather in a reserved 16 KB
/// chunk that is appended to the `Data` in one go, so the `Data` is appended per chunk, not per byte.
public struct WatchBodyAccumulator {
  public static let chunkSize = 16 * 1024
  private let bound: Int
  private var data = Data()
  private var chunk: [UInt8] = []
  private var total = 0

  /// `bound` is the most that may be kept; one byte more than that is an overflow.
  public init(bound: Int) {
    self.bound = max(bound, 0)
    chunk.reserveCapacity(Self.chunkSize)
  }

  /// False once the byte would take the body past the bound; nothing is kept for it.
  public mutating func push(_ byte: UInt8) -> Bool {
    guard total < bound else { return false }
    total += 1
    chunk.append(byte)
    if chunk.count == Self.chunkSize { flush() }
    return true
  }

  public mutating func finish() -> Data {
    flush()
    return data
  }

  private mutating func flush() {
    guard !chunk.isEmpty else { return }
    data.append(contentsOf: chunk)
    chunk.removeAll(keepingCapacity: true)
  }
}
