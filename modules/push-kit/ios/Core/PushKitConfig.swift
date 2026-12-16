import Foundation

/// Everything that differs between apps embedding the kit. The build step
/// writes these keys into the Info.plist of the app and of every extension;
/// nothing in the Swift core knows an app id, a team id or a product name.
public struct PushKitConfig: Equatable {
  public enum Key {
    public static let appGroup = "PushKitAppGroup"
    public static let keychainGroup = "PushKitKeychainGroup"
    public static let servicePrefix = "PushKitServicePrefix"
    public static let databasePath = "PushKitDatabasePath"
    public static let darwinNotificationName = "PushKitDarwinNotificationName"
    public static let categoryId = "PushKitCategoryId"
    public static let mediaCategoryId = "PushKitMediaCategoryId"
    public static let teamId = "PushKitTeamId"

    /// The keys every build must carry. `mediaCategoryId` is not one: an Info.plist written before it existed
    /// (a build not re-prebuilt) derives it from `categoryId`.
    public static let all = [
      appGroup, keychainGroup, servicePrefix, databasePath,
      darwinNotificationName, categoryId, teamId,
    ]
  }

  public enum ConfigError: Error, Equatable, CustomStringConvertible {
    case missingKey(String)
    case invalidValue(String)

    public var description: String {
      switch self {
      case .missingKey(let key): return "push kit config: Info.plist key \(key) is missing"
      case .invalidValue(let key): return "push kit config: Info.plist key \(key) is empty or malformed"
      }
    }
  }

  /// Shared container identifier, e.g. `group.<bundle id>`.
  public let appGroup: String
  /// Keychain sharing group WITHOUT the team prefix (no wildcard).
  public let keychainGroup: String
  /// Prefix of every keychain service name the kit owns.
  public let servicePrefix: String
  /// Path of the shared SQLite file, relative to the app group container.
  public let databasePath: String
  /// Name of the Darwin notification the service extension posts after storing.
  public let darwinNotificationName: String
  /// Identifier of the notification category the kit registers.
  public let categoryId: String
  /// A category with no buttons that only binds the content extension: a push with media and no buttons uses it,
  /// so it never opens under another push's buttons.
  public let mediaCategoryId: String
  public let teamId: String

  public init(
    appGroup: String, keychainGroup: String, servicePrefix: String, databasePath: String,
    darwinNotificationName: String, categoryId: String, mediaCategoryId: String? = nil, teamId: String
  ) {
    self.appGroup = appGroup
    self.keychainGroup = keychainGroup
    self.servicePrefix = servicePrefix
    self.databasePath = databasePath
    self.darwinNotificationName = darwinNotificationName
    self.categoryId = categoryId
    self.mediaCategoryId = mediaCategoryId ?? "\(categoryId)-media"
    self.teamId = teamId
  }

  /// Reads every key in `Key.all` and throws on the first one that is absent or empty.
  /// None of them has a default: a wrong default would silently point the extension at another app's keychain
  /// item. The one optional key is `PushKitMediaCategoryId`, which only names a notification category: when it
  /// is absent it is `"<categoryId>-media"`.
  public init(infoDictionary: [String: Any]) throws {
    func value(_ key: String) throws -> String {
      guard let raw = infoDictionary[key] else { throw ConfigError.missingKey(key) }
      guard let string = raw as? String else { throw ConfigError.invalidValue(key) }
      let trimmed = string.trimmingCharacters(in: .whitespacesAndNewlines)
      // An unexpanded build setting (`$(NAME)`) is a missing value, not a value.
      if trimmed.isEmpty || trimmed.hasPrefix("$(") { throw ConfigError.invalidValue(key) }
      return trimmed
    }
    let databasePath = try value(Key.databasePath)
    if databasePath.hasPrefix("/") || databasePath.split(separator: "/").contains("..") {
      throw ConfigError.invalidValue(Key.databasePath)
    }
    let keychainGroup = try value(Key.keychainGroup)
    if keychainGroup.contains("*") { throw ConfigError.invalidValue(Key.keychainGroup) }
    let categoryId = try value(Key.categoryId)
    let mediaCategoryId = infoDictionary[Key.mediaCategoryId] == nil ? nil : try value(Key.mediaCategoryId)
    self.init(
      appGroup: try value(Key.appGroup),
      keychainGroup: keychainGroup,
      servicePrefix: try value(Key.servicePrefix),
      databasePath: databasePath,
      darwinNotificationName: try value(Key.darwinNotificationName),
      categoryId: categoryId,
      mediaCategoryId: mediaCategoryId,
      teamId: try value(Key.teamId)
    )
  }

  public static func load(bundle: Bundle = .main) throws -> PushKitConfig {
    try PushKitConfig(infoDictionary: bundle.infoDictionary ?? [:])
  }

  /// Keychain access group as the Security framework wants it: team prefix + group.
  public var keychainAccessGroup: String { "\(teamId).\(keychainGroup)" }

  public var privateKeyService: String { "\(servicePrefix)-private-key" }
  /// A rotated key waits here until the hub acknowledged it.
  public var privateKeyNextService: String { "\(servicePrefix)-private-key-next" }
  /// The key a rotation replaced, kept for in-flight pushes sealed for it.
  public var privateKeyPrevService: String { "\(servicePrefix)-private-key-prev" }
  /// The App Attest key id. Read only through the app's own keychain group (never the shared one).
  public var appAttestKeyService: String { "\(servicePrefix)-appattest-key-id" }
  public var authService: String { "\(servicePrefix)-auth" }
  public var apiEndpointService: String { "\(servicePrefix)-api-endpoint" }
  /// When the credential in the same slot stops being valid (epoch milliseconds, text). Its presence is what marks the
  /// slot's token as a hub EXTENSION credential (planning#1285): scoped to a few read routes, never an API token.
  public var credentialExpiryService: String { "\(servicePrefix)-auth-expires" }
}
