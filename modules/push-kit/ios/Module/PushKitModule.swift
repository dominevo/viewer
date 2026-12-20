import ExpoModulesCore
import ExpoNotifications
import Foundation
import WidgetKit

/// Why the widget designs were not written; the JS side receives the code as the exception name.
enum WidgetDesignWriteError: Error {
  /// The list is not one this build can decode.
  case decode
  /// The App Group file could not be written.
  case save
  /// The bundle has no App Group container.
  case noAppGroup

  var exception: Exception {
    switch self {
    case .decode: return Exception(name: "ERR_WIDGET_DESIGNS_DECODE", description: "the widget design list cannot be decoded")
    case .save: return Exception(name: "ERR_WIDGET_DESIGNS_SAVE", description: "the widget design list cannot be saved")
    case .noAppGroup: return Exception(name: "ERR_WIDGET_DESIGNS_NO_APP_GROUP", description: "the app has no App Group container")
    }
  }
}

/// `hubKey` names the server the key and registration belong to; absent means the legacy slot of an earlier build.
struct RotateOptions: Record {
  @Field var rotate: Bool?
  @Field var hubKey: String?
}

struct SlotOptions: Record {
  @Field var hubKey: String?
  /// Sign-out of the device: every slot, the legacy one included.
  @Field var all: Bool?
}

/// One hub's icon picks (camera id -> device id -> icon key); `hubKey` is the server key the registration slot uses.
struct ControlIconsRecord: Record {
  @Field var hubKey: String?
  @Field var picks: [String: [String: String]] = [:]
}

struct ResetOptions: Record {
  @Field var reset: Bool?
}

struct RegistrationRecord: Record {
  @Field var apiEndpoint: String?
  @Field var accessToken: String?
  @Field var expiresAt: Double?
  @Field var hubKey: String?
}

/// The JS side of the push kit: writes what the extensions read. The ids come
/// from the Info.plist keys the build plugin wrote, never from this file.
public final class PushKitModule: Module {
  private var delegate: PushKitNotificationDelegate?

