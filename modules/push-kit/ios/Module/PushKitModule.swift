import ExpoModulesCore
import ExpoNotifications
import Foundation

struct RegistrationRecord: Record {
  @Field var privateKeyPem: String
  @Field var apiEndpoint: String?
  @Field var accessToken: String?
}

/// The JS side of the push kit: writes what the extensions read. The ids come
/// from the Info.plist keys the build plugin wrote, never from this file.
public final class PushKitModule: Module {
  private var delegate: PushKitNotificationDelegate?

  public func definition() -> ModuleDefinition {
    Name("PushKit")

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

    AsyncFunction("writeRegistration") { (record: RegistrationRecord) throws in
      let config = try Self.config()
      try RegistrationStore(config: config).write(
        Registration(
          privateKeyPem: record.privateKeyPem, apiEndpoint: record.apiEndpoint, accessToken: record.accessToken))
      // A fresh key answers the question the flag was asking.
      DecryptionFailureFlag(config: config)?.clear()
    }

    AsyncFunction("clearRegistration") { () throws in
      let config = try Self.config()
      try RegistrationStore(config: config).clear()
      DecryptionFailureFlag(config: config)?.clear()
    }

    AsyncFunction("readDecryptionFailure") { () throws -> [String: Any]? in
      let config = try Self.config()
      guard let record = DecryptionFailureFlag(config: config)?.read() else { return nil }
      return ["reason": record.reason.rawValue, "at": record.at.timeIntervalSince1970 * 1000]
    }
  }

  private static func config() throws -> PushKitConfig {
    do { return try PushKitConfig.load() } catch {
      throw Exception(name: "ERR_PUSH_KIT_CONFIG", description: "\(error)")
    }
  }
}
