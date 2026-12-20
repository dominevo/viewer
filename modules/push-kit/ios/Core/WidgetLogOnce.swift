import Foundation

// Widget notices that describe a DESIGN, not a render: a widget resolves its tree on every refresh and the store re-decodes
// designs on every read, so a warning written per resolve would flood the log and push the useful lines out. Each notice is
// written once per key for the life of the process.

public enum WidgetLogOnce {
  private static let lock = NSLock()
  nonisolated(unsafe) private static var seen = Set<String>()

  /// True only the first time `key` is offered in this process.
  public static func first(_ key: String) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    return seen.insert(key).inserted
  }
}

public enum WidgetNotices {
  /// A device button is drawn but runs nothing until the devices intents land (Phase 2): said once per design.
  public static func deviceButtonInert(designId: String, action: WidgetAction, hasCommand: Bool, log: PushKitLog) {
    guard WidgetLogOnce.first("inert|\(designId)") else { return }
    log.warning(
      "device button unsupported until the devices intents land",
      ["design": designId, "action": action.rawValue, "hasCommand": hasCommand])
  }
}
