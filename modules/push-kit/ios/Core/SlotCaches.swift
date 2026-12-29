import Foundation

// What the widgets keep per server in the App Group container (planning#1417, #1431): the level designs and the saved grids,
// one file each, one section per credential slot. A server whose credential is cleared or whose pairing is revoked must not
// leave its sections behind: they hold that server's device ids, names and designs. `RegistrationStore` calls `purge`.

public enum SlotCacheFiles {
  /// `deviceTiles.getDeviceDesigns` answers, per device (`LevelDesignCache`).
  public static let levelDesigns = "level-designs.json"
  /// The saved grids of the user, per grid (`GridLayoutCache`).
  public static let gridLayouts = "grid-layouts.json"

  /// The hub's summaries of the system widgets, per answer (`SystemCache`).
  public static let systemWidgets = "system-widgets.json"

  /// The forecasts of the calendar and weather widgets, per place (`WeatherCache`).
  public static let weather = "weather-widget.json"

  /// The device picker's last list (`DevicePickerStore`): one slot's list, not a section per slot.
  public static let devicePicker = "device-picker.json"

  /// Every file whose top level is `slot -> section`.
  public static let all = [levelDesigns, gridLayouts, systemWidgets, weather]
}

public enum SlotCaches {
  /// The App Group container named by the config; nil where there is none (a test host, an unsigned build).
  public static func directory(appGroup: String) -> URL? {
    appGroup.isEmpty ? nil : FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup)
  }

  /// Where a cache file keeps when each slot was last purged: `slot -> epoch seconds`. A save that read before that moment must
  /// not bring the section back (`SlotSectionFile.save`).
  static func purgeStamps(for file: URL) -> URL { file.appendingPathExtension("purged") }

  /// When `slot` was last purged from the cache at `file`; nil when never. Call it inside the file's coordination.
  static func purgedAt(slot: String, file: URL) -> TimeInterval? { stamps(for: file)[slot] }

  /// The stamps that can be compared with a read: one later than now was left by a clock that was ahead and has been put right
  /// since. It would refuse every read until that moment comes, so it is ignored.
  private static func stamps(for file: URL) -> [String: Double] {
    let stored = (try? Data(contentsOf: purgeStamps(for: file))).flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Double]
    let now = Date().timeIntervalSince1970
    return (stored ?? [:]).filter { $0.value <= now }
  }

  /// Stamps the purge of `slot` next to the cache at `file`; the kind of failure, or nil. Call it inside the file's coordination.
  private static func stamp(slot: PushSlot, file: URL, now: Date) -> String? {
    let stamps = stamps(for: file).merging([slot.id: now.timeIntervalSince1970]) { $1 }
    guard let data = try? JSONSerialization.data(withJSONObject: stamps) else { return "serialize" }
    do { try data.write(to: purgeStamps(for: file), options: .atomic) } catch { return "write" }
    return nil
  }

  /// Removes `slot`'s section from every cache file in `directory`, leaving the other servers' sections as they are, stamps the
  /// moment next to the file (a save that read before it is skipped, even when the file did not exist yet), and deletes the
  /// device picker's list when it was read under this slot, and the whole media-cache folder. The read-modify-write runs under the same file coordinator the
  /// caches write with. A failure is logged with its kind (no slot, no name) and never thrown: the credential is already
  /// gone, which is what matters.
  public static func purge(slot: PushSlot, directory: URL, now: Date = Date(), log: PushKitLog? = nil) {
    for name in SlotCacheFiles.all {
      let url = directory.appendingPathComponent(name)
      var error: NSError?
      var failure: String?
      NSFileCoordinator().coordinate(writingItemAt: url, options: .forMerging, error: &error) { target in
        failure = stamp(slot: slot, file: target, now: now)
        guard let data = try? Data(contentsOf: target),
          var root = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any], root[slot.id] != nil
        else { return }
        root[slot.id] = nil
        guard let rewritten = try? JSONSerialization.data(withJSONObject: root) else {
          failure = "serialize"
          return
        }
        do { try rewritten.write(to: target, options: .atomic) } catch { failure = "write" }
      }
      if error != nil { failure = "coordinate" }
      if let failure { log?.warning("slot cache not purged", ["file": name, "reason": failure]) }
    }
    purgeDevicePicker(slot: slot, directory: directory, log: log)
    purgeMediaCache(slot: slot, directory: directory.appendingPathComponent(MediaCache.relativeDirectory, isDirectory: true), now: now, log: log)
  }

  /// Every file of the media-cache folder goes: neither the media (`MediaCache`) nor the controls lists tell their slot, and
  /// what another server loses is only a cache. The stamp is kept beside the folder, where no prune of its files reaches it.
  private static func purgeMediaCache(slot: PushSlot, directory: URL, now: Date, log: PushKitLog?) {
    var error: NSError?
    var failure: String?
    NSFileCoordinator().coordinate(writingItemAt: directory, options: .forMerging, error: &error) { target in
      try? FileManager.default.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
      failure = stamp(slot: slot, file: target, now: now)
      let names = (try? FileManager.default.contentsOfDirectory(atPath: target.path)) ?? []
      for name in names {
        do { try FileManager.default.removeItem(at: target.appendingPathComponent(name)) } catch { failure = "remove" }
      }
    }
    if error != nil { failure = "coordinate" }
    if let failure { log?.warning("slot cache not purged", ["file": "media-cache", "reason": failure]) }
  }

  /// Runs `write` on the media-cache folder, under the coordination `purge` takes, unless `slot` (any slot when nil) was
  /// purged at or after `readAt`, the moment the credential of the read was loaded: what that read got is of a signed-out
  /// hub, and writing it would bring it back.
  static func writeMediaCache(_ directory: URL, purgeOf slot: PushSlot?, readAt: Date, _ write: () -> Void) {
    var error: NSError?
    NSFileCoordinator().coordinate(writingItemAt: directory, options: .forMerging, error: &error) { target in
      let purged = slot.map { purgedAt(slot: $0.id, file: target) } ?? stamps(for: target).values.max()
      if let purged, purged >= readAt.timeIntervalSince1970 { return }
      write()
    }
  }

  /// `device-picker.json` holds ONE slot's list of device names: gone when it is this slot's, left alone when it is another's.
  private static func purgeDevicePicker(slot: PushSlot, directory: URL, log: PushKitLog?) {
    let url = directory.appendingPathComponent(SlotCacheFiles.devicePicker)
    guard let data = try? Data(contentsOf: url),
      let root = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any], root["slot"] as? String == slot.id
    else { return }
    var error: NSError?
    var failure: String?
    NSFileCoordinator().coordinate(writingItemAt: url, options: .forDeleting, error: &error) { target in
      do { try FileManager.default.removeItem(at: target) } catch { failure = "remove" }
    }
    if error != nil { failure = "coordinate" }
    if let failure { log?.warning("slot cache not purged", ["file": SlotCacheFiles.devicePicker, "reason": failure]) }
  }
}

