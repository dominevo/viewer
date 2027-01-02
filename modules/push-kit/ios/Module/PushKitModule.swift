import ExpoModulesCore
import ExpoNotifications
import Foundation
import UIKit
import WidgetKit

/// Why the widget designs were not written; the JS side receives the code as the exception name.
enum WidgetDesignWriteError: Error {
  /// The list is not one this build can decode.
  case decode
  /// The App Group file could not be written.
  case save
  /// The bundle has no App Group container.
  case noAppGroup
  /// The span of a calendar read is not one: it does not end after it starts, or it is longer than a read may be.
  case range

  var exception: Exception {
    switch self {
    case .decode: return Exception(name: "ERR_WIDGET_DESIGNS_DECODE", description: "the widget design list cannot be decoded")
    case .save: return Exception(name: "ERR_WIDGET_DESIGNS_SAVE", description: "the widget design list cannot be saved")
    case .noAppGroup: return Exception(name: "ERR_WIDGET_DESIGNS_NO_APP_GROUP", description: "the app has no App Group container")
    case .range: return Exception(name: "ERR_CALENDAR_RANGE", description: "the span of the calendar read is not valid")
    }
  }
}

/// `hubKey` names the server the key and registration belong to; absent means the legacy slot of an earlier build.
struct RotateOptions: Record {
  @Field var rotate: Bool?
  @Field var hubKey: String?
}

