import Foundation

/// 60 s of long-poll on the hub's live plane (`/addon/stream-broker/live/<camera>`), with the WATCH's own credential:
/// one session, then `frame?sid&after=<seq>` until the time is up. A frame is 200 with `X-Frame-Seq`; 204 is the
/// keepalive of an unchanged picture; 410 means open a new session. Never the phone's token.
final class LongPollProbe: @unchecked Sendable {
  let id: String
  let title: String

  init(id: String = "long-poll", title: String = "Long-poll, live plane") {
    self.id = id
    self.title = title
  }

  private static let width = 320
  private static let fps = 2

  func run(config: ProbeConfig, holdSeconds: Int) async -> ProbeResult {
    var result = ProbeResult(id: id, title: title, status: .running)
    let camera = config.camera
    guard await WatchHub.shared.record() != nil else {
      result.status = .fail
      result.error = "not paired"
      return result
    }

    let started = Date()
    var seq: Int?
    var sid: String?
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
      requests += 1
      let outcome: WatchHubResult
      if let current = sid {
        let after = seq
        outcome = await WatchHub.shared.authorized { base, token in
          WatchHubWire.liveFrameRequest(hub: base, token: token, cameraId: camera, sid: current, after: after)
        }
      } else {
        outcome = await WatchHub.shared.authorized { base, token in
          WatchHubWire.liveSessionRequest(hub: base, token: token, cameraId: camera, width: Self.width, fps: Self.fps)
        }
      }
      switch outcome {
      case .unpaired:
        errors.append("unpaired")
        result.error = "unpaired"
        cancelled = true
      case .unreachable, .oversize:
        errors.append("unreachable")
        try? await Task.sleep(nanoseconds: 2_000_000_000)
      case .response(let data, let http):
        statuses[http.statusCode, default: 0] += 1
        if sid == nil {
          if http.statusCode == 200 || http.statusCode == 201, let opened = WatchHubWire.decodeLiveSession(data) {
            sid = opened.sid
          } else {
            errors.append(Self.refusalText(http, data))
            try? await Task.sleep(nanoseconds: 2_000_000_000)
          }
        } else if http.statusCode == 200 {
          frames += 1
          bytes += data.count
          arrivals.append(Date())
          if let raw = http.value(forHTTPHeaderField: "X-Frame-Seq"), let next = Int(raw) { seq = next }
        } else if http.statusCode == 410 {
          sid = nil
          seq = nil
        } else if http.statusCode != 204 {
          errors.append(Self.refusalText(http, data))
          let retry = Int(http.value(forHTTPHeaderField: "Retry-After") ?? "") ?? 2
          try? await Task.sleep(nanoseconds: UInt64(min(max(retry, 1), 10)) * 1_000_000_000)
        }
      }
      if cancelled { break }
    }

    if let closing = sid {
      _ = await WatchHub.shared.authorized { base, token in
        WatchHubWire.liveCloseRequest(hub: base, token: token, cameraId: camera, sid: closing)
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
    result.error = result.error ?? errors.last
    result.status = frames > 0 && errors.isEmpty && !cancelled ? .pass : .fail
    return result
  }

  private static func refusalText(_ http: HTTPURLResponse, _ data: Data) -> String {
    let reason = WatchHubWire.decodeLiveRefusal(data, header: http.value(forHTTPHeaderField: "X-Live-Refusal"))?.reason
    return "refusal \(http.statusCode) \(reason ?? "-")"
  }
}
