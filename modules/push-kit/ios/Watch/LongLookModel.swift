import CoreGraphics
import Foundation
import SwiftUI
import UserNotifications
import os

/// What the long look needs from a notification, copied out so it can cross to the main actor.
struct LongLookSnapshot: @unchecked Sendable {
  let title: String
  let subtitle: String
  let body: String
  let date: Date
  let userInfo: [AnyHashable: Any]
  let attachmentURLs: [URL]
  /// The system's identifier of the notification: the key a recorded choice is tied to.
  let requestId: String

  init(_ notification: UNNotification) {
    requestId = notification.request.identifier
    let content = notification.request.content
    title = content.title
    subtitle = content.subtitle
    body = content.body
    date = notification.date
    userInfo = content.userInfo
    attachmentURLs = content.attachments.map(\.url)
  }
}

/// The watch's notification long look: the phone's tile model over the watch's own fetches (planning#1242, phases
/// N0 and N1). Stills are fetched when it opens; every other kind stays in the strip, dimmed, and costs no request.
@MainActor
final class LongLookModel: ObservableObject {
  private let log = Logger(subsystem: "watch", category: "longlook")
  @Published private(set) var tiles = MediaTileModel.build(items: [], hasLive: false)
  @Published private(set) var board = WatchTileBoard(tiles: [])
  @Published private(set) var panePictures: [String: CGImage] = [:]
  @Published private(set) var thumbnails: [String: CGImage] = [:]
  /// Decoded GIF frames per tile, within the watch budget; one frame when the animation was over it.
  @Published private(set) var gifFrames: [String: [CGImage]] = [:]
  @Published var selected: String?
  @Published private(set) var title = ""
  @Published private(set) var detail = ""
  @Published private(set) var bodyText = ""
  /// The notification's own text, whatever the media: the page shows it, the long look only when it has no media.
  private(set) var fullText = ""
  /// That text only says the content again: it is not shown over the drawn content.
  private(set) var bodyRepeats = false
  /// The area the notification's own app describes, when the push carries one; its pages live as long as this model.
  let content = WatchContentLoader()
  /// False on the page, which draws no linked-device rows and so asks the hub for none.
  var wantsRows = true
  /// The live view is up full screen over the notification.
  @Published var liveFullScreen = false
  @Published private(set) var missed = false
  /// The push carried a detection review.
  @Published private(set) var offersReview = false
  /// What the hub said about the delivery; `asleep` decides what the Live tile offers before any tap.
  private(set) var delivery = DeliveryFacts.unknown
  /// The Live tile's session and the camera's talk, present only when the payload carried a live grant and a camera was
  /// found (the sealed id, else the exchange answer). Nothing in them requests anything until the viewer taps.
  private(set) var live: WatchLiveModel?
  private(set) var talk: WatchTalkModel?
  private(set) var listen: WatchListenModel?
  /// The camera's linked-device rows; present once the camera is known. They ask the
  /// hub once, when the long look opens, and draw nothing until it answers.
  private(set) var rows: WatchTilesModel?
  /// The hub the notification came from: every call of this long look goes to it, never to whichever hub the app shows.
  private(set) var hub: WatchHubTarget = .active
  /// The device the notification names: the sealed id, else the camera the live grant's exchange answered. nil when it
  /// names none (then "Open device" is not offered).
  @Published private(set) var deviceId: Int?
  /// What the watch knew of that device's kind when the notification opened; nil is unknown, never "camera".
  private(set) var deviceKind: String?
  private(set) var requestId = ""
  private(set) var userInfo: [AnyHashable: Any] = [:]
  /// Set by whoever hosts the model: the long look records the choice and opens the app, the page opens it itself.
  var onOpen: ((WatchNotificationLink) -> Void)?
  private var task: Task<Void, Never>?
  private var cameraTask: Task<Void, Never>?
  private var opened = false

  private var fetches: [String: Task<Void, Never>] = [:]
  /// The items the hub is still making, each asked for until it comes or never will (planning#1754).
  private var waits: [String: PendingMediaRun<PendingFetch>] = [:]
  /// The GIFs that came after a wait and are not decoded yet.
  private var kept: [String: WatchKeptBody] = [:]
  /// The person chose a tile: nothing that arrives later takes the pane from them.
  private var picked = false
  /// The tile the pane went to without a tap or a swipe: no click is played for it.
  private(set) var movedItselfTo: String?
  /// Strip thumbnails (96 px) being replaced by a pane picture; a failure keeps the thumbnail.
  private var upgrading: Set<String> = []

