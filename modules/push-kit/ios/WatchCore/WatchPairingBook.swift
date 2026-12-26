import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// Every hub the watch is paired with, and which one the app shows (planning#1391 phase 2). One hub at a time: the
/// active record is what every call, tile, complication and the walkie read; the others are only kept, refreshed and
/// switched to. A pure value: the keychain, the app group and the UI live elsewhere.
///
/// The records are keyed by `hubId`. Pairing adds a hub or refreshes its record and never removes another; the first
/// paired hub becomes active and pairing a second one does not switch.
public struct WatchPairingBook: Codable, Equatable {
  public private(set) var records: [WatchPairingRecord]
  public private(set) var activeHubId: String?

  public init(records: [WatchPairingRecord] = [], activeHubId: String? = nil) {
    var seen = Set<String>()
    // The last record of a hub wins; the order of first appearance is kept.
    let unique = records.reversed().filter { seen.insert($0.hubId).inserted }.reversed()
    self.records = Array(unique)
    self.activeHubId = unique.contains { $0.hubId == activeHubId } ? activeHubId : unique.first?.hubId
  }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    self.init(
      records: try c.decode([WatchPairingRecord].self, forKey: .records),
      activeHubId: try c.decodeIfPresent(String.self, forKey: .activeHubId))
  }

  public var isEmpty: Bool { records.isEmpty }

  /// The record every call uses; nil when the watch is unpaired.
  public var active: WatchPairingRecord? { activeHubId.flatMap(record(hubId:)) }

  public func record(hubId: String) -> WatchPairingRecord? { records.first { $0.hubId == hubId } }

  /// The record the phone named when it pairs a hub (`hubKey`): how the phone says "that one" without knowing the
  /// hub's own id.
  public func record(hubKey: String) -> WatchPairingRecord? { records.first { $0.phoneKey == hubKey } }

  /// The one record whose addresses include `base`'s origin. Nil when several do: the address does not say which hub is meant.
  public func record(matchingBase base: String) -> WatchPairingRecord? {
    guard let origin = Self.origin(base) else { return nil }
    let matches = records.filter { record in record.liveBases.contains { Self.origin($0) == origin } }
    return matches.count == 1 ? matches.first : nil
  }

  /// Who a call from a notification goes to. A notification that names no hub follows the active one. One that names a
  /// hub goes to the record holding that address; when none does and the watch holds one hub only, that hub (the push
  /// may name another address of it); with several, to nobody: another hub's credential must never carry its calls.
  public func target(forBase base: String?) -> WatchHubTarget {
    guard let base, !base.isEmpty else { return .active }
    if let matched = record(matchingBase: base) { return .hub(matched.hubId) }
    return records.count == 1 ? .active : .none
  }

  /// The hub a notification's one-use code belongs to, or nil: the one record at the very address the notification names and
  /// whose phone id (`phoneKey`) is the one its push slot was made from. The address alone does not tell: the phone may know a
  /// hub this watch does not, at the same address of another home's network. The legacy slot, and a record without the
  /// phone's id, name no hub.
  public func hubId(namedBy base: String?, slot: String?) -> String? {
    guard let slot, let match = base.flatMap(record(matchingBase:)), let key = match.phoneKey, PushSlot.hub(key: key).id == slot
    else { return nil }
    return match.hubId
  }

  public func record(for target: WatchHubTarget) -> WatchPairingRecord? {
    switch target {
    case .active: return active
    case .hub(let id): return record(hubId: id)
    case .none: return nil
    }
  }

  /// Adds the hub, or refreshes its record (the same position, the same active hub).
  public mutating func add(_ record: WatchPairingRecord) {
    if let index = records.firstIndex(where: { $0.hubId == record.hubId }) {
      var next = record
      // A record paired again without the phone's id keeps the one it had.
      if next.phoneKey == nil { next.phoneKey = records[index].phoneKey }
      records[index] = next
    } else {
      records.append(record)
    }
    if active == nil { activeHubId = record.hubId }
  }

  /// A refreshed credential for one hub; nothing when that hub is gone.
  public mutating func setCredential(_ credential: WatchCredential, hubId: String) {
    guard let index = records.firstIndex(where: { $0.hubId == hubId }) else { return }
    records[index].credential = credential
  }

  /// Forgets a hub. When it was the active one, the first remaining becomes active.
  public mutating func remove(hubId: String) {
    records.removeAll { $0.hubId == hubId }
    if activeHubId == hubId || active == nil { activeHubId = records.first?.hubId }
  }

  /// Makes a paired hub the active one; false when the watch holds no such hub.
  @discardableResult
  public mutating func select(hubId: String) -> Bool {
    guard record(hubId: hubId) != nil else { return false }
    activeHubId = hubId
    return true
  }

  /// What the hub list draws: the hub's name, else the host of its address.
  public var summaries: [WatchHubSummary] {
    records.map { record in
      WatchHubSummary(
        hubId: record.hubId, title: record.hubName.isEmpty ? (Self.host(record.hubBase) ?? record.hubBase) : record.hubName,
        isActive: record.hubId == activeHubId)
    }
  }

  private static func origin(_ address: String) -> String? {
    guard let url = URL(string: address), let scheme = url.scheme?.lowercased(), let host = url.host?.lowercased() else { return nil }
    return url.port.map { "\(scheme)://\(host):\($0)" } ?? "\(scheme)://\(host)"
  }

  private static func host(_ address: String) -> String? { URL(string: address)?.host }

  public static func decode(_ data: Data) -> WatchPairingBook? { try? JSONDecoder().decode(WatchPairingBook.self, from: data) }
  public func encode() -> Data? { try? JSONEncoder().encode(self) }
}

