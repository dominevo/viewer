import Foundation

// What the widgets keep per server in the App Group container (planning#1417, #1431): the level designs and the saved grids,
// one file each, one section per credential slot. A server whose credential is cleared or whose pairing is revoked must not
// leave its sections behind: they hold that server's device ids, names and designs. `RegistrationStore` calls `purge`.

public enum SlotCacheFiles {
  /// `deviceTiles.getDeviceDesigns` answers, per device (`LevelDesignCache`).
  public static let levelDesigns = "level-designs.json"
  /// The saved grids of the user, per grid (`GridLayoutCache`).
  public static let gridLayouts = "grid-layouts.json"

  /// Every file whose top level is `slot -> section`.
  public static let all = [levelDesigns, gridLayouts]
}

public enum SlotCaches {
  /// The App Group container named by the config; nil where there is none (a test host, an unsigned build).
  public static func directory(appGroup: String) -> URL? {
    appGroup.isEmpty ? nil : FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup)
  }

  /// Removes `slot`'s section from every cache file in `directory`, leaving the other servers' sections as they are. A file that
  /// is absent or holds nothing for the slot is not written. The read-modify-write runs under the same file coordinator the
  /// caches write with, so a refresh writing at the same time does not bring the section back from a stale read. A failure is
  /// logged with its kind (no slot, no name) and never thrown: the credential is already gone, which is what matters.
  public static func purge(slot: PushSlot, directory: URL, log: PushKitLog? = nil) {
    for name in SlotCacheFiles.all {
      let url = directory.appendingPathComponent(name)
      guard FileManager.default.fileExists(atPath: url.path) else { continue }
      var error: NSError?
      var failure: String?
      NSFileCoordinator().coordinate(writingItemAt: url, options: .forMerging, error: &error) { target in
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
