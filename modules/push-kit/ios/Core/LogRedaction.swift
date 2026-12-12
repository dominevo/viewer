import Foundation

/// What may reach a log line. A signed URL, a token or a sealed/decrypted
/// payload body is credentials or personal content: logs carry the shape of
/// an event (host, counts, reasons), never its content.
public enum LogRedaction {
  public static let placeholder = "<redacted>"

  /// Metadata keys whose values are replaced whatever they hold.
  static let sensitiveKeys: Set<String> = [
    "title", "body", "subtitle", "tit", "bdy", "stl", "enc", "e", "token", "accesstoken",
    "refreshtoken", "authorization", "privatekey", "password", "secret", "signature", "sig",
    "url", "sharetoken", "embedurl", "hubbase", "bearer", "pushkitmedia", "value", "v", "tap", "tp", "tapaction", "attachments", "att", "actions", "userinfo",
  ]

  /// `scheme://host` — no path, no query, no credentials.
  public static func redact(url: URL) -> String {
    guard let scheme = url.scheme, let host = url.host else { return placeholder }
    let hostPart = host.contains(":") ? "[\(host)]" : host
    return "\(scheme)://\(hostPart)/…"
  }

  /// Replaces every URL, bearer credential and `key=value` secret in free text.
  public static func redact(text: String) -> String {
    var result = text
    for (pattern, template) in textPatterns {
      result = result.replacingOccurrences(
        of: pattern, with: template, options: [.regularExpression, .caseInsensitive])
    }
    return result
  }

  /// Safe copy of a metadata dictionary for a log call.
  public static func redact(metadata: [String: Any]) -> [String: Any] {
    var result: [String: Any] = [:]
    for (key, value) in metadata {
      if sensitiveKeys.contains(key.lowercased()) {
        result[key] = placeholder
      } else if let string = value as? String {
        result[key] = redact(text: string)
      } else if let nested = value as? [String: Any] {
        result[key] = redact(metadata: nested)
      } else if let list = value as? [Any] {
        result[key] = list.map { item -> Any in
          if let string = item as? String { return redact(text: string) }
          if let nested = item as? [String: Any] { return redact(metadata: nested) }
          return item
        }
      } else {
        result[key] = value
      }
    }
    return result
  }

  /// The one-line description of a payload a log may carry: counts and flags.
  public static func summary(of payload: PushPayload) -> String {
    "push encrypted=\(payload.wasEncrypted) attachments=\(payload.attachments.count) "
      + "actions=\(payload.actions.count) selfDownload=\(payload.selfDownload)"
  }

  private static let textPatterns: [(String, String)] = [
    (#"(?:[a-z][a-z0-9+.-]*)://[^\s"'<>]+"#, "<url>"),
    (#"\bBearer\s+[A-Za-z0-9._~+/=-]+"#, "Bearer <redacted>"),
    (#"\b(token|sharetoken|sig|signature|secret|password|key)=[^\s&"']+"#, "$1=<redacted>"),
  ]
}
