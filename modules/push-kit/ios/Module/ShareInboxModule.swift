import ExpoModulesCore
import Foundation

/// Where the share extension writes (planning#1264): the App Group container, so JS can read
/// `shared-inbox/<id>/` the extension left there. The group id is the one `PushKitConfig` already reads.
public final class ShareInboxModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ShareInbox")

    // `file://…/` of the group container, or nil when the group is not provisioned for this build.
    Function("appGroupUrl") { () -> String? in
      guard let group = Bundle.main.object(forInfoDictionaryKey: "PushKitAppGroup") as? String else { return nil }
      return FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)?.absoluteString
    }
  }
}