  public func definition() -> ModuleDefinition {
    Name("PushKit")

    // Marks a binary that keeps one key and registration per server; an older one lacks it and the JS stays on one slot.
    Constants(["keySlotsVersion": 1, "extensionCredentialVersion": 1])

    OnCreate {
      // No custom AppDelegate: the kit rides the notification center manager
      // expo-notifications already installed. A build without the kit's keys
      // simply has no delegate (the config error surfaces on first use).
      if let config = try? PushKitConfig.load() {
        let delegate = PushKitNotificationDelegate(config: config)
        self.delegate = delegate
        NotificationCenterManager.shared.addDelegate(delegate)
      }
    }

    OnDestroy {
      if let delegate = self.delegate { NotificationCenterManager.shared.removeDelegate(delegate) }
    }

    // The destination an extension or the delegate stored for the next launch.
    // Read AND removed: consumed exactly once.
    AsyncFunction("consumePendingIntent") { () throws -> [String: Any]? in
      let config = try Self.config()
      guard let intent = PendingIntentStore(config: config)?.consume() else { return nil }
      var result: [String: Any] = ["at": intent.at.timeIntervalSince1970 * 1000]
      if let url = intent.url { result["url"] = url }
      if let id = intent.notificationId { result["notificationId"] = id }
      if let rid = intent.requestIdentifier { result["requestIdentifier"] = rid }
      return result
    }

    // The id -> name, glyph, colour snapshot the service extension falls back on for a push whose look was shrunk away.
    AsyncFunction("writeBucketCache") { (entries: [[String: Any]]) throws in
      let config = try Self.config()
      let parsed = entries.compactMap { raw -> BucketCacheEntry? in
        guard let id = raw["id"] as? String, !id.isEmpty, let name = raw["name"] as? String, !name.isEmpty else {
          return nil
        }
        return BucketCacheEntry(id: id, name: name, icon: raw["icon"] as? String, color: raw["color"] as? String)
      }
      BucketCache(config: config)?.replace(with: parsed)
    }

    // The phone's own icon picks for the notification's control chips (planning#1297): camera -> device -> key.
    AsyncFunction("writeControlIcons") { (record: ControlIconsRecord) throws in
      ControlIconPicks(config: try Self.config())?.replace(slot: Self.slot(record.hubKey), with: record.picks)
    }

    // The bucket images the extensions draw (planning#1233): the app writes one PNG per content hash.
    AsyncFunction("writeBucketImage") { (hash: String, base64: String) throws in
      guard let data = Data(base64Encoded: base64), let store = BucketImageStore(config: try Self.config()) else {
        throw BucketImageError.notPNG
      }
      try store.write(data, hash: hash)
    }

    AsyncFunction("listBucketImages") { () throws -> [String] in
      BucketImageStore(config: try Self.config())?.hashes() ?? []
    }

    AsyncFunction("pruneBucketImages") { (keep: [String]) throws -> Int in
      BucketImageStore(config: try Self.config())?.prune(keeping: Set(keep)) ?? 0
    }

    // What one source (app, nse or nce) logged after `afterSeq`, in seq order.
    AsyncFunction("readLogs") { (source: String, afterSeq: Double, limit: Int?) throws -> [[String: Any]] in
      guard let store = PushKitLogStore.shared() else { return [] }
      return store.readLogs(source: source, afterSeq: Int64(afterSeq), limit: limit).map { entry in
        var item: [String: Any] = [
          "id": entry.id, "seq": Double(entry.seq), "ts": Double(entry.ts), "level": entry.level,
          "tag": entry.tag, "message": entry.message, "source": entry.source,
        ]
        if let metadata = entry.metadata { item["metadata"] = metadata }
        return item
      }
    }

    // The designs the design widget offers (planning#1353), already validated by the app: the whole list replaces the
    // App Group file, stamped with the slot of the hub they belong to, and the widget timelines are reloaded. A list this
    // build cannot decode is refused (the file keeps the last good one).
    AsyncFunction("writeWidgetDesigns") { (json: String, hubKey: String?) throws in
      guard let store = WidgetDesignStore.appGroup() else { throw WidgetDesignWriteError.noAppGroup.exception }
      guard let list = WidgetDesignList.decode(Data(json.utf8)) else { throw WidgetDesignWriteError.decode.exception }
      let stamped = WidgetDesignList(designs: list.designs, slot: Self.slot(hubKey).id)
      guard store.save(stamped) else { throw WidgetDesignWriteError.save.exception }
      WidgetCenter.shared.reloadAllTimelines()
      WatchProbeBridge.shared.sendWatchDesigns()
    }

    // The values each device offers the Devices widgets' "Value" parameter (planning#1418): `json` is the catalogue
    // (`{devices: {<id>: [{id, cap, path, label, unit, quantity}]}}`) of the hub `hubKey`; it replaces the App Group file and the
    // Devices widgets reload. A body this build cannot decode is refused (the file keeps the last good one).
    AsyncFunction("writeDeviceValueCatalog") { (json: String, hubKey: String?) throws in
      guard let store = DeviceValueCatalogStore.appGroup() else { throw WidgetDesignWriteError.noAppGroup.exception }
      guard let file = DeviceValueCatalogFile.decode(Data(json.utf8)) else { throw WidgetDesignWriteError.decode.exception }
      let stamped = DeviceValueCatalogFile(slot: Self.slot(hubKey).id, devices: file.devices)
      let result = store.saveIfChanged(stamped)
      guard result.saved else { throw WidgetDesignWriteError.save.exception }
      // Only a different catalogue is worth redrawing every widget for.
      if result.changed { WidgetCenter.shared.reloadAllTimelines() }
    }

    // The devices the INSTALLED Devices widgets show on the hub `hubKey` (planning#1418): the extension records each
    // kind's picks, and a kind that is not installed is ignored. Empty when no Devices widget is installed.
    AsyncFunction("devicesWidgetPickedIds") { (hubKey: String?) async throws -> [Int] in
      guard let store = DeviceWidgetPicksStore.appGroup() else { return [] }
      let installed: Set<String> = try await withCheckedThrowingContinuation { continuation in
        WidgetCenter.shared.getCurrentConfigurations { continuation.resume(with: $0.map { Set($0.map(\.kind)) }) }
      }
      return store.load().deviceIds(slot: Self.slot(hubKey).id, installedKinds: installed)
    }

    // The calendar widget (planning#1364). The widget cannot ask for the iPhone's calendars, so it leaves a note when it
    // runs; the app reads the state here and asks once ("Consenti" / "Solo hub").
    AsyncFunction("calendarAccessState") { () throws -> [String: Any] in
      let config = try Self.config()
      let status = PhoneCalendars.status()
      return ["status": status.rawValue, "shouldAsk": CalendarAccessAsk(config: config)?.shouldAsk(status: status) ?? false]
    }

    AsyncFunction("requestCalendarAccess") { () async throws -> String in
      let status = await PhoneCalendars.requestAccess()
      CalendarStore.widgetKinds.forEach { WidgetCenter.shared.reloadTimelines(ofKind: $0) }
      return status.rawValue
    }

    AsyncFunction("chooseCalendarHubOnly") { () throws in
      CalendarAccessAsk(config: try Self.config())?.chooseHubOnly()
      CalendarStore.widgetKinds.forEach { WidgetCenter.shared.reloadTimelines(ofKind: $0) }
    }

    // The calendars the lock-screen widgets and the watch complications read (planning#1408): one global choice, the JSON of
    // `LockCalendarSelection`. A write stores it, reloads the lock widget and queues it for the watch.
    AsyncFunction("readLockCalendarSelection") { () throws -> String in
      guard let store = LockCalendarStore.appGroup() else { throw WidgetDesignWriteError.noAppGroup.exception }
      let data = try JSONEncoder().encode(store.load())
      return String(decoding: data, as: UTF8.self)
    }

    AsyncFunction("writeLockCalendarSelection") { (json: String) throws in
      guard let store = LockCalendarStore.appGroup() else { throw WidgetDesignWriteError.noAppGroup.exception }
      guard let selection = try? JSONDecoder().decode(LockCalendarSelection.self, from: Data(json.utf8)) else {
        throw WidgetDesignWriteError.decode.exception
      }
      guard store.save(selection) else { throw WidgetDesignWriteError.save.exception }
      WidgetCenter.shared.reloadTimelines(ofKind: LockCalendarSelection.widgetKind)
      WatchProbeBridge.shared.sendCalendarSelection()
    }

    // The iPhone's own calendars for the picker: empty without full access to them.
    AsyncFunction("listPhoneCalendars") { () -> [[String: String]] in
      PhoneCalendars.calendars().map { ["id": $0.id, "name": $0.name, "color": $0.colorHex] }
    }

    // The hub the calendar widget reads with: its slot, stamped like the design list. Another hub's cache is dropped.
    AsyncFunction("writeCalendarHub") { (hubKey: String?) throws in
      guard let store = CalendarStore.appGroup() else { throw WidgetDesignWriteError.noAppGroup.exception }
      let slot = Self.slot(hubKey).id
      store.update { $0.slot == slot ? $0 : CalendarCacheFile(slot: slot) }
      CalendarStore.widgetKinds.forEach { WidgetCenter.shared.reloadTimelines(ofKind: $0) }
    }

    AsyncFunction("writeRegistration") { (record: RegistrationRecord) throws in
      let config = try Self.config()
      try RegistrationStore(config: config, slot: Self.slot(record.hubKey)).write(
        Registration(apiEndpoint: record.apiEndpoint, accessToken: record.accessToken, expiresAt: record.expiresAt))
    }

    // When one server's extension credential expires (epoch ms), or nil: none held, or the hub dropped it.
    AsyncFunction("readCredentialExpiry") { (options: SlotOptions?) throws -> Double? in
      let config = try Self.config()
      let store = RegistrationStore(config: config, slot: Self.slot(options?.hubKey))
      // -1: the hub revoked this device (a marker an extension left); the app must not ask for a new credential.
      if try store.isCredentialRevoked() { return -1 }
      return try store.credentialExpiresAt().map { $0.timeIntervalSince1970 * 1000 }
    }

    // The private key is made here and never leaves: only the public JWK and its fingerprint come back.
    AsyncFunction("ensurePushKey") { (options: RotateOptions?) throws -> [String: String] in
      let key = try Self.keyPair(options?.hubKey).ensure(rotate: options?.rotate ?? false)
      return ["publicKeyJwk": key.jwk, "keyFingerprint": key.fingerprint]
    }

    // The hub holds the staged key: make it the one the extension opens pushes with.
    AsyncFunction("commitPushKey") { (fingerprint: String, options: SlotOptions?) throws in
      let config = try Self.config()
      try Self.keyPair(options?.hubKey).commit(fingerprint: fingerprint)
      // A fresh key answers the question the flag was asking.
      DecryptionFailureFlag(config: config)?.clear()
    }

    AsyncFunction("currentKeyFingerprint") { (options: SlotOptions?) throws -> String? in
      try Self.keyPair(options?.hubKey).currentFingerprint()
    }

    AsyncFunction("appAttestSupported") { () throws -> Bool in
      try Self.attest().isSupported
    }

    AsyncFunction("appAttestKeyId") { (options: ResetOptions?) async throws -> String in
      try await Self.attestCall { try await Self.attest().keyId(reset: options?.reset ?? false) }
    }

    AsyncFunction("appAttestAttest") { (keyId: String, clientDataHash: String) async throws -> String in
      try await Self.attestCall { try await Self.attest().attest(keyId: keyId, clientDataHashBase64: clientDataHash) }
    }

    AsyncFunction("appAttestAssert") { (keyId: String, clientDataHash: String) async throws -> String in
      try await Self.attestCall { try await Self.attest().assert(keyId: keyId, clientDataHashBase64: clientDataHash) }
    }

    AsyncFunction("clearRegistration") { (options: SlotOptions?) throws in
      let config = try Self.config()
      if options?.all == true {
        try RegistrationStore.clearAll(config: config, store: KeychainSecretStore(config: config))
        ControlIconPicks(config: config)?.clearAll()
        // Signed out of the device: the widget has no designs and no credential, it asks to pick again.
        if WidgetDesignStore.appGroup()?.save(WidgetDesignList(designs: [])) == true {
          WidgetCenter.shared.reloadAllTimelines()
          WatchProbeBridge.shared.sendWatchDesigns()
        }
        // The calendar widget loses its hub with the credential: no cached events of a hub the device left.
        if CalendarStore.appGroup()?.save(CalendarCacheFile()) == true { CalendarStore.widgetKinds.forEach { WidgetCenter.shared.reloadTimelines(ofKind: $0) } }
        DecryptionFailureFlag(config: config)?.clear()
      } else {
        // One server's slot: the others keep decrypting.
        try RegistrationStore(config: config, slot: Self.slot(options?.hubKey)).clear()
        ControlIconPicks(config: config)?.clear(slot: Self.slot(options?.hubKey))
        // The designs written for this hub go with its credential; another hub's list is left alone.
        let slot = Self.slot(options?.hubKey)
        if let store = WidgetDesignStore.appGroup(), store.load().slot == slot.id {
          if store.save(WidgetDesignList(designs: [])) {
            WidgetCenter.shared.reloadAllTimelines()
            WatchProbeBridge.shared.sendWatchDesigns()
          }
        }
        if let calendars = CalendarStore.appGroup(), calendars.load().slot == slot.id, calendars.save(calendars.load().cleared()) {
          CalendarStore.widgetKinds.forEach { WidgetCenter.shared.reloadTimelines(ofKind: $0) }
        }
      }
    }

    // What the last primary action a widget ran came to (outcome, hub refusal reason, epoch ms), or nil: none yet.
    AsyncFunction("readWidgetActionOutcome") { () throws -> [String: Any]? in
      let config = try Self.config()
      guard let record = WidgetActionOutcomeFlag(config: config)?.read() else { return nil }
      return [
        "outcome": record.outcome.rawValue, "reason": record.reason as Any, "at": record.at.timeIntervalSince1970 * 1000,
      ]
    }

    AsyncFunction("readDecryptionFailure") { () throws -> [String: Any]? in
      let config = try Self.config()
      guard let record = DecryptionFailureFlag(config: config)?.read() else { return nil }
      return ["reason": record.reason.rawValue, "at": record.at.timeIntervalSince1970 * 1000]
    }
  }

