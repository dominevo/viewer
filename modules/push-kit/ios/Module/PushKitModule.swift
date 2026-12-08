import ExpoModulesCore
import Foundation

struct RegistrationRecord: Record {
  @Field var privateKeyPem: String
  @Field var apiEndpoint: String?
  @Field var accessToken: String?
}

/// The JS side of the push kit: writes what the extensions read. The ids come
/// from the Info.plist keys the build plugin wrote, never from this file.
public final class PushKitModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PushKit")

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