/// Which hub a call is for: the one the watch shows, one named, or none (a notification from a hub this watch is not
/// paired with).
public enum WatchHubTarget: Hashable, Sendable {
  case active
  case hub(String)
  case none
}

public struct WatchHubSummary: Equatable, Identifiable {
  public let hubId: String
  public let title: String
  public let isActive: Bool
  public var id: String { hubId }
}

// MARK: Storage

/// The keychain, as the book needs it; a dictionary in tests.
public enum WatchVaultRead: Equatable {
  case found(Data)
  /// The keychain answered: there is no such item.
  case missing
  /// The keychain could not be read (locked after a reboot, a transient error): says nothing about the item.
  case unreadable
}

public protocol WatchPairingVault {
  func read(_ account: String) -> Data?
  /// `read` that tells "no item" from "could not read". A vault that cannot tell reads every nil as missing.
  func lookup(_ account: String) -> WatchVaultRead
  func write(_ data: Data, account: String) -> Bool
  func remove(_ account: String)
}

extension WatchPairingVault {
  public func lookup(_ account: String) -> WatchVaultRead { read(account).map(WatchVaultRead.found) ?? .missing }
}

/// Where the book lives: ONE keychain item with the same protection the single record had (after first unlock, this
/// watch only, never synchronised), read and written whole so the list and the active hub never disagree.
public struct WatchPairingKeeper {
  private let vault: WatchPairingVault

  /// Told once, after the old record was folded into the book AND the book was stored: the app points the complications
  /// at that hub there (the widget process never migrates, it only reads).
  private let didMigrate: (WatchPairingBook) -> Void

  public init(vault: WatchPairingVault, didMigrate: @escaping (WatchPairingBook) -> Void = { _ in }) {
    self.vault = vault
    self.didMigrate = didMigrate
  }

  /// The book a READ-ONLY reader (the complications) sees from the two stored items: the book, else the old single
  /// record as a book of one. Nothing is written or deleted.
  public static func stored(book: Data?, legacy: Data?) -> WatchPairingBook {
    if let book { return WatchPairingBook.decode(book) ?? WatchPairingBook() }
    guard let legacy, let record = try? JSONDecoder().decode(WatchPairingRecord.self, from: legacy) else { return WatchPairingBook() }
    return WatchPairingBook(records: [record], activeHubId: record.hubId)
  }

  /// The book. The one place that reads the record of the version before hubs were listed (`legacyPairingAccount`):
  /// a watch paired by that version keeps its pairing, the record is folded into the book and the old item is deleted.
  public func load() -> WatchPairingBook { loadChecked().book }

  /// The book, and whether the keychain ANSWERED that there is no pairing at all (neither item): a keychain that cannot
  /// be read yet is an empty book too, but not "unpaired".
  public func loadChecked() -> (book: WatchPairingBook, none: Bool) {
    switch vault.lookup(WatchKeychainNames.pairingsAccount) {
    case .found(let data): return (WatchPairingBook.decode(data) ?? WatchPairingBook(), false)
    case .unreadable: return (WatchPairingBook(), false)
    case .missing: break
    }
    let legacy: Data?
    switch vault.lookup(WatchKeychainNames.legacyPairingAccount) {
    case .found(let data): legacy = data
    case .unreadable: return (WatchPairingBook(), false)
    case .missing: return (WatchPairingBook(), true)
    }
    let book = Self.stored(book: nil, legacy: legacy)
    // A failed write keeps the old item readable; the next successful save (or an empty book) deletes it.
    if !book.isEmpty, save(book) { didMigrate(book) }
    return (book, false)
  }

  @discardableResult
  public func save(_ book: WatchPairingBook) -> Bool {
    // The old item never outlives a save: an unpaired hub's token must not stay behind in it, and the next load must
    // not adopt it again.
    guard !book.isEmpty else {
      vault.remove(WatchKeychainNames.pairingsAccount)
      vault.remove(WatchKeychainNames.legacyPairingAccount)
      return true
    }
    guard let data = book.encode(), vault.write(data, account: WatchKeychainNames.pairingsAccount) else { return false }
    vault.remove(WatchKeychainNames.legacyPairingAccount)
    return true
  }
}
