import CoreGraphics
import Foundation
import ImageIO
import SwiftUI
import os

/// The camera thumbnails (planning#1342): a small memory and disk cache over the hub's cache-only snapshot route. What
/// to ask and what an answer means is `WatchCore/WatchThumbnails.swift`; this actor performs the reads. A thumbnail is
/// read once per refresh epoch, never on a timer. Logs carry a status and a device id, nothing else.
actor WatchThumbnailStore {
  static let shared = WatchThumbnailStore()

  private let log = Logger(subsystem: "watchprobe", category: "thumbnails")
  private var board = WatchThumbnailBoard()
  private var memory: [WatchThumbnailKey: CGImage] = [:]
  private var used: [WatchThumbnailKey: Double] = [:]
  private var inFlight: [WatchThumbnailKey: Task<CGImage?, Never>] = [:]
  private var directory: URL?
  private var loadedDirectory: String?

  /// What is held now, from memory or disk, without asking the hub.
  func cached(_ key: WatchThumbnailKey) async -> CGImage? {
    await prepareDirectory()
    if let image = memory[key] { return touch(key, image) }
    return loadFromDisk(key)
  }

  /// The picture for this epoch: asks the hub at most once per key and epoch (a repeat joins the read in flight, or
  /// answers what is held), and returns what the slot should draw.
  func refresh(_ key: WatchThumbnailKey, epoch: Int) async -> CGImage? {
    await prepareDirectory()
    if memory[key] == nil { _ = loadFromDisk(key) }
    switch board.begin(key, epoch: epoch) {
    case .skip:
      if let task = inFlight[key] { return await task.value }
      return memory[key]
    case .fetch(let ifNoneMatch):
      let task = Task { await self.read(key, ifNoneMatch: ifNoneMatch) }
      inFlight[key] = task
      let image = await task.value
      inFlight[key] = nil
      return image
    }
  }

  private func read(_ key: WatchThumbnailKey, ifNoneMatch: String?) async -> CGImage? {
    let startedIn = loadedDirectory
    let result = await WatchHub.shared.authorized(maxBody: 256 * 1024, plane: .controls) { base, token in
      WatchThumbnailWire.request(hub: base, token: token, key: key, ifNoneMatch: ifNoneMatch)
    }
    // The hub was switched while this read was out: its answer belongs to another hub's ids, so it is dropped.
    guard loadedDirectory == startedIn else { return nil }
    let answer: WatchThumbnailAnswer
    var body = Data()
    switch result {
    case .unpaired:
      log.notice("thumbnail not read: watch unpaired device \(key.deviceId, privacy: .public)")
      answer = .failed
    case .unreachable(let failure):
      log.error("thumbnail not read: unreachable \(failure?.logLine ?? "no transport failure", privacy: .public) device \(key.deviceId, privacy: .public)")
      answer = .failed
    case .oversize:
      log.error("thumbnail not read: body over the cap device \(key.deviceId, privacy: .public)")
      answer = .failed
    case .response(let data, let http):
      body = data
      answer = WatchThumbnailWire.decode(status: http.statusCode, etag: http.value(forHTTPHeaderField: "ETag"), hasBody: !data.isEmpty)
      log.notice("thumbnail status \(http.statusCode, privacy: .public) device \(key.deviceId, privacy: .public)")
    }
    switch board.finish(key, answer) {
    case .store(let etag):
      guard let image = Self.decode(body, maxPixels: key.width) else {
        // Bytes that are no picture: nothing held, the slot keeps what it had.
        log.error("thumbnail bytes did not decode device \(key.deviceId, privacy: .public) size \(body.count, privacy: .public)")
        return memory[key]
      }
      memory[key] = image
      write(body, etag: etag, key: key)
      return touch(key, image)
    case .keep:
      return memory[key].map { touch(key, $0) }
    case .drop:
      memory[key] = nil
      removeFromDisk(key)
      return nil
    }
  }

  // MARK: Disk

  /// The folder follows the paired hub: another hub's ids are other cameras.
  private func prepareDirectory() async {
    let hub = await WatchHub.shared.record()?.hubId
    let name = hub.map(WatchThumbnailPolicy.directoryName(hubId:))
    guard name != loadedDirectory else { return }
    loadedDirectory = name
    memory = [:]
    used = [:]
    board = WatchThumbnailBoard()
    directory = nil
    guard let name, let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else { return }
    let folder = caches.appendingPathComponent("thumbs", isDirectory: true).appendingPathComponent(name, isDirectory: true)
    do {
      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      directory = folder
    } catch {
      log.error("thumbnail folder not created")
    }
  }

  private func file(_ key: WatchThumbnailKey, _ ext: String) -> URL? {
    directory?.appendingPathComponent("\(key.deviceId)-\(key.width).\(ext)")
  }

  private func loadFromDisk(_ key: WatchThumbnailKey) -> CGImage? {
    guard let jpg = file(key, "jpg"), let data = try? Data(contentsOf: jpg),
      let image = Self.decode(data, maxPixels: key.width)
    else { return nil }
    let etag = file(key, "etag").flatMap { try? String(contentsOf: $0, encoding: .utf8) }
    board.seed(key, etag: etag.flatMap { $0.isEmpty ? nil : $0 })
    memory[key] = image
    return touch(key, image)
  }

  private func write(_ data: Data, etag: String?, key: WatchThumbnailKey) {
    guard let jpg = file(key, "jpg"), let tag = file(key, "etag") else { return }
    try? data.write(to: jpg, options: .atomic)
    if let etag { try? etag.write(to: tag, atomically: true, encoding: .utf8) } else { try? FileManager.default.removeItem(at: tag) }
    evict()
  }

  private func removeFromDisk(_ key: WatchThumbnailKey) {
    for ext in ["jpg", "etag"] { if let url = file(key, ext) { try? FileManager.default.removeItem(at: url) } }
  }

  private func touch(_ key: WatchThumbnailKey, _ image: CGImage) -> CGImage {
    used[key] = Date().timeIntervalSince1970
    return image
  }

  private func evict() {
    // The folder is the truth: files left by a previous run are not in `memory` but count toward the cap.
    guard let directory,
      let urls = try? FileManager.default.contentsOfDirectory(
        at: directory, includingPropertiesForKeys: [.contentModificationDateKey])
    else { return }
    let files = urls.map { url -> (name: String, modified: Double) in
      let date = (try? url.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate
      return (url.lastPathComponent, date?.timeIntervalSince1970 ?? 0)
    }
    for name in WatchThumbnailPolicy.evictions(files: files, used: used) {
      if let key = WatchThumbnailPolicy.key(fileName: name) {
        memory[key] = nil
        used[key] = nil
      }
      try? FileManager.default.removeItem(at: directory.appendingPathComponent(name))
    }
  }

  private static func decode(_ data: Data, maxPixels: Int) -> CGImage? {
    guard let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary)
    else { return nil }
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceShouldCacheImmediately: true,
      kCGImageSourceThumbnailMaxPixelSize: maxPixels,
    ]
    return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
  }
}

/// A camera row's leading picture: the symbol until the hub's held frame is there. Reads the cache at once, then asks
/// the hub once for the page's refresh epoch (`epoch` changes only on a refresh).
struct CameraThumbnail: View {
  let deviceId: Int
  let epoch: Int
  let icon: String
  let tint: Color
  @Environment(\.displayScale) private var scale
  @State private var image: CGImage?

  var body: some View {
    RowThumbnail(icon: icon, tint: tint, image: image)
      .task(id: epoch) {
        let key = WatchThumbnailKey(
          deviceId: deviceId, width: WatchThumbnailWire.width(points: Double(RowThumbnail.size), scale: Double(scale)))
        if image == nil { image = await WatchThumbnailStore.shared.cached(key) }
        image = await WatchThumbnailStore.shared.refresh(key, epoch: epoch)
      }
  }
}