/// One cache file: `slot -> entry id -> the entry as the hub sent it`, each stamped with when it was stored. The designs and the
/// saved grids both keep their hub answers this way, so a second server never reads the first one's.
public struct SlotSectionFile {
  public static let stampKey = "cachedAt"
  private let url: URL

  public init(directory: URL, fileName: String) { url = directory.appendingPathComponent(fileName) }

  public func read() -> [String: [String: [String: Any]]] {
    guard let data = try? Data(contentsOf: url),
      let root = (try? JSONSerialization.jsonObject(with: data)) as? [String: [String: [String: Any]]]
    else { return [:] }
    return root
  }

  /// Merge `entries` into the slot's section (each stamped `now`), drop `removed`, and prune what nothing has asked for within
  /// `retention`. An entry another refresh stored after `readAt` is newer than what this one holds and is left alone. The
  /// read-modify-write runs under a file coordinator, so two refreshes writing at once do not lose each other's entries. A write
  /// that fails costs the next refresh a full answer, nothing else; it is logged, counts only (`what` names the cache, `count` what its entries are).
  public func save(
    slot: String, entries: [String: [String: Any]], removed: Set<String> = [], readAt: Date? = nil, now: Date = Date(),
    retention: TimeInterval, what: String, count: String, log: PushKitLog? = nil
  ) {
    var error: NSError?
    var failure: String?
    NSFileCoordinator().coordinate(writingItemAt: url, options: .forMerging, error: &error) { target in
      // The slot was purged after this refresh read: what it holds is the last server state, and writing it would bring back
      // what the sign-out removed.
      if let readAt, let purged = SlotCaches.purgedAt(slot: slot, file: target), purged >= readAt.timeIntervalSince1970 { return }
      var root = self.read()
      var section = root[slot] ?? [:]
      func newerThanRead(_ id: String) -> Bool {
        guard let readAt, let stamp = section[id]?[Self.stampKey] as? Double else { return false }
        return stamp > readAt.timeIntervalSince1970
      }
      for (id, raw) in entries where !newerThanRead(id) {
        var entry = raw
        entry[Self.stampKey] = now.timeIntervalSince1970
        section[id] = entry
      }
      for id in removed where !newerThanRead(id) { section[id] = nil }
      let oldest = now.timeIntervalSince1970 - retention
      section = section.filter { ($0.value[Self.stampKey] as? Double ?? now.timeIntervalSince1970) >= oldest }
      root[slot] = section
      guard let data = try? JSONSerialization.data(withJSONObject: root) else {
        failure = "serialize"
        return
      }
      do { try data.write(to: target, options: .atomic) } catch { failure = "write" }
    }
    if error != nil { failure = "coordinate" }
    if let failure { log?.warning("\(what) not saved", ["reason": failure, count: String(entries.count)]) }
  }
}