  var scene: WatchSceneState { WatchLongLook.scene(tiles: tiles.tiles, states: board.states) }

  /// With the tiles gone the pane that holds the sheet is gone too.
  var liveUp: Bool { liveFullScreen && scene != .noLongerAvailable }

  func state(of id: String) -> WatchTileState { board.state(of: id) }

  /// A tile's own picture, else the still it borrows (a GIF or a clip), else its thumbnail while the pane picture is
  /// on its way, else nothing.
  func picture(of tile: MediaTile) -> CGImage? {
    panePictures[tile.id] ?? gifFrames[tile.id]?.first ?? tile.posterID.flatMap { panePictures[$0] } ?? thumbnails[tile.id]
  }

  func thumbnail(of tile: MediaTile) -> CGImage? {
    thumbnails[tile.id] ?? tile.posterID.flatMap { thumbnails[$0] }
  }

  /// The delivery facts of a notification and whether it is missed: one reading for the long look and the page.
  static func facts(of snapshot: LongLookSnapshot, now: Date = Date()) -> (delivery: DeliveryFacts, missed: Bool) {
    let delivery = DeliveryHandOver.facts(fromUserInfo: snapshot.userInfo)
    return (delivery, WatchLongLook.isMissed(facts: delivery, now: now))
  }

  /// What the notification itself can open in the app: its device when it names one, its review when the push carries one.
  var opens: Set<WatchNotificationChoice> {
    Set([WatchNotificationOpen.offersDevice(deviceId: deviceId) ? .device : nil, offersReview ? .review : nil].compactMap { $0 })
  }

  func requestOpen(_ choice: WatchNotificationChoice) {
    onOpen?(
      WatchNotificationLink(notificationId: requestId, choice: choice, deviceId: deviceId, kind: deviceKind, hub: hub))
  }

  func received(_ snapshot: LongLookSnapshot, missed: Bool, delivery: DeliveryFacts) {
    guard !opened else { return }
    opened = true
    self.delivery = delivery
    requestId = snapshot.requestId
    userInfo = snapshot.userInfo
    offersReview = WatchNotificationOpen.offersReview(userInfo: snapshot.userInfo)
    hub = WatchHub.shared.resolvedTarget(forBase: snapshot.userInfo[PushKitUserInfo.hub] as? String)
    let model = WatchLongLook.model(userInfo: snapshot.userInfo)
    tiles = model
    board = WatchTileBoard(tiles: model.tiles)
    selected = model.defaultID
    self.missed = missed
    title = missed ? WatchText.text(.missed(event: snapshot.title)) : snapshot.title
    let age = WatchLongLook.ageText(seconds: Date().timeIntervalSince(snapshot.date))
    detail = [snapshot.subtitle, age].filter { !$0.isEmpty }.joined(separator: " · ")
    bodyText = model.tiles.isEmpty ? snapshot.body : ""
    fullText = snapshot.body
    bodyRepeats = ContentHandOver.bodyRepeats(fromUserInfo: snapshot.userInfo)
    content.start(userInfo: snapshot.userInfo, hub: hub)
    // The camera is the sealed device id (vetoed only by a device list that says it is not one), else the answer of
    // the live grant's exchange; with neither the Live tile is dropped rather than left dead.
    let known = WatchHub.shared.complicationStore(for: hub)?.load()
    if let sealed = delivery.deviceId, WatchNotificationOpen.offersDevice(deviceId: sealed) {
      deviceId = sealed
      deviceKind = known?.device(sealed)?.kind
    }
    switch WatchLongLook.cameraSource(userInfo: snapshot.userInfo, delivery: delivery, kindOf: { known?.device($0)?.kind }) {
    case .sealed(let camera): attach(camera: camera, hasLive: model.tiles.contains { $0.kind == .live })
    case .exchange(let path): cameraTask = Task { await resolveCamera(path: path) }
    case .none: dropLive()
    }
    // The one open question of the design: does a mirrored notification carry the phone's attachment and `userInfo`?
    let keys = snapshot.userInfo.keys.compactMap { $0 as? String }.sorted().joined(separator: ",")
    log.notice("long look attachments=\(snapshot.attachmentURLs.count, privacy: .public) tiles=\(model.tiles.count, privacy: .public) keys=\(keys, privacy: .public)")
    task = Task { await open(model, attachments: snapshot.attachmentURLs) }
    waitForPending()
    // A GIF that is selected from the start gets no selection change: start it here.
    if let id = WatchTilePolicy.selectedAtOpenFetch(model) { upgradePane(id) }
  }

