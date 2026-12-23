import Dispatch
import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// Naming the picks of a configuration (planning#1443). The system asks for it before every timeline of a configured
/// widget, so it is never the full read of the hub (`read`: the sections, then the tile of every device). The list
/// already held under the slot answers whatever its age; only the picks it does not name are asked of the hub, in one
/// bounded `getTiles`, and what that says is remembered by the process, apart from the list: it is never written to the
/// cache and never makes the list fresh.
extension DevicePickerCatalog {
  /// The most the one request of a lookup may take, whatever the transport is doing (`HubLookup.bounded`).
  public static let lookupTimeout = HubLookup.bound
  /// How long what the hub said of one asked device (its tile, or that it names none) is believed without asking again.
  public static let missWindow = HubLookup.missWindow
  /// How long a lookup the hub did not answer is left alone, so an unreachable hub is not waited for on every redraw.
  public static let retryWindow = HubLookup.retryWindow
  /// A lookup that asked nothing of the hub writes its line once per this long (one that asked always does).
  public static let logWindow = HubLookup.logWindow

  /// The credential a lookup may ASK with: the one in hand only when it is the pick's own hub's. The held list is read
  /// under the pick's slot whether or not there is one, so a signed-out or expired hub still names its picks from the
  /// list it last gave, and no other hub's credential is ever sent a pick's id.
  public static func askingCredentials(_ credentials: ApiCredentials?, heldFor slot: String?, pickSlot: String) -> ApiCredentials? {
    slot == pickSlot ? credentials : nil
  }

  /// The names of the picked devices of the signed-in hub. A pick nothing names (another hub's, one the hub no longer
  /// shows, or an unreachable hub with no list held) is simply absent: the caller keeps its id, so the configuration is
  /// never emptied. A child of a container keeps "<container> › <child>" from the held list; one named by its tile alone
  /// has only its own name (a tile does not say which container holds it).
  public static func resolve(
    picked: [String], credentials: ApiCredentials?, slot: String?, http: HTTPSending, cache: DevicePickerCache?,
    log: PushKitLog?, languages: [String] = Locale.preferredLanguages, memo: DevicePickerMemo? = nil, now: Date = Date(),
    bound: TimeInterval = lookupTimeout
  ) async -> [DevicePick: String] {
    await lookup(
      picked: picked, credentials: credentials, slot: slot, http: http, cache: cache, log: log, languages: languages, memo: memo,
      now: now, bound: bound,
      held: { entries in Dictionary(entries.map { ($0.id, $0.name) }, uniquingKeysWith: { first, _ in first }) },
      asked: { $0.name })
  }

