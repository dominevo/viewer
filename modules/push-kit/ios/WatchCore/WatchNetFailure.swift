import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// Why a call to the hub did not produce a usable answer (planning#1242). Kept from the transport so the unreachable
/// page and the log can say more than "unreachable". Holds codes and short system words only: never a URL, a host or
/// a token.
public struct WatchNetFailure: Error, Equatable, Sendable {
  public enum Kind: Equatable, Sendable {
    /// -1009 with no sign the system refused the app.
    case offline
    /// -1009 whose path says the system policy denied it (the app's "Wireless Data" switch, a network rule).
    case policyDenied
    case tls
    case timeout
    case http(Int)
    case cannotResolve
    case other
  }

  public let kind: Kind
  public let domain: String
  public let code: Int
  public let pathStatus: String?

  public var httpStatus: Int? {
    if case .http(let status) = kind { return status }
    return nil
  }

  /// Whether it proves that no connection was made, so nothing was sent.
  public var neverLeft: Bool { domain == NSURLErrorDomain && PushActionAccess.neverLeft(URLError.Code(rawValue: code)) }

  /// A transport error. `path` is the description of the `_NSURLErrorNWPathKey` value when the error carried one.
  public static func make(domain: String, code: Int, path: String?) -> WatchNetFailure {
    let parsed = path.map(parsePath)
    return WatchNetFailure(
      kind: classify(domain: domain, code: code, pathReason: parsed?.reason), domain: domain, code: code,
      pathStatus: parsed?.status)
  }

  /// A non-2xx answer.
  public static func http(status: Int) -> WatchNetFailure {
    WatchNetFailure(kind: .http(status), domain: "http", code: status, pathStatus: nil)
  }

  static func classify(domain: String, code: Int, pathReason: String?) -> Kind {
    guard domain == NSURLErrorDomain else { return .other }
    switch code {
    case -1009:
      let reason = pathReason?.lowercased() ?? ""
      return reason.contains("denied") || reason.contains("policy") ? .policyDenied : .offline
    case -1206 ... -1200: return .tls
    case -1001: return .timeout
    case -1003: return .cannotResolve
    default: return .other
    }
  }

  /// `unsatisfied (Path was denied by NECP policy), interface: en0` -> status `unsatisfied`, reason the parenthesis.
  public static func parsePath(_ description: String) -> (status: String, reason: String?) {
    let head = description.prefix { $0 != " " && $0 != "," && $0 != "(" }
    var reason: String?
    if let open = description.firstIndex(of: "("), let close = description[open...].firstIndex(of: ")") {
      reason = String(description[description.index(after: open)..<close])
    }
    return (String(head), reason)
  }
}

public enum WatchNetText {
  /// One short line for the reason. `code` fills the generic line.
  public static func reason(
    _ kind: WatchNetFailure.Kind, code: Int = 0, preferredLanguages: [String] = Locale.preferredLanguages
  ) -> String {
    func t(_ key: String, _ values: [String: String] = [:]) -> String {
      NativeText.text(key, values, preferredLanguages: preferredLanguages)
    }
    switch kind {
    case .offline: return t("watch.net.offline")
    case .policyDenied: return t("watch.net.policyDenied")
    case .tls: return t("watch.net.tls")
    case .timeout: return t("watch.net.timeout")
    case .http(let status): return t("watch.net.http", ["status": String(status)])
    case .cannotResolve: return t("watch.net.cannotResolve")
    case .other: return t("watch.net.other", ["code": String(code)])
    }
  }

  /// The Settings pointer, for the failures the app's network permission can cause.
  public static func hint(_ kind: WatchNetFailure.Kind, preferredLanguages: [String] = Locale.preferredLanguages)
    -> String?
  {
    switch kind {
    case .offline, .policyDenied: return NativeText.text("watch.net.hint", [:], preferredLanguages: preferredLanguages)
    default: return nil
    }
  }
}