  /// Rows, live, talk and listen for a known camera. Nothing asks the hub for the stream until the viewer taps.
  private func attach(camera: Int, hasLive: Bool) {
    if wantsRows {
      let tilesModel = WatchTilesModel(cameraId: camera, hub: hub)
      rows = tilesModel
      tilesModel.load()
    }
    if hasLive {
      live = WatchLiveModel(deviceId: camera, asleep: delivery.asleep, hub: hub)
      talk = WatchTalkModel(deviceId: camera, hub: hub)
      listen = WatchListenModel(deviceId: camera, hub: hub)
    }
    objectWillChange.send()
  }

  /// A push with no sealed device id: the watch asks the hub which camera the delivery is about, with its own credential.
  private func resolveCamera(path: String) async {
    let result = await WatchHub.shared.authorized(hub: hub, maxBody: 16 * 1024) { base, token in
      WatchHubWire.liveGrantRequest(hub: base, token: token, path: path)
    }
    if Task.isCancelled { return }
    if case .response(let data, let http) = result, (200..<300).contains(http.statusCode),
      let camera = WatchHubWire.decodeLiveGrantCamera(data)
    {
      // The exchange is a live grant's, so the device it names is a camera.
      if deviceId == nil {
        deviceId = camera
        deviceKind = "camera"
      }
      attach(camera: camera, hasLive: tiles.tiles.contains { $0.kind == .live })
    } else {
      log.notice("long look camera not resolved; live tile dropped")
      dropLive()
    }
  }

  private func dropLive() {
    guard tiles.tiles.contains(where: { $0.kind == .live }) else { return }
    tiles = tiles.withoutLive()
    if selected == "live" { selected = tiles.defaultID }
  }

  /// The person's own choice of a tile, by a tap on the strip or a swipe on the pane.
  func pick(_ id: String) {
    picked = true
    movedItselfTo = nil
    selected = id
  }

  /// Leaving the Live page stops the session: it is closed within the hub's idle window at the latest.
  func selectionChanged(to id: String?) {
    if id != "live" {
      listen?.sceneEnded()
      live?.stop()
    }
  }

  /// Another page is over this one and Back returns here: the streams stop, the stills keep loading.
  func covered() {
    live?.stop()
    listen?.sceneEnded()
    talk?.sceneEnded()
  }

  /// On screen again: a read of the content, or the wait for an item, that `sceneEnded` cut starts over. Safe to call at every appearance.
  func sceneActive() {
    content.sceneActive()
    waitForPending()
    if let selected, kept[selected] != nil { upgradePane(selected) }
  }

  func sceneEnded() {
    live?.stop()
    listen?.sceneEnded()
    talk?.sceneEnded()
    rows?.sceneEnded()
    content.sceneEnded()
    task?.cancel()
    task = nil
    cameraTask?.cancel()
    cameraTask = nil
    fetches.values.forEach { $0.cancel() }
    fetches = [:]
    waits.values.forEach { $0.close() }
    waits = [:]
    gifFrames = [:]
  }

  /// A tap on a tile that failed asks again; a gone, disabled or unpaired tile never does, and a tile already loading
  /// is not asked twice. The task is kept so the scene ending cancels it.
  func retry(_ id: String) {
    guard let tile = tiles.tile(id: id), WatchTilePolicy.startsOnTap(tile.kind, state: state(of: id)), board.begin(id)
    else { return }
    if tile.item?.pending == true { return waitForPending() }
    fetches[id] = Task { [weak self] in
      await self?.request(tile)
      self?.fetches[id] = nil
    }
  }

  /// A still that came as a thumbnail gets its pane-sized picture the first time it is selected.
  func upgradePane(_ id: String) {
    // A GIF is fetched the first time it is selected; a failed one is retried by a tap, not by selecting it again.
    if let tile = tiles.tile(id: id), WatchTilePolicy.fetchesOnSelection(tile.kind) {
      if WatchTilePolicy.startsOnSelection(tile.kind, state: state(of: id)), board.begin(id) {
        fetches[id] = Task { [weak self] in
          await self?.requestGif(tile)
          self?.fetches[id] = nil
        }
      }
      return
    }
    guard let tile = tiles.tile(id: id), tile.kind == .otherStill, state(of: id) == .ready,
      panePictures[id] == nil, !upgrading.contains(id)
    else { return }
    upgrading.insert(id)
    fetches[id] = Task { [weak self] in
      await self?.request(tile, width: WatchHubWire.StillWidth.pane, claimed: false)
      self?.upgrading.remove(id)
      self?.fetches[id] = nil
    }
  }