  /// The picked containers of the signed-in hub. The held list names every container it knows, one with no tile of its
  /// own included (by its children); a container it does not name is asked by its own tile.
  public static func resolveContainers(
    picked: [String], credentials: ApiCredentials?, slot: String?, http: HTTPSending, cache: DevicePickerCache?,
    log: PushKitLog?, languages: [String] = Locale.preferredLanguages, memo: DevicePickerMemo? = nil, now: Date = Date(),
    bound: TimeInterval = lookupTimeout
  ) async -> [DevicePick: DevicePickerContainer] {
    await lookup(
      picked: picked, credentials: credentials, slot: slot, http: http, cache: cache, log: log, languages: languages, memo: memo,
      now: now, bound: bound,
      held: { entries in Dictionary(containers(entries).map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first }) },
      asked: { DevicePickerContainer(id: $0.id, name: $0.name, icon: $0.icon) })
  }

  private static func lookup<Value>(
    picked: [String], credentials: ApiCredentials?, slot: String?, http: HTTPSending, cache: DevicePickerCache?,
    log: PushKitLog?, languages: [String], memo: DevicePickerMemo?, now: Date, bound: TimeInterval,
    held fromHeld: ([DevicePickerEntry]) -> [Int: Value], asked fromTile: (DevicePickerEntry) -> Value
  ) async -> [DevicePick: Value] {
    let started = DispatchTime.now().uptimeNanoseconds
    var seen = Set<Int>()
    let own = picked.compactMap { DevicePick(id: $0) }.filter { $0.slot == slot && seen.insert($0.deviceId).inserted }.map(\.deviceId)
    let list = held(slot: slot, cache: cache, memo: memo)
    let known = fromHeld(list?.file.entries ?? [])
    let answer = await ask(
      own.filter { known[$0] == nil }, credentials: credentials, slot: slot, http: http, languages: languages, memo: memo, now: now,
      bound: bound)

    var found: [DevicePick: Value] = [:]
    var heldCount = 0
    var namedCount = 0
    if let slot {
      for id in own {
        if let value = known[id] {
          found[DevicePick(slot: slot, deviceId: id)] = value
          heldCount += 1
        } else if let entry = answer.entries[id] {
          found[DevicePick(slot: slot, deviceId: id)] = fromTile(entry)
          namedCount += 1
        }
      }
    }
    let unresolved = picked.filter { id in DevicePick(id: id).flatMap { found[$0] } == nil }.count
    if answer.requested > 0 || memo?.lookupLineDue(slot: slot ?? "", now: now, window: logWindow) ?? true {
      let origin = (list.map { $0.fromMemo ? "memo" : "file" } ?? "none") + (answer.requested > 0 ? "+hub" : "")
      let metadata: [String: Any] = [
        "picks": picked.count, "held": heldCount, "asked": answer.requested, "named": namedCount, "unresolved": unresolved,
        "ms": Int((DispatchTime.now().uptimeNanoseconds - started) / 1_000_000), "origin": origin,
      ]
      if unresolved > 0 { log?.warning("device picker lookup", metadata) } else { log?.info("device picker lookup", metadata) }
      log?.flush()
    }
    return found
  }

  private struct Asked {
    /// The asked devices the hub (now, or within `missWindow`) gave a tile for.
    var entries: [Int: DevicePickerEntry] = [:]
    /// How many ids the one request carried; 0 when the hub was not asked.
    var requested = 0
  }

  /// The tiles of `ids` alone: what the process still remembers of each, then ONE request for the others (the first
  /// `batchLimit` of them; a widget holds far fewer). No credential: nothing is asked and nothing is remembered.
  private static func ask(
    _ ids: [Int], credentials: ApiCredentials?, slot: String?, http: HTTPSending, languages: [String], memo: DevicePickerMemo?,
    now: Date, bound: TimeInterval
  ) async -> Asked {
    guard let slot, !ids.isEmpty else { return Asked() }
    var asked = Asked()
    var pending: [Int] = []
    for id in ids {
      guard let remembered = memo?.looked(slot: slot, id: id, now: now) else {
        pending.append(id)
        continue
      }
      if let entry = remembered.entry { asked.entries[id] = entry }
    }
    let batch = Array(pending.prefix(WatchTilesWire.batchLimit))
    guard !batch.isEmpty, let credentials, !credentials.isExpired(at: now) else { return asked }
    asked.requested = batch.count
    let locale = WatchTilesWire.locale(preferredLanguages: languages)
    let answer = await HubLookup.bounded(bound) {
      await tileBatch(batch, credentials: credentials, http: http, locale: locale, timeout: bound)
    }
    var learned: [Int: DevicePickerMemo.Looked] = [:]
    switch answer {
    case .tiles(let tiles)?:
      for id in batch {
        let entry = tiles[id].map { DevicePickerEntry(id: id, name: $0.name, icon: $0.icon) }
        if let entry { asked.entries[id] = entry }
        learned[id] = DevicePickerMemo.Looked(entry: entry, until: now.addingTimeInterval(missWindow))
      }
    case .failed?, nil:
      // Not answered, refused, or past the bound: the picks keep their ids, and the hub is left alone for a while.
      for id in batch { learned[id] = DevicePickerMemo.Looked(entry: nil, until: now.addingTimeInterval(retryWindow)) }
    }
    memo?.remember(slot: slot, looked: learned, now: now)
    return asked
  }
}
