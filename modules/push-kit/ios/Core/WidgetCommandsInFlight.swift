import Foundation

/// The device commands a widget extension is still waiting on (planning#1819).
///
/// iOS runs the intents of several buttons at once, and every command that ends reloads the timelines. A timeline drawn while
/// another command is still running would draw that command's button as not waiting, although the hub has not answered it.
/// A button asks here whether its command is in flight, so each one keeps its own wait until its own command ends.
///
/// Kept in memory, for the life of the process: the intents and the timelines of one extension run in the same process. A
/// process that was ended holds none, and its buttons are drawn as not waiting, as before this existed.
public final class WidgetCommandsInFlight: @unchecked Sendable {
  /// The one the widget extension's intents and views share.
  public static let process = WidgetCommandsInFlight()

  private let lock = NSLock()
  private var counts: [String: Int] = [:]

  public init() {}

  /// What a command is counted under: its JSON with the keys sorted at every depth, so the wait belongs to the command and not
  /// to the order an encoder happened to write it in. A string that is no JSON object is its own key.
  static func key(_ command: String) -> String {
    guard let object = try? JSONSerialization.jsonObject(with: Data(command.utf8)) as? [String: Any],
      let sorted = try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys])
    else { return command }
    return String(decoding: sorted, as: UTF8.self)
  }

  /// `command` is the string a button's intent carries (`WidgetCommand.json`). An empty one names no command.
  public func begin(_ command: String) {
    guard !command.isEmpty else { return }
    let command = Self.key(command)
    lock.lock()
    defer { lock.unlock() }
    counts[command, default: 0] += 1
  }

  /// The same command tapped twice is in flight until both ended.
  public func end(_ command: String) {
    let command = Self.key(command)
    lock.lock()
    defer { lock.unlock() }
    guard let count = counts[command] else { return }
    counts[command] = count > 1 ? count - 1 : nil
  }

  public func contains(_ command: String) -> Bool {
    let command = Self.key(command)
    lock.lock()
    defer { lock.unlock() }
    return counts[command] != nil
  }
}