  private static func slot(_ hubKey: String?) -> PushSlot { hubKey.map { PushSlot.hub(key: $0) } ?? .legacy }

  private static func keyPair(_ hubKey: String?) throws -> PushKeyPair {
    PushKeyPair(config: try config(), slot: slot(hubKey))
  }

  /// The key id lives in the app's own keychain group (nil access group), never the shared one.
  private static func attest() throws -> AppAttestSession {
    AppAttestSession(
      config: try config(), store: KeychainSecretStore(accessGroup: nil), backend: DeviceCheckAppAttest())
  }

  /// A typed refusal the JS side matches by its name.
  private static func attestCall<T>(_ call: () async throws -> T) async throws -> T {
    do { return try await call() } catch let error as AppAttestError {
      switch error {
      case .invalidKey: throw Exception(name: "ERR_APP_ATTEST_INVALID_KEY", description: "App Attest key is invalid")
      case .unsupported: throw Exception(name: "ERR_APP_ATTEST_UNSUPPORTED", description: "App Attest is unsupported")
      case .invalidClientDataHash:
        throw Exception(name: "ERR_APP_ATTEST_HASH", description: "clientDataHash must be 32 bytes, base64")
      case .failed(let detail): throw Exception(name: "ERR_APP_ATTEST_FAILED", description: detail)
      }
    }
  }

  private static func config() throws -> PushKitConfig {
    do { return try PushKitConfig.load() } catch {
      throw Exception(name: "ERR_PUSH_KIT_CONFIG", description: "\(error)")
    }
  }
}
