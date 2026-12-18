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

/// What an authorised call came back with.
enum WatchHubResult {
  case response(Data, HTTPURLResponse)
  /// The hub said the credential is gone (or there is none): the watch is unpaired.
  case unpaired
  /// No hub address answered; the failure of the last address tried, when there was one.
  case unreachable(WatchNetFailure? = nil)
  /// A 2xx whose body is past the cap the caller named: it was not read.
  case oversize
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
  private static let pairingAccount = WatchKeychainNames.pairingAccount
  private let log = Logger(subsystem: "watch", category: "hub")
  private let session: URLSession
  private var lastReportAttemptMs: Double?
  private var preferredBase: String?
  private var refreshing: Task<WatchRefreshOutcome, Never>?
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

  func record() -> WatchPairingRecord? {
    WatchKeychain.read(Self.pairingAccount).flatMap { try? JSONDecoder().decode(WatchPairingRecord.self, from: $0) }
  }

  @discardableResult
  private func store(_ record: WatchPairingRecord) -> Bool {
    guard let data = try? JSONEncoder().encode(record), WatchKeychain.write(data, account: Self.pairingAccount) else {
      log.error("keychain write failed for device \(record.deviceId, privacy: .public)")
      return false
    }
    return true
  }

  func unpair() async {
    if let id = record()?.deviceId { log.notice("unpaired device \(id, privacy: .public)") }
    WatchKeychain.remove(Self.pairingAccount)
    preferredBase = nil
    await WatchPairingStatus.shared.set(paired: false)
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
    let replace = record()?.deviceId
    var outcome = "unreachable"
    for hub in grant.hubs {
      guard let base = WatchHubWire.hubURL(hub) else {
        log.notice("hub address skipped: not https")
        continue
      }
      guard
        let request = WatchHubWire.pairRequest(
          hub: base, grant: grant.grant, installationId: installation, facts: facts(name: grant.name),
          replaceDeviceId: replace)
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
        guard
          store(
            WatchPairingRecord(
              deviceId: answer.deviceId, hubId: answer.hubId, hubName: answer.hubName,
              hubBase: base.absoluteString.trimmingCharacters(in: CharacterSet(charactersIn: "/")),
              mediaBase: answer.mediaBase, credential: answer.credential))
        else { return "failed" }
        preferredBase = nil
        await WatchPairingStatus.shared.set(paired: true)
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
  func refreshIfDue(force: Bool = false) async -> WatchRefreshOutcome {
    guard let current = record() else { return .unpaired }
    guard force || WatchHubWire.refreshNeeded(current.credential, nowMs: Self.nowMs) else { return .refreshed }
    if let refreshing { return await refreshing.value }
    let task = Task {
      let outcome = await self.performRefresh()
      self.refreshing = nil
      return outcome
    }
    refreshing = task
    return await task.value
  }

  /// One refresh. Only a 401 unpairs; no answer, a 5xx or a body that does not decode keeps the record. Everything read
  /// after an await is read again, because another caller may have replaced the token meanwhile.
  private func performRefresh() async -> WatchRefreshOutcome {
    guard let current = record() else { return .unpaired }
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
        heldToken: record()?.credential.token)
      {
      case .unpair:
        await unpair()
        return .unpaired
      case .superseded:
        return .refreshed
      case .transient:
        return .transientFailure
      case .apply:
        guard var latest = record(), let answer else { return .transientFailure }
        switch answer {
        case .rotated(let next):
          latest.credential = next
          log.notice("credential rotated for device \(latest.deviceId, privacy: .public)")
        case .unchanged(let expiresAt):
          latest.credential = WatchCredential(
            token: latest.credential.token, expiresAt: expiresAt, refreshAfter: latest.credential.refreshAfter)
        }
        return store(latest) ? .refreshed : .transientFailure
      }
    }
    return .transientFailure
  }

  private func orderedBases(_ record: WatchPairingRecord) -> [String] {
    guard let preferredBase, record.liveBases.contains(preferredBase) else { return record.liveBases }
    return [preferredBase] + record.liveBases.filter { $0 != preferredBase }
  }

  // MARK: Report

  /// One report per activation, never closer than the hub's minimum gap.
  func report(foreground: Bool) async {
    guard let current = record(), WatchHubWire.reportAllowed(lastAttemptMs: lastReportAttemptMs, nowMs: Self.nowMs) else {
      return
    }
    lastReportAttemptMs = Self.nowMs
    guard await refreshIfDue() != .unpaired, let installation = installationId() else { return }
    let device = WKInterfaceDevice.current()
    device.isBatteryMonitoringEnabled = true
    let level = device.batteryLevel
    let state = device.batteryState
    let body = WatchHubWire.ReportBody(
      installationId: installation, atMs: Self.nowMs, batteryPercent: level >= 0 ? Double(level) * 100 : nil,
      charging: level >= 0 ? (state == .charging || state == .full) : nil, foreground: foreground)
    let result = await authorized { base, token in WatchHubWire.reportRequest(hub: base, token: token, report: body) }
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
  /// `plane: .controls` (the tRPC calls) never unpairs: a 401 is retried once with a newer held token, and if it stands
  /// it comes back as the `.response`, for the caller to read as "controls not available".
  func authorized(
    maxBody: Int? = nil, plane: WatchBearerPlane = .live, _ build: @Sendable (URL, String) -> URLRequest?
  ) async -> WatchHubResult {
    switch await refreshIfDue() {
    case .unpaired: return .unpaired
    case .refreshed: break
    case .transientFailure:
      guard let held = record(), !held.credential.expired(nowMs: Self.nowMs) else {
        return .unreachable(lastRefreshFailure)
      }
    }
    guard var current = record() else { return .unpaired }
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
          }
          break
        }
        let (data, http) = (fetched.data, fetched.http)
        let reason = http.statusCode == 401 ? WatchHubWire.decodeLiveRefusal(data, header: http.value(forHTTPHeaderField: "X-Live-Refusal"))?.reason : nil
        switch WatchHubWire.bearerVerdict(status: http.statusCode, refusalReason: reason, plane: plane) {
        case .ok, .other:
          preferredBase = base
          return fetched.oversize ? .oversize : .response(data, http)
        case .rejected:
          if attempts < 2, WatchHubWire.retryWithoutRefresh(sentToken: sent, heldToken: record()?.credential.token),
            let next = record()
          {
            current = next
            continue
          }
          log.notice("controls call rejected status \(http.statusCode, privacy: .public)")
          return .response(data, http)
        case .unpaired:
          await unpair()
          return .unpaired
        case .staleToken:
          // The keychain may already hold the token that replaced this one; retry once with it, else re-pair.
          guard attempts < 2, WatchHubWire.retryWithoutRefresh(sentToken: sent, heldToken: record()?.credential.token),
            let next = record()
          else {
            await unpair()
            return .unpaired
          }
          current = next
        }
      }
    }
    return .unreachable(lastFailure ?? lastRefreshFailure)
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

/// What the watch screens show about the pairing: a flag, nothing about the credential.
@MainActor
final class WatchPairingStatus: ObservableObject {
  static let shared = WatchPairingStatus()
  @Published private(set) var paired = false

  func set(paired: Bool) {
    self.paired = paired
    Task { ProbeLink.shared.reportPairingState(await WatchHub.shared.record()) }
  }

  func load() async {
    let record = await WatchHub.shared.record()
    paired = record != nil
    ProbeLink.shared.reportPairingState(record)
  }
}
