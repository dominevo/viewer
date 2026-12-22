import Foundation
import Security

/// The widget's own read of the hub (planning#1242 S3a): the same paired credential the watch app holds, read from the
/// shared keychain group, and the same request builders and decoders as the app. READ ONLY: the widget never refreshes,
/// rewrites, unpairs or deletes the credential. A missing or expired credential, or a hub that refuses, is simply "no
/// answer", and the complication draws from the snapshot marked unknown once it is old.
enum WatchWidgetHub {
  private static let session: URLSession = {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.timeoutIntervalForRequest = 10
    configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
    return URLSession(configuration: configuration)
  }()

  /// Most ids a picker listing reads: three hub batches.
  static let listingLimit = WatchTilesWire.batchLimit * 3

  /// The active hub's record; nil when there is none or it cannot be read.
  static func record() -> WatchPairingRecord? {
    WatchPairingKeeper.stored(book: read(WatchKeychainNames.pairingsAccount), legacy: read(WatchKeychainNames.legacyPairingAccount)).active
  }

  /// One keychain item, read only. The old single record is read too (never migrated here): a watch updated but not
  /// opened yet still draws its complications.
  private static func read(_ account: String) -> Data? {
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: WatchKeychainNames.service,
      kSecAttrAccount as String: account, kSecAttrSynchronizable as String: kCFBooleanFalse as Any,
      kSecReturnData as String: kCFBooleanTrue as Any, kSecMatchLimit as String: kSecMatchLimitOne,
    ]
    var result: CFTypeRef?
    guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess else { return nil }
    return result as? Data
  }

  /// The credential the engine's hub sources read with (planning#1410): the paired token against the first live address.
  /// Nil when the watch is not paired or the credential expired: every value then draws its empty state.
  static func credentials() -> ApiCredentials? {
    guard let record = record(), !record.credential.expired(nowMs: Date().timeIntervalSince1970 * 1000),
      let base = record.liveBases.compactMap(WatchHubWire.hubURL).first
    else { return nil }
    return ApiCredentials(
      endpoint: base, token: record.credential.token, expiresAt: Date(timeIntervalSince1970: record.credential.expiresAt / 1000))
  }

  /// One Bearer GET against the hub's addresses, the first that answers. Nil when there is no usable credential or no
  /// address answered; any HTTP status (a refusal included) comes back for the decoder to judge.
  private static func get(_ build: (URL, String) -> URLRequest?) async -> (status: Int, data: Data)? {
    guard let record = record(), !record.credential.expired(nowMs: Date().timeIntervalSince1970 * 1000) else { return nil }
    for base in record.liveBases {
      guard let url = WatchHubWire.hubURL(base), let request = build(url, record.credential.token),
        let (data, response) = try? await session.data(for: request), let http = response as? HTTPURLResponse
      else { continue }
      return (http.statusCode, data)
    }
    return nil
  }

  /// The tiles of `ids` (one batch), or nil when the read did not give an answer for each of them.
  static func tiles(_ ids: [Int]) async -> [WatchTile?]? {
    guard !ids.isEmpty, ids.count <= WatchTilesWire.batchLimit else { return nil }
    let locale = WatchTilesWire.locale()
    guard
      let answer = await get({ base, token in
        WatchTilesWire.batchRequest(hub: base, token: token, deviceIds: ids, locale: locale, ifChangedSince: nil)
      })
    else { return nil }
    guard case .tiles(let list, _) = WatchTilesWire.decodeBatch(status: answer.status, data: answer.data, expected: ids.count)
    else { return nil }
    return list
  }

  static func sections() async -> WatchSections? {
    guard let answer = await get({ base, token in WatchTilesWire.sectionsRequest(hub: base, token: token) }) else { return nil }
    guard case .sections(let sections) = WatchTilesWire.decodeSections(status: answer.status, data: answer.data) else { return nil }
    return sections
  }
}
