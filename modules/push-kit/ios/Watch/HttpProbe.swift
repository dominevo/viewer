import Foundation

/// One plain HTTPS GET, reported like the other probes. Two of them separate an app-policy refusal from an address
/// problem: a public host the app has no reason to be refused from, and the hub's own base.
enum HttpProbe {
  static let controlURL = URL(string: "https://www.apple.com/library/test/success.html")

  /// Any HTTP answer is a pass (the network path works, whatever the status says); a transport error is a fail that
  /// names the code and the path status. The result never carries the URL.
  static func run(id: String, title: String, url: URL?) async -> ProbeResult {
    var result = ProbeResult(id: id, title: title, status: .running)
    guard let url else {
      result.status = .fail
      result.error = "no address to probe"
      return result
    }
    var request = URLRequest(url: url, timeoutInterval: 15)
    request.httpMethod = "GET"
    let started = Date()
    do {
      let (_, response) = try await URLSession(configuration: .ephemeral).data(for: request)
      let status = (response as? HTTPURLResponse)?.statusCode
      result.status = status == nil ? .fail : .pass
      result.metrics = [
        ProbeMetric(name: "status", value: status.map(String.init) ?? "none"),
        ProbeMetric(name: "ms", value: String(Int(Date().timeIntervalSince(started) * 1000))),
      ]
    } catch {
      let failure = WatchNetFailure.from(error)
      result.status = .fail
      result.metrics = [
        ProbeMetric(name: "code", value: "\(failure.domain) \(failure.code)"),
        ProbeMetric(name: "kind", value: String(describing: failure.kind)),
        ProbeMetric(name: "path", value: failure.pathStatus ?? "none"),
      ]
      result.error = ProbeText.describe(error)
    }
    return result
  }
}