  private func open(_ model: MediaTileModel, attachments: [URL]) async {
    let fetchable = model.tiles.filter { WatchTilePolicy.fetchesAtOpen($0) }
    // The still is the notification's own attachment when watchOS carried it: no request at all.
    if let still = fetchable.first(where: { $0.kind == .still }), let url = attachments.first,
      let decoded = LongLookImages.decode(fileURL: url)
    {
      show(decoded, for: still.id)
      board.showLocal(still.id)
    }
    for tile in fetchable where board.begin(tile.id) {
      if Task.isCancelled { return }
      await request(tile)
      if state(of: tile.id) == .notPaired { break }
    }
  }

  private func show(_ decoded: DecodedStill, for id: String, thumbnailOnly: Bool = false) {
    thumbnails[id] = decoded.thumbnail
    if !thumbnailOnly { panePictures[id] = decoded.pane }
  }

  /// The effect half of a fetch: the tile was claimed (`.loading`) by the caller; the board decides the outcome. A
  /// pane upgrade (`claimed: false`) never touches the board: its tile is already shown, and a failure keeps it.
  private func request(_ tile: MediaTile, width: Int? = nil, claimed: Bool = true) async {
    if tile.kind == .gif { return await requestGif(tile) }
    guard let item = tile.item else { return }
    let path = item.path
    let width = width ?? WatchTilePolicy.openWidth(for: tile.kind)
    let thumbnailOnly = claimed && width == WatchHubWire.StillWidth.thumbnail
    let result = await WatchHub.shared.authorized(hub: hub, maxBody: item.byteCap) { base, token in
      WatchHubWire.mediaRequest(hub: base, token: token, path: path, mediaType: item.kind.rawValue, width: width)
    }
    if Task.isCancelled { return }
    guard claimed else {
      if case .response(let data, let http) = result, (200..<300).contains(http.statusCode),
        let decoded = await Self.decode(data)
      {
        show(decoded, for: tile.id)
      }
      return
    }
    switch result {
    case .unpaired:
      board.finish(tile.id, .unpaired)
    case .unreachable:
      board.finish(tile.id, .unreachable)
    case .oversize:
      board.finish(tile.id, .oversize)
    case .response(let data, let http):
      var decodable = false
      if (200..<300).contains(http.statusCode), let decoded = await Self.decode(data) {
        show(decoded, for: tile.id, thumbnailOnly: thumbnailOnly)
        decodable = true
      }
      board.finish(tile.id, .body(status: http.statusCode, decodable: decodable))
      log.notice("media \(String(describing: tile.kind), privacy: .public) status \(http.statusCode, privacy: .public)")
    }
  }

  /// A GIF tile (already claimed): fetched at the pane width, decoded within the watch budget. A fetch failure leaves
  /// the poster; an animation over budget, or whose frames do not decode, shows its first frame.
  private func requestGif(_ tile: MediaTile) async {
    guard let item = tile.item else { return }
    if let body = kept[tile.id], let data = body.read() {
      let frames = await Self.decodeGif(data)
      // The page may show again: the GIF is still there to be decoded.
      if Task.isCancelled { return board.arrivedUndecoded(tile.id) }
      kept[tile.id] = nil
      if !frames.isEmpty { gifFrames[tile.id] = frames }
      board.finish(tile.id, .body(status: 200, decodable: !frames.isEmpty))
      return
    }
    let path = item.path
    let width = WatchTilePolicy.openWidth(for: tile.kind)
    let result = await WatchHub.shared.authorized(hub: hub, maxBody: item.byteCap) { base, token in
      WatchHubWire.mediaRequest(hub: base, token: token, path: path, mediaType: item.kind.rawValue, width: width)
    }
    if Task.isCancelled { return }
    switch result {
    case .unpaired: board.finish(tile.id, .unpaired)
    case .unreachable: board.finish(tile.id, .unreachable)
    case .oversize: board.finish(tile.id, .oversize)
    case .response(let data, let http):
      var frames: [CGImage] = []
      if (200..<300).contains(http.statusCode) {
        frames = await Self.decodeGif(data)
        if Task.isCancelled { return }
        if !frames.isEmpty { gifFrames[tile.id] = frames }
      }
      board.finish(tile.id, .body(status: http.statusCode, decodable: !frames.isEmpty))
      log.notice("media gif status \(http.statusCode, privacy: .public) frames \(frames.count, privacy: .public)")
    }
  }

  // MARK: an item the hub is still making

