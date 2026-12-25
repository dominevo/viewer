import Foundation

/// How the upload is asked of the system: one place for what protects the session token in it.
public enum UploadTransfer {
  /// Fixed, so a later launch reaches the same transfers.
  public static let sessionIdentifier = "dominevo.personal-device.trail-upload"
  /// The system keeps the request, with the access token in it, until the transfer ends: never longer than this.
  public static let maxSeconds: Double = 2 * 60 * 60

  /// nil = no time to try in.
  public static func lifetime(seconds: Double) -> Double? {
    seconds.isFinite && seconds > 0 ? min(seconds, maxSeconds) : nil
  }

  /// nil = not https. The platform's own certificate check applies: no session here answers a challenge.
  public static func request(url: String, token: String) -> URLRequest? {
    guard let url = URL(string: url), url.scheme?.lowercased() == "https", url.host != nil else { return nil }
    var request = URLRequest(url: url)
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
    return request
  }

  public static func configuration(seconds: Double) -> URLSessionConfiguration {
    let config = URLSessionConfiguration.background(withIdentifier: sessionIdentifier)
    config.sessionSendsLaunchEvents = true
    config.isDiscretionary = false
    config.timeoutIntervalForResource = seconds
    config.httpMaximumConnectionsPerHost = 1
    config.httpShouldSetCookies = false
    config.httpCookieStorage = nil
    config.urlCache = nil
    config.urlCredentialStorage = nil
    return config
  }
}
