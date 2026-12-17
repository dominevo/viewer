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
  @Published private(set) var states: [String: WatchTileState] = [:]
  @Published private(set) var panePictures: [String: CGImage] = [:]
  @Published private(set) var thumbnails: [String: CGImage] = [:]
  @Published var selected: String?
  @Published private(set) var title = ""
  @Published private(set) var detail = ""
  @Published private(set) var bodyText = ""
  @Published private(set) var missed = false
  private var task: Task<Void, Never>?
  private var opened = false

  var scene: WatchSceneState { WatchLongLook.scene(tiles: tiles.tiles, states: states) }

  func state(of id: String) -> WatchTileState { states[id] ?? .idle }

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
    states = Dictionary(uniqueKeysWithValues: model.tiles.map { ($0.id, WatchTilePolicy.initialState(for: $0.kind)) })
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
  }

  /// A tap on a tile that failed asks again; a gone, disabled or unpaired tile never does.
  func retry(_ id: String) {
    guard let tile = tiles.tile(id: id), WatchTilePolicy.retries(state(of: id)) else { return }
    Task { await fetch(tile) }
  }

  private func open(_ model: MediaTileModel, attachments: [URL]) async {
    let fetchable = model.tiles.filter { WatchTilePolicy.fetchesAtOpen($0.kind) }
    // The still is the notification's own attachment when watchOS carried it: no request at all.
    if let still = fetchable.first(where: { $0.kind == .still }), let url = attachments.first,
      let decoded = LongLookImages.decode(fileURL: url)
    {
      show(decoded, for: still.id)
    }
    for tile in fetchable where state(of: tile.id) == .idle {
      if Task.isCancelled { return }
      await fetch(tile)
      if state(of: tile.id) == .notPaired { break }
    }
  }

  private func show(_ decoded: DecodedStill, for id: String) {
    panePictures[id] = decoded.pane
    thumbnails[id] = decoded.thumbnail
    states[id] = .ready
  }

  private func fetch(_ tile: MediaTile) async {
    guard let item = tile.item else { return }
    states[tile.id] = .loading
    let path = item.path
    let result = await WatchHub.shared.authorized { base, token in
      WatchHubWire.mediaRequest(hub: base, token: token, path: path)
    }
    switch result {
    case .unpaired:
      markNotPaired()
    case .unreachable:
      states[tile.id] = .unreachable
    case .response(let data, let http):
      var next = WatchTilePolicy.state(forStatus: http.statusCode)
      if next == .ready {
        // The body is already in memory (the hub takes no width yet): over the cap or undecodable reads as failed.
        let decoded = data.count <= item.byteCap ? await Self.decode(data) : nil
        if let decoded { show(decoded, for: tile.id) } else { next = .failed }
      }
      if next != .ready { states[tile.id] = next }
      log.notice("media \(String(describing: tile.kind), privacy: .public) status \(http.statusCode, privacy: .public)")
    }
  }

  /// Every tile still waiting on the hub reads "Pair this watch": the credential is gone, nothing asks again.
  private func markNotPaired() {
    for tile in tiles.tiles where WatchTilePolicy.fetchesAtOpen(tile.kind) && state(of: tile.id) != .ready {
      states[tile.id] = .notPaired
    }
  }

  nonisolated private static func decode(_ data: Data) async -> DecodedStill? { LongLookImages.decode(data) }
}
