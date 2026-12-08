import Foundation
import os

/// The kit's one logger. Everything goes through `LogRedaction`, so a line
/// carries the shape of an event (counts, reasons, hosts), never a title, a
/// body, a token or a signed URL. Lines are public in the unified log because
/// they were already redacted here.
public struct PushKitLog: Sendable {
  private let logger: Logger
  private let category: String
  private let source: String
  /// Each line is also kept here (redacted) so the app can ship what the extensions logged.
  private let store: PushKitLogStore?

  /// `source` is the process: `app`, `nse` or `nce`.
  public init(
    subsystem: String, category: String = "push-kit", source: String,
    store: PushKitLogStore? = PushKitLogStore.shared()
  ) {
    logger = Logger(subsystem: subsystem, category: category)
    self.category = category
    self.source = source
    self.store = store
  }

  /// Writes the buffered lines to disk now; the extensions call it before they return.
  public func flush() { store?.flush() }

  public static func format(_ message: String, _ metadata: [String: Any] = [:]) -> String {
    let safe = LogRedaction.redact(metadata: metadata)
    let fields = safe.keys.sorted().map { "\($0)=\(safe[$0].map { "\($0)" } ?? "nil")" }
    let text = LogRedaction.redact(text: message)
    return fields.isEmpty ? text : "\(text) \(fields.joined(separator: " "))"
  }

  public func info(_ message: String, _ metadata: [String: Any] = [:]) {
    let line = PushKitLog.format(message, metadata)
    logger.info("\(line, privacy: .public)")
    store?.log(level: "info", tag: category, message: message, metadata: metadata, source: source)
  }

  public func warning(_ message: String, _ metadata: [String: Any] = [:]) {
    let line = PushKitLog.format(message, metadata)
    logger.warning("\(line, privacy: .public)")
    store?.log(level: "warn", tag: category, message: message, metadata: metadata, source: source)
  }

  public func error(_ message: String, _ metadata: [String: Any] = [:]) {
    let line = PushKitLog.format(message, metadata)
    logger.error("\(line, privacy: .public)")
    store?.log(level: "error", tag: category, message: message, metadata: metadata, source: source)
  }
}
