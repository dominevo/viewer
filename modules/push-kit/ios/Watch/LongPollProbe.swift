import Foundation

/// 60 s of `after=<seq>` polling on the hub's signed jpeg-live plane: one request is one picture, answered 200 with
/// `X-Frame-Seq`, or 304 / 204 when nothing newer came inside the server's poll window.
final class LongPollProbe: @unchecked Sendable {
  let id: String
  let title: String

  init(id: String = "long-poll", title: String = "Long-poll, jpeg live") {
    self.id = id
    self.title = title
  }

  func run(config: ProbeConfig, holdSeconds: Int) async -> ProbeResult {
    var result = ProbeResult(id: id, title: title, status: .running)
    if config.isExpired {
      result.status = .fail
      result.error = "the signed link expired; send the config again from the phone"
      return result
    }
    let configuration = URLSessionConfiguration.ephemeral
    configuration.timeoutIntervalForRequest = 15
    configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
    let session = URLSession(configuration: configuration)
    defer { session.finishTasksAndInvalidate() }

    let started = Date()
    var seq = 0
    var frames = 0
    var requests = 0
    var bytes = 0
    var arrivals: [Date] = []
    var statuses: [Int: Int] = [:]
    var errors: [String] = []
    var cancelled = false

    while Date().timeIntervalSince(started) < Double(holdSeconds) {
      if Task.isCancelled {
        cancelled = true
        break
      }
      guard let url = config.liveURL(after: seq) else { break }
      requests += 1
      do {
        let (data, response) = try await session.data(from: url)
        guard let http = response as? HTTPURLResponse else { continue }
        statuses[http.statusCode, default: 0] += 1
        if http.statusCode == 200 {
          frames += 1
          bytes += data.count
          arrivals.append(Date())
          if let raw = http.value(forHTTPHeaderField: "X-Frame-Seq"), let next = Int(raw) { seq = next }
        } else if http.statusCode != 304 && http.statusCode != 204 {
          if let refusal = http.value(forHTTPHeaderField: "X-Jpeg-Live-Refusal") { errors.append("refusal \(refusal)") }
          try? await Task.sleep(nanoseconds: 2_000_000_000)
        }
      } catch {
        if Task.isCancelled {
          cancelled = true
          break
        }
        errors.append(ProbeText.describe(error))
        try? await Task.sleep(nanoseconds: 2_000_000_000)
      }
    }

    let gaps = zip(arrivals.dropFirst(), arrivals).map { $0.timeIntervalSince($1) * 1000 }.sorted()
    let median = gaps.isEmpty ? nil : gaps[gaps.count / 2]
    result.metrics = [
      ProbeMetric(name: "elapsed s", value: String(format: "%.1f", Date().timeIntervalSince(started))),
      ProbeMetric(name: "frames", value: "\(frames)"),
      ProbeMetric(name: "requests", value: "\(requests)"),
      ProbeMetric(name: "median interval ms", value: median.map { String(format: "%.0f", $0) } ?? "-"),
      ProbeMetric(name: "max interval ms", value: gaps.last.map { String(format: "%.0f", $0) } ?? "-"),
      ProbeMetric(name: "bytes", value: "\(bytes)"),
      ProbeMetric(name: "statuses", value: statuses.sorted { $0.key < $1.key }.map { "\($0.key)x\($0.value)" }.joined(separator: " ")),
      ProbeMetric(name: "errors", value: "\(errors.count)"),
    ]
    if cancelled { result.metrics.append(ProbeMetric(name: "ended early", value: "yes")) }
    result.error = errors.last
    result.status = frames > 0 && errors.isEmpty && !cancelled ? .pass : .fail
    return result
  }
}
