import Foundation
import Security
import WatchKit
import os

/// The watch's own keychain items (planning#1282): the installation id and the paired record with its bearer token.
/// Never UserDefaults, never logs. The items stay on this watch and are readable after the first unlock.
enum WatchKeychain {
  private static let service = WatchKeychainNames.service

  private static func query(_ account: String) -> [String: Any] {
    [
      kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
      kSecAttrAccount as String: account, kSecAttrSynchronizable as String: kCFBooleanFalse as Any,
    ]
  }

  static func read(_ account: String) -> Data? {
    var request = query(account)
    request[kSecReturnData as String] = kCFBooleanTrue
    request[kSecMatchLimit as String] = kSecMatchLimitOne
    var result: CFTypeRef?
    return SecItemCopyMatching(request as CFDictionary, &result) == errSecSuccess ? result as? Data : nil
  }

  /// `read` that keeps "no such item" apart from "could not read" (a locked keychain after a reboot answers an error).
  static func lookup(_ account: String) -> WatchVaultRead {
    var request = query(account)
    request[kSecReturnData as String] = kCFBooleanTrue
    request[kSecMatchLimit as String] = kSecMatchLimitOne
    var result: CFTypeRef?
    switch SecItemCopyMatching(request as CFDictionary, &result) {
    case errSecSuccess: return (result as? Data).map(WatchVaultRead.found) ?? .unreadable
    case errSecItemNotFound: return .missing
    default: return .unreadable
    }
  }

  @discardableResult
  static func write(_ data: Data, account: String) -> Bool {
    let update = SecItemUpdate(query(account) as CFDictionary, [kSecValueData as String: data] as CFDictionary)
    if update == errSecSuccess { return true }
    guard update == errSecItemNotFound else { return false }
    var add = query(account)
    add[kSecValueData as String] = data
    add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    return SecItemAdd(add as CFDictionary, nil) == errSecSuccess
  }

  static func remove(_ account: String) {
    SecItemDelete(query(account) as CFDictionary)
  }
}

/// The keychain as the pairing book's vault.
struct WatchKeychainVault: WatchPairingVault {
  func read(_ account: String) -> Data? { WatchKeychain.read(account) }
  func lookup(_ account: String) -> WatchVaultRead { WatchKeychain.lookup(account) }
  func write(_ data: Data, account: String) -> Bool { WatchKeychain.write(data, account: account) }
  func remove(_ account: String) { WatchKeychain.remove(account) }
}

extension Notification.Name {
  /// Posted before the active hub changes: whatever is live on the old hub ends first.
  static let watchHubWillSwitch = Notification.Name("dominevo.watch.hubWillSwitch")
}

/// What an authorised call came back with.
enum WatchHubResult {
  case response(Data, HTTPURLResponse)
  /// The hub said the credential is gone (or there is none): the watch is unpaired.
  case unpaired
  /// No hub address answered; the failure of the last address tried, when there was one.
  case unreachable(WatchNetFailure? = nil)
  /// A 2xx whose body is past the cap the caller named: it was not read.
  case oversize

  /// The answer as the pure half reads it (`WatchReview`, `WatchContent`).
  var reply: WatchReview.Reply {
    switch self {
    case .unpaired: return .unpaired
    case .unreachable: return .unreachable
    case .oversize: return .oversize
    case .response(let data, let http): return .response(status: http.statusCode, body: data)
    }
  }
}

extension WatchNetFailure {
  /// The failure of a thrown transport error: domain and code, and the path the URL loading system attached.
  static func from(_ error: Error) -> WatchNetFailure {
    let ns = error as NSError
    let path = ns.userInfo["_NSURLErrorNWPathKey"].map { String(describing: $0) }
    return .make(domain: ns.domain, code: ns.code, path: path)
  }

  /// A line for the log: codes and the path status, never a URL.
  var logLine: String {
    "kind \(String(describing: kind)) domain \(domain) code \(code) path \(pathStatus ?? "none")"
  }
}

