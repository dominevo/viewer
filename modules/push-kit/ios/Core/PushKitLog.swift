import Foundation
import os

/// The kit's one logger. Everything goes through `LogRedaction`, so a line
/// carries the shape of an event (counts, reasons, hosts), never a title, a
/// body, a token or a signed URL. Lines are public in the unified log because
/// they were already redacted here.
public struct PushKitLog: Sendable {
  private let logger: Logger

  public init(subsystem: String, category: String = "push-kit") {
    logger = Logger(subsystem: subsystem, category: category)
  }

  public static func format(_ message: String, _ metadata: [String: Any] = [:]) -> String {
    let safe = LogRedaction.redact(metadata: metadata)
    let fields = safe.keys.sorted().map { "\($0)=\(safe[$0].map { "\($0)" } ?? "nil")" }
    let text = LogRedaction.redact(text: message)
    return fields.isEmpty ? text : "\(text) \(fields.joined(separator: " "))"
  }

  public func info(_ message: String, _ metadata: [String: Any] = [:]) {
    let line = PushKitLog.format(message, metadata)
    logger.info("\(line, privacy: .public)")
  }

  public func warning(_ message: String, _ metadata: [String: Any] = [:]) {
    let line = PushKitLog.format(message, metadata)
    logger.warning("\(line, privacy: .public)")
  }

  public func error(_ message: String, _ metadata: [String: Any] = [:]) {
    let line = PushKitLog.format(message, metadata)
    logger.error("\(line, privacy: .public)")
  }
}
