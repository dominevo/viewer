import Foundation

/// Where one probe stands. `unsupported` means the precondition (an API, a permission, a session) was refused, so the
/// probe itself never ran; `fail` means it ran and the capability did not hold.
enum ProbeStatus: String, Equatable {
  case idle, running, pass, fail, unsupported
}

struct ProbeMetric: Equatable {
  let name: String
  let value: String
}

/// One probe's answer. Invented measurements only; never a URL, a host or a credential (see `ProbeText.scrub`).
struct ProbeResult: Identifiable, Equatable {
  let id: String
  var title: String
  var status: ProbeStatus = .idle
  var metrics: [ProbeMetric] = []
  var error: String?

  /// The property-list form sent to the phone (WatchConnectivity takes nothing else).
  var wire: [String: Any] {
    var body: [String: Any] = [
      "id": id,
      "title": title,
      "status": status.rawValue,
      "metrics": metrics.map { ["name": $0.name, "value": $0.value] },
    ]
    if let error { body["error"] = ProbeText.scrub(error) }
    return body
  }
}

enum ProbeText {
  /// Error text can quote a URL (`NSURLErrorFailingURLStringErrorKey`): drop every URL-looking token before the text
  /// is shown, sent or logged.
  static func scrub(_ text: String) -> String {
    text.split(separator: " ", omittingEmptySubsequences: false)
      .map { $0.contains("://") || $0.contains("sig=") ? "<url>" : String($0) }
      .joined(separator: " ")
  }

  static func describe(_ error: Error) -> String {
    let ns = error as NSError
    return scrub("\(ns.domain) \(ns.code): \(ns.localizedDescription)")
  }
}

/// What the phone hands the watch. A signed live path with a life of minutes, never a token.
struct ProbeConfig: Equatable {
  let hub: String
  let path: String
  /// Epoch milliseconds.
  let exp: Double

  init?(_ body: [String: Any]) {
    guard let hub = body["hub"] as? String, let path = body["path"] as? String, let exp = body["exp"] as? Double,
      path.hasPrefix("/"), URL(string: hub) != nil
    else { return nil }
    self.hub = hub
    self.path = path
    self.exp = exp
  }

  var isExpired: Bool { Date().timeIntervalSince1970 * 1000 >= exp }

  /// `wss://host/trpc`: the hub's tRPC socket upgrades with no credential (a socket with no token stays open as an
  /// anonymous one), which is all a transport probe needs.
  var webSocketURL: URL? {
    guard var parts = URLComponents(string: hub) else { return nil }
    parts.scheme = parts.scheme == "https" ? "wss" : "ws"
    parts.path = "/trpc"
    return parts.url
  }

  func liveURL(after seq: Int) -> URL? {
    URL(string: hub + path + "&after=\(seq)")
  }
}

enum ProbeConstants {
  static let notificationCategory = "dominevo.watchprobe"
  static let configDefaultsKey = "watchprobe.config"
  static let holdSeconds = 60
}

/// The config survives a relaunch: the phone sends it once and the watch app may start much later.
enum ProbeConfigStore {
  static func save(_ config: ProbeConfig) {
    UserDefaults.standard.set(["hub": config.hub, "path": config.path, "exp": config.exp], forKey: ProbeConstants.configDefaultsKey)
  }

  static func load() -> ProbeConfig? {
    guard let body = UserDefaults.standard.dictionary(forKey: ProbeConstants.configDefaultsKey) else { return nil }
    return ProbeConfig(body)
  }
}