  /// One fetch of such an item: what the board makes of it, and the pictures when it came.
  private struct PendingFetch {
    let result: WatchFetchResult
    var still: DecodedStill?
    var gif: WatchKeptBody?
  }

  /// Asks for every pending item that is loading and that nobody is asking for.
  private func waitForPending() {
    for tile in tiles.pendingTiles where waits[tile.id] == nil && state(of: tile.id) == .loading {
      guard let item = tile.item else { continue }
      let run = PendingMediaRun<PendingFetch>(
        kind: item.kind,
        ports: .init(
          ask: { [weak self] in
            guard let self else { return PendingMediaReply(answer: .failed(final: true), value: PendingFetch(result: .unreachable), reason: "") }
            return await self.requestPending(item)
          },
          log: { [log] line, fields in
            let text = fields.sorted { $0.key < $1.key }.map { "\($0.key)=\($0.value)" }.joined(separator: " ")
            log.notice("\(line, privacy: .public) \(text, privacy: .public)")
          }))
      waits[tile.id] = run
      run.start { [weak self] outcome, fetched in self?.waitEnded(tile.id, outcome, fetched) }
    }
  }

  /// At the pane width, like the still and the GIF of any other notification. A GIF is not decoded here.
  private func requestPending(_ item: MediaItem) async -> PendingMediaReply<PendingFetch> {
    let path = item.path
    let result = await WatchHub.shared.authorized(hub: hub, maxBody: item.byteCap) { base, token in
      WatchHubWire.mediaRequest(
        hub: base, token: token, path: path, mediaType: item.kind.rawValue, width: WatchHubWire.StillWidth.pane)
    }
    var fetched: PendingFetch
    var making: MediaMaking?
    var reason = ""
    switch result {
    case .unpaired: (fetched, reason) = (PendingFetch(result: .unpaired), "unpaired")
    case .unreachable: (fetched, reason) = (PendingFetch(result: .unreachable), "unreachable")
    case .oversize: (fetched, reason) = (PendingFetch(result: .oversize), "oversize")
    case .response(let data, let http):
      fetched = PendingFetch(result: .body(status: http.statusCode, decodable: false))
      if (200..<300).contains(http.statusCode) {
        if item.kind == .gif {
          fetched.gif = await Self.keep(data)
        } else if let still = await Self.decode(data) {
          fetched = PendingFetch(result: .body(status: http.statusCode, decodable: true), still: still)
        }
      }
      making = MediaMaking(response: http, body: data)
      reason = "http-\(http.statusCode)"
    }
    return PendingMediaReply(answer: WatchPendingMedia.answer(fetched.result, making: making), value: fetched, reason: reason)
  }

  private func waitEnded(_ id: String, _ outcome: PendingMediaOutcome, _ fetched: PendingFetch) {
    waits[id] = nil
    switch tiles.ending(id, outcome) {
    case .dropped(let rest):
      tiles = rest
      if selected == id { moveItself(to: rest.defaultID) }
      return
    case .arrived(let next):
      tiles = next
      if let tile = next.tile(id: id), tile.kind == .gif { return gifArrived(tile, fetched.gif) }
      if let still = fetched.still { show(still, for: id) }
    case .gone, .failed, .closed: break
    }
    board.endPending(id, outcome, last: fetched.result)
    takePaneIfReady(id)
  }

  /// Decoded now for the pane, which it takes only once there is something to show; otherwise when it is selected.
  private func gifArrived(_ tile: MediaTile, _ body: WatchKeptBody?) {
    kept[tile.id] = body
    board.arrivedUndecoded(tile.id)
    guard WatchPendingMedia.decodesOnArrival(tile.id, in: tiles, selected: selected, picked: picked), board.begin(tile.id) else { return }
    fetches[tile.id] = Task { [weak self] in
      await self?.requestGif(tile)
      self?.fetches[tile.id] = nil
      self?.takePaneIfReady(tile.id)
    }
  }

  private func takePaneIfReady(_ id: String) {
    if state(of: id) == .ready, tiles.arrivalTakesPane(id, selected: selected, picked: picked) { moveItself(to: id) }
  }

  private func moveItself(to id: String?) {
    movedItselfTo = id
    selected = id
  }

  nonisolated private static func decode(_ data: Data) async -> DecodedStill? { LongLookImages.decode(data) }

  nonisolated private static func keep(_ data: Data) async -> WatchKeptBody? { WatchKeptBody(data) }

  nonisolated private static func decodeGif(_ data: Data) async -> [CGImage] { WatchGifDecoder.decode(data) }
}