/// What native code needs to speak to the relay for one hub (planning#1596).
struct LiveSessionRecord: Record {
  @Field var baseUrl: String = ""
  @Field var relayDeviceId: String = ""
  @Field var appAttestKeyId: String = ""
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

/// One server's apps for the shortcut widget (planning#1824), as the shell lists them. `picture`: the icon is an image,
/// which the app draws and hands over on its own (`writeAppShortcutPicture`).
struct AppShortcutsRecord: Record {
  @Field var hubKey: String?
  @Field var apps: [AppShortcutRecord] = []
}

struct AppShortcutRecord: Record {
  @Field var id: String = ""
  @Field var label: String = ""
  @Field var icon: String?
  @Field var tone: String?
  @Field var picture: Bool = false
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
  /// Sends the answers an expanded notification left unsent (planning#1504); nil in a build without the kit's keys.
  private var askAnswers: AskAnswerSender?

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
        // Answers given in an expanded notification that it could not send (planning#1504). One sender for the life
        // of the app, so its passes never overlap; it reads the queue on its own thread. Sent now, ...
        let log = PushKitLog(subsystem: Bundle.main.bundleIdentifier ?? "push-kit", source: "app")
        let answers = AskAnswerSender.stored(config: config, log: log)
        self.askAnswers = answers
        answers.flush()
      }
    }

    // ... every time the app comes to the foreground (an app kept alive in the background is never created again) ...
    OnAppEntersForeground {
      self.askAnswers?.flush()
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

    // The phone's own icon picks for the notification's control chips (planning#1297): camera -> device -> key.
    AsyncFunction("writeControlIcons") { (record: ControlIconsRecord) throws in
      ControlIconPicks(config: try Self.config())?.replace(slot: Self.slot(record.hubKey), with: record.picks)
    }

    // The apps the shortcut widget offers and draws (planning#1824): ONE server's list replaces what the app group kept for
    // it. Called only with a list the hub answered. Returns the apps whose picture is missing or old.
    AsyncFunction("writeAppShortcuts") { (record: AppShortcutsRecord) throws -> [String] in
      let config = try Self.config()
      guard let catalog = AppShortcutCatalog(config: config) else { throw WidgetDesignWriteError.noAppGroup.exception }
      let slot = Self.slot(record.hubKey)
      let before = catalog.apps(slot: slot)
      catalog.replace(slot: slot, with: record.apps.map {
        AppShortcutApp(id: $0.id, label: $0.label, icon: $0.icon, tone: $0.tone.flatMap(AppShortcutTone.init(rawValue:)))
      })
      if catalog.apps(slot: slot) != before { Self.reloadAppShortcuts() }
      guard let pictures = AppShortcutPictures(config: config) else { return [] }
      let pictured = record.apps.filter(\.picture).map(\.id)
      pictures.keep(slot: slot, only: Set(pictured))
      return pictured.filter { !pictures.isFresh(slot: slot, appId: $0) }
    }

    // One app's picture, as the app's own image loader decoded it: the icons addons ship are SVG, which the system does not
    // open, and the loader is the one that reaches the hub. Kept only while the server's list still has the app, so a
    // picture that arrives after a sign-out is dropped.
    AsyncFunction("writeAppShortcutPicture") { (hubKey: String?, appId: String, image: SharedRef<UIImage>) throws -> Bool in
      let config = try Self.config()
      let slot = Self.slot(hubKey)
      guard AppShortcutCatalog(config: config)?.apps(slot: slot)?.contains(where: { $0.id == appId }) == true,
        let png = AppShortcutPicture.png(image.ref),
        AppShortcutPictures(config: config)?.write(slot: slot, appId: appId, data: png) == true
      else { return false }
      Self.reloadAppShortcuts()
      return true
    }.runOnQueue(.main)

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

    // The widget push token (planning#1443): the widget extension stores it when WidgetKit hands it over, the app reads it here
    // and gives it to the relay. Nil: none (iOS before 26, no push-enabled
    // widget installed, or none handed out yet); it throws when it cannot tell, so the app never takes that for a withdrawal.
    AsyncFunction("readWidgetPushToken") { () throws -> String? in
      guard let store = WidgetPushTokenStore.appGroup() else { throw WidgetDesignWriteError.noAppGroup.exception }
      switch store.read() {
      case .token(let token): return token
      case .absent: return nil
      case .unreadable: throw Exception(name: "ERR_WIDGET_PUSH_TOKEN_UNREADABLE", description: "the widget push token cannot be read")
      }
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
    // `LockCalendarSelection`. A write stores it, reloads the lock widget and offers it to the watch, which is queued it only
    // when what the watch gets of it changed.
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

    // The iPhone's own events of the calendars named, for the preview of the lock-screen calendar (planning#1729). It
    // never asks for access: without full access the answer is empty. The events go to the app's own screen and nowhere
    // else; nothing of them is logged. The span, the calendars and the answer are bounded by `PhoneCalendarEvents`.
    AsyncFunction("listPhoneCalendarEvents") { (startMs: Double, endMs: Double, calendarIds: [String]) throws -> [[String: Any]] in
      guard let range = PhoneCalendarEvents.range(startMs: startMs, endMs: endMs) else { throw WidgetDesignWriteError.range.exception }
      let ids = PhoneCalendarEvents.ids(calendarIds)
      guard !ids.isEmpty else { return [] }
      return PhoneCalendarEvents.rows(PhoneCalendars.events(range: range, calendarIds: ids)).map(\.body)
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
      // ... and right after a credential is stored or renewed: answers kept for want of one can go.
      self.askAnswers?.flush()
    }

    // Somebody else signed in to this server: its widgets may neither read as the person before nor show what he was answered.
    // The key stays, so notifications go on opening; the next `writeRegistration` brings the new person's credential.
    AsyncFunction("purgeWidgetAnswers") { (options: SlotOptions?) throws in
      let config = try Self.config()
      // Also after a failure: the answers are gone then too.
      defer { WidgetCenter.shared.reloadAllTimelines() }
      // The apps listed are the ones the person before may open.
      Self.clearAppShortcuts(Self.slot(options?.hubKey), config: config)
      try RegistrationStore(config: config, slot: Self.slot(options?.hubKey)).forgetPerson()
    }

    AsyncFunction("liveProgressSupported") { () -> Bool in
      if #available(iOS 18.0, *) { return true } else { return false }
    }

    // The relay session of one hub, for the tokens a Live Activity hands to native code.
    AsyncFunction("writeLiveSession") { (record: LiveSessionRecord) async throws in
      let config = try Self.config()
      let session = LiveRelaySession(
        baseUrl: record.baseUrl, relayDeviceId: record.relayDeviceId, appAttestKeyId: record.appAttestKeyId)
      let slot = Self.slot(record.hubKey)
      let sessions = LiveRelaySessionStore(config: config, store: KeychainSecretStore(accessGroup: nil))
      if try sessions.read(slot) != session { try sessions.write(session, slot: slot) }
      if #available(iOS 18.0, *) { await LiveProgressCenter.shared.sessionStored(slot: slot) }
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
        let slots = PushKeyIndex(config: config, store: KeychainSecretStore(config: config)).slots()
        try RegistrationStore.clearAll(config: config, store: KeychainSecretStore(config: config))
        try Self.clearLive(slots, config: config)
        ControlIconPicks(config: config)?.clearAll()
        Self.clearAppShortcuts(nil, config: config)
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
        try Self.clearLive([Self.slot(options?.hubKey)], config: config)
        ControlIconPicks(config: config)?.clear(slot: Self.slot(options?.hubKey))
        Self.clearAppShortcuts(Self.slot(options?.hubKey), config: config)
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

  /// The shortcut widget's apps and pictures of one server, or of every server (`nil`): they go with the credential.
  private static func clearAppShortcuts(_ slot: PushSlot?, config: PushKitConfig) {
    if let slot {
      AppShortcutCatalog(config: config)?.clear(slot: slot)
      AppShortcutPictures(config: config)?.clear(slot: slot)
    } else {
      AppShortcutCatalog(config: config)?.clearAll()
      AppShortcutPictures(config: config)?.clearAll()
    }
    reloadAppShortcuts()
  }

  private static func reloadAppShortcuts() { AppShortcutKinds.all.forEach { WidgetCenter.shared.reloadTimelines(ofKind: $0) } }

  /// The Live Activity half of a sign-out: no session for the relay, and no card nobody can open any more.
  private static func clearLive(_ slots: [PushSlot], config: PushKitConfig) throws {
    let sessions = LiveRelaySessionStore(config: config, store: KeychainSecretStore(accessGroup: nil))
    for slot in slots { try sessions.clear(slot) }
    if #available(iOS 18.0, *) { Task { @MainActor in LiveProgressCenter.shared.endOrphans() } }
  }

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

/// The picture of an app whose icon is an image, drawn into the square the widget stores.
enum AppShortcutPicture {
  static func png(_ image: UIImage) -> Data? {
    guard image.size.width > 0, image.size.height > 0 else { return nil }
    let side = CGFloat(AppShortcutPictures.side)
    // A vector is drawn at the size asked for, so the scale has no upper bound.
    let scale = min(side / image.size.width, side / image.size.height)
    let drawn = CGSize(width: image.size.width * scale, height: image.size.height * scale)
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = false
    return UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: format).pngData { _ in
      image.draw(in: CGRect(x: (side - drawn.width) / 2, y: (side - drawn.height) / 2, width: drawn.width, height: drawn.height))
    }
  }
}
