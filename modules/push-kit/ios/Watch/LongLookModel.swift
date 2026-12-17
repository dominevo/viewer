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

  init(_ notification: UNNotification) {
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
  @Published var selected: String?
  @Published private(set) var title = ""
  @Published private(set) var detail = ""
  @Published private(set) var bodyText = ""
  @Published private(set) var missed = false
  private var task: Task<Void, Never>?
  private var opened = false

  private var fetches: [String: Task<Void, Never>] = [:]

  var scene: WatchSceneState { WatchLongLook.scene(tiles: tiles.tiles, states: board.states) }

  func state(of id: String) -> WatchTileState { board.state(of: id) }

  /// A tile's own picture, else the still it borrows (a GIF or a clip), else nothing.
  func picture(of tile: MediaTile) -> CGImage? {
    panePictures[tile.id] ?? tile.posterID.flatMap { panePictures[$0] }
  }

  func thumbnail(of tile: MediaTile) -> CGImage? {
    thumbnails[tile.id] ?? tile.posterID.flatMap { thumbnails[$0] }
  }

  func received(_ snapshot: LongLookSnapshot, missed: Bool) {
    guard !opened else { return }
    opened = true
    let model = WatchLongLook.model(userInfo: snapshot.userInfo)
    tiles = model
    board = WatchTileBoard(tiles: model.tiles)
    selected = model.defaultID
    self.missed = missed
    title = missed ? WatchText.text(.missed(event: snapshot.title)) : snapshot.title
    let age = WatchLongLook.ageText(seconds: Date().timeIntervalSince(snapshot.date))
    detail = [snapshot.subtitle, age].filter { !$0.isEmpty }.joined(separator: " · ")
    bodyText = model.tiles.isEmpty ? snapshot.body : ""
    // The one open question of the design: does a mirrored notification carry the phone's attachment and `userInfo`?
    let keys = snapshot.userInfo.keys.compactMap { $0 as? String }.sorted().joined(separator: ",")
    log.notice("long look attachments=\(snapshot.attachmentURLs.count, privacy: .public) tiles=\(model.tiles.count, privacy: .public) keys=\(keys, privacy: .public)")
    task = Task { await open(model, attachments: snapshot.attachmentURLs) }
  }

  func sceneEnded() {
    task?.cancel()
    task = nil
    fetches.values.forEach { $0.cancel() }
    fetches = [:]
  }

  /// A tap on a tile that failed asks again; a gone, disabled or unpaired tile never does, and a tile already loading
  /// is not asked twice. The task is kept so the scene ending cancels it.
  func retry(_ id: String) {
    guard let tile = tiles.tile(id: id), WatchTilePolicy.retries(state(of: id)), board.begin(id) else { return }
    fetches[id] = Task { [weak self] in
      await self?.request(tile)
      self?.fetches[id] = nil
    }
  }

  private func open(_ model: MediaTileModel, attachments: [URL]) async {
    let fetchable = model.tiles.filter { WatchTilePolicy.fetchesAtOpen($0.kind) }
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

  private func show(_ decoded: DecodedStill, for id: String) {
    panePictures[id] = decoded.pane
    thumbnails[id] = decoded.thumbnail
  }

  /// The effect half of a fetch: the tile was claimed (`.loading`) by the caller; the board decides the outcome.
  private func request(_ tile: MediaTile) async {
    guard let item = tile.item else { return }
    let path = item.path
    let result = await WatchHub.shared.authorized(maxBody: item.byteCap) { base, token in
      WatchHubWire.mediaRequest(hub: base, token: token, path: path)
    }
    if Task.isCancelled { return }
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
        show(decoded, for: tile.id)
        decodable = true
      }
      board.finish(tile.id, .body(status: http.statusCode, decodable: decodable))
      log.notice("media \(String(describing: tile.kind), privacy: .public) status \(http.statusCode, privacy: .public)")
    }
  }

  nonisolated private static func decode(_ data: Data) async -> DecodedStill? { LongLookImages.decode(data) }
}