/// The watch's hub client: redeems the phone's grant, keeps the credential fresh, reports, and makes the Bearer calls
/// of the live plane. The only writer of the keychain record. Logs name a device id and an outcome, nothing else.
actor WatchHub {
  static let shared = WatchHub()
  private static let installationAccount = "installation"
  private nonisolated let keeper = WatchPairingKeeper(vault: WatchKeychainVault()) { book in
    if let directory = WatchComplicationStore.appGroupDirectory() { WatchComplicationStore.finishMigration(of: book, in: directory) }
  }
  private let log = Logger(subsystem: "watch", category: "hub")
  private let session: URLSession
  private var lastReportAttemptMs: [String: Double] = [:]
  /// Per hub: the address that answered last, and the refresh in flight.
  private var preferredBase: [String: String] = [:]
  private var refreshing: [String: Task<WatchRefreshOutcome, Never>] = [:]
  /// Why the last credential refresh got no answer; the reason of an `.unreachable` that never reached a page fetch.
  private var lastRefreshFailure: WatchNetFailure?

  init() {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.timeoutIntervalForRequest = 15
    configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
    session = URLSession(configuration: configuration)
  }

  private static var nowMs: Double { Date().timeIntervalSince1970 * 1000 }

  /// Stable for the life of the install: made once, kept in the keychain. Nil when it cannot be kept: a fresh id on
  /// every call would register the watch as a new installation each time, so the caller fails instead.
  func installationId() -> String? {
    if let data = WatchKeychain.read(Self.installationAccount), let id = String(data: data, encoding: .utf8), !id.isEmpty {
      return id
    }
    let id = UUID().uuidString
    guard WatchKeychain.write(Data(id.utf8), account: Self.installationAccount) else {
      log.error("keychain write failed for the installation id")
      return nil
    }
    return id
  }

  // MARK: The paired hubs

  func book() -> WatchPairingBook {
    let (book, none) = keeper.loadChecked()
    if let directory = WatchComplicationStore.appGroupDirectory() {
      WatchComplicationStore.settle(book: book, none: none, in: directory)
    }
    return book
  }

  /// The record every screen reads: the active hub's.
  func record() -> WatchPairingRecord? { book().active }

  func record(for target: WatchHubTarget) -> WatchPairingRecord? { book().record(for: target) }

  /// Who a notification's calls go to (`WatchPairingBook.target`). Reads the keychain, so it can be asked anywhere.
  nonisolated func target(forBase base: String?) -> WatchHubTarget { keeper.load().target(forBase: base) }

  /// `target(forBase:)` with the active hub named: a notification of the active hub keeps going to that hub even when
  /// the app later shows another, and a recorded choice carries a hub id, never "whichever is active".
  nonisolated func resolvedTarget(forBase base: String?) -> WatchHubTarget {
    let book = keeper.load()
    let target = book.target(forBase: base)
    if target == .active, let id = book.activeHubId { return .hub(id) }
    return target
  }

  /// The hub the complications draw from. Reads the keychain, so it can be asked before the pairing was loaded.
  nonisolated func activeHubId() -> String? { keeper.load().activeHubId }

  /// The hub a notification's one-use code belongs to, or nil (`WatchPairingBook.hubId(namedBy:slot:)`).
  nonisolated func hubId(namedBy base: String?, slot: String?) -> String? { keeper.load().hubId(namedBy: base, slot: slot) }

  /// The complication snapshot of the hub a call is for: the same ids as that hub's devices, never another hub's.
  nonisolated func complicationStore(for target: WatchHubTarget) -> WatchComplicationStore? {
    guard let directory = WatchComplicationStore.appGroupDirectory() else { return nil }
    return WatchComplicationStore(directory: directory, hubId: keeper.load().record(for: target)?.hubId)
  }

  /// Writes the book and points the complications at the active hub's snapshot. False when the keychain refused.
  @discardableResult
  private func commit(_ book: WatchPairingBook) -> Bool {
    guard keeper.save(book) else {
      log.error("keychain write failed for the pairings")
      return false
    }
    if let directory = WatchComplicationStore.appGroupDirectory() {
      WatchComplicationStore.setActiveHub(book.activeHubId, in: directory)
    }
    return true
  }

  private func setCredential(_ credential: WatchCredential, hubId: String) -> Bool {
    var next = book()
    next.setCredential(credential, hubId: hubId)
    return commit(next)
  }

  /// Forgets one hub (`nil`: the active one). The first remaining hub becomes active, else the watch is unpaired.
  func unpair(hubId: String? = nil) async {
    var next = book()
    guard let id = hubId ?? next.activeHubId, let gone = next.record(hubId: id) else { return }
    let wasActive = id == next.activeHubId
    if wasActive { NotificationCenter.default.post(name: .watchHubWillSwitch, object: nil) }
    log.notice("unpaired device \(gone.deviceId, privacy: .public)")
    next.remove(hubId: id)
    commit(next)
    SystemCache.appGroup()?.forgetAll(slot: gone.systemSlot)
    await MainActor.run { WatchFavouritesModel.shared.forget(hubId: id, phoneKey: gone.phoneKey) }
    preferredBase[id] = nil
    await WatchPairingStatus.shared.load()
    if wasActive { WatchComplicationSync.reloadAll() }
  }

  /// The phone removed a hub it names by its own id.
  func unpair(phoneKey: String) async {
    guard let record = book().record(hubKey: phoneKey) else { return }
    await unpair(hubId: record.hubId)
  }

  /// The person picked another hub in the settings. Anything live on the old hub ends first.
  func select(hubId: String) async {
    var next = book()
    guard next.activeHubId != hubId, next.select(hubId: hubId) else { return }
    NotificationCenter.default.post(name: .watchHubWillSwitch, object: nil)
    guard commit(next) else { return }
    log.notice("active hub switched")
    await WatchPairingStatus.shared.load()
    WatchComplicationSync.reloadAll()
  }

  // MARK: Pairing

  private func facts(name: String) -> WatchHubWire.DeviceFacts {
    let device = WKInterfaceDevice.current()
    let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? ""
    return WatchHubWire.DeviceFacts(
      name: name, model: device.model, osName: device.systemName, osVersion: device.systemVersion, appVersion: version)
  }

  /// Redeems the grant against each address the phone named until one answers. The outcome name goes back to the phone.
  func redeem(_ grant: WatchPairingGrant) async -> String {
    guard let installation = installationId() else { return "failed" }
    var outcome = "unreachable"
    for hub in grant.hubs {
      guard let base = WatchHubWire.hubURL(hub) else {
        log.notice("hub address skipped: not https")
        continue
      }
      guard
        let request = WatchHubWire.pairRequest(
          hub: base, grant: grant.grant, installationId: installation, facts: facts(name: grant.name),
          replaceDeviceId: book().record(matchingBase: hub)?.deviceId)
      else { continue }
      let data: Data
      let http: HTTPURLResponse
      do {
        let (body, response) = try await session.data(for: request)
        guard let answered = response as? HTTPURLResponse else { continue }
        (data, http) = (body, answered)
      } catch {
        log.error("pairing redeem failed \(WatchNetFailure.from(error).logLine, privacy: .public)")
        continue
      }
      let answer = http.statusCode == 201 ? WatchHubWire.decodePair(data) : nil
      outcome = WatchHubWire.pairOutcome(status: http.statusCode, decoded: answer != nil)
      if let answer {
        // The grant is spent now: without the record kept the watch holds nothing, so say it failed.
        // Pairing adds the hub or refreshes its record; another hub's record is never touched, and the active hub stays.
        var next = book()
        next.add(
          WatchPairingRecord(
            deviceId: answer.deviceId, hubId: answer.hubId, hubName: answer.hubName,
            hubBase: base.absoluteString.trimmingCharacters(in: CharacterSet(charactersIn: "/")),
            mediaBase: answer.mediaBase, credential: answer.credential, phoneKey: grant.hubKey))
        guard commit(next) else { return "failed" }
        preferredBase[answer.hubId] = nil
        await WatchPairingStatus.shared.load()
        WatchComplicationSync.reloadAll()
        log.notice("paired device \(answer.deviceId, privacy: .public)")
        return outcome
      }
      break
    }
    log.notice("pairing outcome \(outcome, privacy: .public)")
    return outcome
  }

  // MARK: Credential

  /// Asks the hub for the next token when it is due (or `force`). One refresh at a time: callers that arrive while
  /// one is in flight wait for its outcome instead of spending the same token twice.
  @discardableResult
  func refreshIfDue(hub target: WatchHubTarget = .active, force: Bool = false) async -> WatchRefreshOutcome {
    guard let current = record(for: target) else { return .unpaired }
    let id = current.hubId
    guard force || WatchHubWire.refreshNeeded(current.credential, nowMs: Self.nowMs) else { return .refreshed }
    if let refreshing = refreshing[id] { return await refreshing.value }
    let task = Task {
      let outcome = await self.performRefresh(hubId: id)
      self.refreshing[id] = nil
      return outcome
    }
    refreshing[id] = task
    return await task.value
  }

  /// Every paired hub's credential, so one that is not shown does not run out unseen.
  func refreshAllIfDue() async {
    for record in book().records { await refreshIfDue(hub: .hub(record.hubId)) }
  }

  /// One refresh. Only a 401 unpairs; no answer, a 5xx or a body that does not decode keeps the record. Everything read
  /// after an await is read again, because another caller may have replaced the token meanwhile.
  private func performRefresh(hubId: String) async -> WatchRefreshOutcome {
    guard let current = record(for: .hub(hubId)) else { return .unpaired }
    lastRefreshFailure = nil
    for base in orderedBases(current) {
      guard let url = WatchHubWire.hubURL(base) else {
        log.notice("hub address skipped: not https")
        continue
      }
      guard let request = WatchHubWire.credentialRequest(hub: url, token: current.credential.token) else { continue }
      let data: Data
      let http: HTTPURLResponse
      do {
        let (body, response) = try await session.data(for: request)
        guard let answered = response as? HTTPURLResponse else { continue }
        (data, http) = (body, answered)
      } catch {
        let failure = WatchNetFailure.from(error)
        lastRefreshFailure = failure
        log.error("credential refresh failed \(failure.logLine, privacy: .public)")
        continue
      }
      lastRefreshFailure = nil
      let answer = http.statusCode == 200 ? WatchHubWire.decodeCredential(data) : nil
      switch WatchHubWire.refreshStep(
        status: http.statusCode, decoded: answer != nil, sentToken: current.credential.token,
        heldToken: record(for: .hub(hubId))?.credential.token)
      {
      case .unpair:
        await unpair(hubId: hubId)
        return .unpaired
      case .superseded:
        return .refreshed
      case .transient:
        return .transientFailure
      case .apply:
        guard var latest = record(for: .hub(hubId)), let answer else { return .transientFailure }
        switch answer {
        case .rotated(let next):
          latest.credential = next
          log.notice("credential rotated for device \(latest.deviceId, privacy: .public)")
        case .unchanged(let expiresAt):
          latest.credential = WatchCredential(
            token: latest.credential.token, expiresAt: expiresAt, refreshAfter: latest.credential.refreshAfter)
        }
        return setCredential(latest.credential, hubId: hubId) ? .refreshed : .transientFailure
      }
    }
    return .transientFailure
  }

  private func orderedBases(_ record: WatchPairingRecord) -> [String] {
    guard let preferred = preferredBase[record.hubId], record.liveBases.contains(preferred) else { return record.liveBases }
    return [preferred] + record.liveBases.filter { $0 != preferred }
  }

  // MARK: Report

  /// One report per activation, never closer than the hub's minimum gap.
  func report(foreground: Bool) async {
    for record in book().records { await report(hubId: record.hubId, foreground: foreground) }
  }

  private func report(hubId: String, foreground: Bool) async {
    guard let current = record(for: .hub(hubId)),
      WatchHubWire.reportAllowed(lastAttemptMs: lastReportAttemptMs[hubId], nowMs: Self.nowMs)
    else { return }
    lastReportAttemptMs[hubId] = Self.nowMs
    guard await refreshIfDue(hub: .hub(hubId)) != .unpaired, let installation = installationId() else { return }
    let device = WKInterfaceDevice.current()
    device.isBatteryMonitoringEnabled = true
    let level = device.batteryLevel
    let state = device.batteryState
    let body = WatchHubWire.ReportBody(
      installationId: installation, atMs: Self.nowMs, batteryPercent: level >= 0 ? Double(level) * 100 : nil,
      charging: level >= 0 ? (state == .charging || state == .full) : nil, foreground: foreground)
    let result = await authorized(hub: .hub(hubId)) { base, token in WatchHubWire.reportRequest(hub: base, token: token, report: body) }
    if case .response(let data, let http) = result {
      let answer = http.statusCode == 200 ? WatchHubWire.decodeReport(data) : nil
      log.notice("report device \(current.deviceId, privacy: .public) status \(http.statusCode, privacy: .public) accepted \(answer == .accepted, privacy: .public)")
    }
  }

  // MARK: Authorised calls

  /// One Bearer call against the paired hub's addresses. A token superseded by a refresh is replaced by the newer
  /// one once; any other 401 unpairs. A refresh that fails for a transient reason keeps the record: the call goes ahead with the
  /// held token while it is still valid, else it is `.unreachable`. Never logs the request.
  /// `maxBody` bounds a 2xx body: it is checked against `Content-Length` and counted while streaming, and a body past
  /// it is never buffered (`.oversize`).
  /// `plane: .controls` (the tRPC calls and the detection review's routes) never unpairs: a 401, with or without a stated
  /// reason, is retried once with a newer held token, and if it stands it comes back as the `.response`, for the caller to
  /// read as "not available here".
  ///
  /// `hub` names whose credential is used: the active hub by default, or the one a notification came from. Nothing
  /// else is ever read: a call never falls back to another hub's credential.
  ///
  /// `once`: a call the hub must not get twice. Another address is tried only while nothing can have left; an `.unreachable`
  /// then carries a failure that is not `neverLeft` when the request may have arrived, and none when it was never sent.
  func authorized(
    hub target: WatchHubTarget = .active, maxBody: Int? = nil, plane: WatchBearerPlane = .live, once: Bool = false,
    _ build: @Sendable (URL, String) -> URLRequest?
  ) async -> WatchHubResult {
    guard let hubId = record(for: target)?.hubId else { return .unpaired }
    switch await refreshIfDue(hub: .hub(hubId)) {
    case .unpaired: return .unpaired
    case .refreshed: break
    case .transientFailure:
      guard let held = record(for: .hub(hubId)), !held.credential.expired(nowMs: Self.nowMs) else {
        return .unreachable(once ? nil : lastRefreshFailure)
      }
    }
    guard var current = record(for: .hub(hubId)) else { return .unpaired }
    var lastFailure: WatchNetFailure?
    for base in orderedBases(current) {
      guard let url = WatchHubWire.hubURL(base) else {
        log.notice("hub address skipped: not https")
        continue
      }
      var attempts = 0
      while attempts < 2 {
        attempts += 1
        let sent = current.credential.token
        guard let request = build(url, sent) else { break }
        let outcome = await fetch(request, maxBody: maxBody)
        guard case .success(let fetched) = outcome else {
          if case .failure(let failure) = outcome {
            lastFailure = failure
            log.error("call failed \(failure.logLine, privacy: .public)")
            if once, !failure.neverLeft { return .unreachable(failure) }
          }
          break
        }
        let (data, http) = (fetched.data, fetched.http)
        let reason = http.statusCode == 401 ? WatchHubWire.decodeLiveRefusal(data, header: http.value(forHTTPHeaderField: "X-Live-Refusal"))?.reason : nil
        switch WatchHubWire.bearerVerdict(status: http.statusCode, refusalReason: reason, plane: plane) {
        case .ok, .other:
          preferredBase[hubId] = base
          return fetched.oversize ? .oversize : .response(data, http)
        case .rejected:
          if attempts < 2, WatchHubWire.retryWithoutRefresh(sentToken: sent, heldToken: record(for: .hub(hubId))?.credential.token),
            let next = record(for: .hub(hubId))
          {
            current = next
            continue
          }
          log.notice("controls call rejected status \(http.statusCode, privacy: .public)")
          return .response(data, http)
        case .unpaired:
          await unpair(hubId: hubId)
          return .unpaired
        case .staleToken:
          // The keychain may already hold the token that replaced this one; retry once with it, else re-pair.
          guard attempts < 2, WatchHubWire.retryWithoutRefresh(sentToken: sent, heldToken: record(for: .hub(hubId))?.credential.token),
            let next = record(for: .hub(hubId))
          else {
            await unpair(hubId: hubId)
            return .unpaired
          }
          current = next
        }
      }
    }
    return .unreachable(lastFailure ?? (once ? nil : lastRefreshFailure))
  }

  private struct Fetched {
    let data: Data
    let http: HTTPURLResponse
    let oversize: Bool
  }

  /// One request. Without `maxBody` the whole body is read. With it, a 2xx body is read as a stream and dropped the
  /// moment it passes the bound; any other status keeps only the first few KB (a refusal reason).
  private func fetch(_ request: URLRequest, maxBody: Int?) async -> Result<Fetched, WatchNetFailure> {
    let notHTTP = WatchNetFailure.make(domain: "watch", code: 0, path: nil)
    guard let maxBody else {
      do {
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else { return .failure(notHTTP) }
        return .success(Fetched(data: data, http: http, oversize: false))
      } catch {
        return .failure(.from(error))
      }
    }
    let bytes: URLSession.AsyncBytes
    let response: URLResponse
    do {
      (bytes, response) = try await session.bytes(for: request)
    } catch {
      return .failure(.from(error))
    }
    guard let http = response as? HTTPURLResponse else { return .failure(notHTTP) }
    let success = (200..<300).contains(http.statusCode)
    let bound = success ? maxBody : 4096
    if success, response.expectedContentLength > Int64(maxBody) {
      return .success(Fetched(data: Data(), http: http, oversize: true))
    }
    var body = WatchBodyAccumulator(bound: bound)
    do {
      for try await byte in bytes {
        guard body.push(byte) else {
          if success { return .success(Fetched(data: Data(), http: http, oversize: true)) }
          break
        }
      }
    } catch {
      return .failure(.from(error))
    }
    return .success(Fetched(data: body.finish(), http: http, oversize: false))
  }
}

/// What the watch screens show about the pairing: the paired hubs and which one is shown, nothing of a credential.
@MainActor
final class WatchPairingStatus: ObservableObject {
  static let shared = WatchPairingStatus()
  @Published private(set) var paired = false
  @Published private(set) var hubs: [WatchHubSummary] = []
  @Published private(set) var activeHubId: String?
  /// `activeHubId`, telling "not read yet" from "not paired": what the home is drawn for.
  @Published private(set) var shown = WatchShownHub.unknown

  func load() async {
    let book = await WatchHub.shared.book()
    paired = book.active != nil
    hubs = book.summaries
    activeHubId = book.activeHubId
    shown = .known(book.activeHubId)
    WatchNotificationInbox.shared.remember(hubId: book.activeHubId)
    WatchFavouritesModel.shared.follow(hubId: book.activeHubId, phoneKey: book.active?.phoneKey, sole: book.records.count == 1)
    ProbeLink.shared.reportPairingState(book)
  }
}
