import Foundation
import Security
import WatchKit
import os

/// The watch's own keychain items (planning#1282): the installation id and the paired record with its bearer token.
/// Never UserDefaults, never logs. The items stay on this watch and are readable after the first unlock.
enum WatchKeychain {
  private static let service = "dominevo.watch"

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
  /// No hub address answered.
  case unreachable
}

/// The watch's hub client: redeems the phone's grant, keeps the credential fresh, reports, and makes the Bearer calls
/// of the live plane. The only writer of the keychain record. Logs name a device id and an outcome, nothing else.
actor WatchHub {
  static let shared = WatchHub()
  private static let installationAccount = "installation"
  private static let pairingAccount = "pairing"
  private let log = Logger(subsystem: "watch", category: "hub")
  private let session: URLSession
  private var lastReportAttemptMs: Double?
  private var preferredBase: String?

  init() {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.timeoutIntervalForRequest = 15
    configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
    session = URLSession(configuration: configuration)
  }

  private static var nowMs: Double { Date().timeIntervalSince1970 * 1000 }

  /// Stable for the life of the install: made once, kept in the keychain.
  func installationId() -> String {
    if let data = WatchKeychain.read(Self.installationAccount), let id = String(data: data, encoding: .utf8), !id.isEmpty {
      return id
    }
    let id = UUID().uuidString
    WatchKeychain.write(Data(id.utf8), account: Self.installationAccount)
    return id
  }

  func record() -> WatchPairingRecord? {
    WatchKeychain.read(Self.pairingAccount).flatMap { try? JSONDecoder().decode(WatchPairingRecord.self, from: $0) }
  }

  private func store(_ record: WatchPairingRecord) {
    guard let data = try? JSONEncoder().encode(record), WatchKeychain.write(data, account: Self.pairingAccount) else {
      log.error("keychain write failed for device \(record.deviceId, privacy: .public)")
      return
    }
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
    let installation = installationId()
    let replace = record()?.deviceId
    var outcome = "unreachable"
    for hub in grant.hubs {
      guard let base = WatchHubWire.hubURL(hub),
        let request = WatchHubWire.pairRequest(
          hub: base, grant: grant.grant, installationId: installation, facts: facts(name: grant.name),
          replaceDeviceId: replace)
      else { continue }
      guard let (data, response) = try? await session.data(for: request), let http = response as? HTTPURLResponse else {
        continue
      }
      let answer = http.statusCode == 201 ? WatchHubWire.decodePair(data) : nil
      outcome = WatchHubWire.pairOutcome(status: http.statusCode, decoded: answer != nil)
      if let answer {
        store(
          WatchPairingRecord(
            deviceId: answer.deviceId, hubId: answer.hubId, hubName: answer.hubName,
            hubBase: base.absoluteString.trimmingCharacters(in: CharacterSet(charactersIn: "/")),
            mediaBase: answer.mediaBase, credential: answer.credential))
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

  /// Asks the hub for the next token when it is due (or `force`). A 401 unpairs; any other failure keeps what is held.
  @discardableResult
  func refreshIfDue(force: Bool = false) async -> Bool {
    guard var current = record() else { return false }
    guard force || WatchHubWire.refreshNeeded(current.credential, nowMs: Self.nowMs) else { return true }
    for base in orderedBases(current) {
      guard let url = WatchHubWire.hubURL(base), let request = WatchHubWire.credentialRequest(hub: url, token: current.credential.token),
        let (data, response) = try? await session.data(for: request), let http = response as? HTTPURLResponse
      else { continue }
      if http.statusCode == 401 {
        await unpair()
        return false
      }
      guard http.statusCode == 200, let answer = WatchHubWire.decodeCredential(data) else { return true }
      switch answer {
      case .rotated(let next):
        current.credential = next
        store(current)
        log.notice("credential rotated for device \(current.deviceId, privacy: .public)")
      case .unchanged(let expiresAt):
        current.credential = WatchCredential(
          token: current.credential.token, expiresAt: expiresAt, refreshAfter: current.credential.refreshAfter)
        store(current)
      }
      return true
    }
    return true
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
    guard await refreshIfDue() else { return }
    let device = WKInterfaceDevice.current()
    device.isBatteryMonitoringEnabled = true
    let level = device.batteryLevel
    let state = device.batteryState
    let body = WatchHubWire.ReportBody(
      installationId: installationId(), atMs: Self.nowMs, batteryPercent: level >= 0 ? Double(level) * 100 : nil,
      charging: level >= 0 ? (state == .charging || state == .full) : nil, foreground: foreground)
    let result = await authorized { base, token in WatchHubWire.reportRequest(hub: base, token: token, report: body) }
    if case .response(let data, let http) = result {
      let answer = http.statusCode == 200 ? WatchHubWire.decodeReport(data) : nil
      log.notice("report device \(current.deviceId, privacy: .public) status \(http.statusCode, privacy: .public) accepted \(answer == .accepted, privacy: .public)")
    }
  }

  // MARK: Authorised calls

  /// One Bearer call against the paired hub's addresses. A stale token is refreshed once and the call retried; any
  /// other 401 unpairs. Never logs the request.
  func authorized(_ build: @Sendable (URL, String) -> URLRequest?) async -> WatchHubResult {
    guard await refreshIfDue(), var current = record() else { return .unpaired }
    for base in orderedBases(current) {
      guard let url = WatchHubWire.hubURL(base) else { continue }
      var attempts = 0
      while attempts < 2 {
        attempts += 1
        guard let request = build(url, current.credential.token),
          let (data, response) = try? await session.data(for: request), let http = response as? HTTPURLResponse
        else { break }
        let reason = http.statusCode == 401 ? WatchHubWire.decodeLiveRefusal(data, header: http.value(forHTTPHeaderField: "X-Live-Refusal"))?.reason : nil
        switch WatchHubWire.bearerVerdict(status: http.statusCode, refusalReason: reason) {
        case .ok, .other:
          preferredBase = base
          return .response(data, http)
        case .unpaired:
          await unpair()
          return .unpaired
        case .refreshAndRetry:
          guard attempts < 2, await refreshIfDue(force: true), let next = record() else {
            await unpair()
            return .unpaired
          }
          current = next
        }
      }
    }
    return .unreachable
  }
}

/// What the watch screens show about the pairing: a flag, nothing about the credential.
@MainActor
final class WatchPairingStatus: ObservableObject {
  static let shared = WatchPairingStatus()
  @Published private(set) var paired = false

  func set(paired: Bool) { self.paired = paired }

  func load() async { paired = await WatchHub.shared.record() != nil }
}
