import Foundation

// The answers of an answer block (planning#1504): `POST content/<dlv>/answers` for each answer as it is given and
// `GET content/<dlv>/answers` for the state when the notification opens, both with the device credential, like
// `review/<dlv>`. The hub keeps the first answer of a step; a repeat is `already`, with the choice that stands. Nothing
// here logs a step, a choice, a host or the credential: a status word is all that leaves.

/// One answer: the step, the choice, and when the person tapped (epoch milliseconds; the hub clamps it).
public struct AskAnswer: Equatable, Sendable {
  public let step: String
  public let choice: String
  public let at: Int64

  public init(step: String, choice: String, at: Int64) {
    self.step = step
    self.choice = choice
    self.at = at
  }

  /// Whether this could be an answer at all: ids within the block's own bounds.
  public var isWellFormed: Bool { AskLimits.isStepID(step) && AskLimits.isChoiceID(choice) }
}

/// What the hub said about one answer of a POST.
public struct AskAnswerResult: Equatable, Sendable {
  public enum Status: Equatable, Sendable {
    case saved
    /// The step was answered before; `choice` is the one that stands, when the hub named it.
    case already(choice: String?)
    /// `unknown-step` or `unknown-choice`: sending it again changes nothing.
    case refused
  }

  public let step: String
  public let status: Status
}

public enum AskAnswersClient {
  public static let timeout: TimeInterval = ReviewClient.timeout
  /// The hub takes 1 to 10 answers in a body of at most 4 KB.
  public static let maxAnswersPerPost = 10
  public static let maxPostBytes = 4 * 1024
  /// The most a state or a result list may be: ten steps of bounded ids.
  public static let maxAnswerBytes = 16 * 1024

  /// The delivery of a content reference (`content/<dlv>`), the only place a block's delivery is read from.
  public static func delivery(ofContentPath path: String) -> String? { NotificationContentClient.segments(of: path)?[1] }

  /// `content/<dlv>/answers`.
  static func segments(delivery: String) -> [String]? {
    HubRoute.isDeliveryRef(delivery) ? ["content", delivery, "answers"] : nil
  }

  public static func stateRequest(delivery: String, credentials: ApiCredentials) -> URLRequest? {
    segments(delivery: delivery).flatMap {
      HubRoute.request(.pipelineAnalytics, segments: $0, method: "GET", credentials: credentials, timeout: timeout)
    }
  }

  public static func postRequest(delivery: String, answers: [AskAnswer], credentials: ApiCredentials) -> URLRequest? {
    guard (1...maxAnswersPerPost).contains(answers.count), let segments = segments(delivery: delivery),
      var request = HubRoute.request(
        .pipelineAnalytics, segments: segments, method: "POST", credentials: credentials, timeout: timeout)
    else { return nil }
    let body: [String: Any] = ["answers": answers.map { ["step": $0.step, "choice": $0.choice, "at": NSNumber(value: $0.at)] }]
    guard let data = try? JSONSerialization.data(withJSONObject: body, options: [.sortedKeys]), data.count <= maxPostBytes
    else { return nil }
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = data
    return request
  }

  /// What a POST means for the answers it carried.
  public enum PostOutcome: Equatable, Sendable {
    /// A 200: each answer has its own result. One the hub did not name stays queued.
    case results([AskAnswerResult])
    /// The hub's own 404 (`unknown`, `expired`), 410, 400, 413: these answers are never taken. The word is a log reason.
    case dropped(String)
    /// 503, 429, no network, 401, a 404 that is not the hub's own, anything else: kept and sent again later.
    case kept(String)
  }

  public static func postOutcome(for response: LiveGrant.Response) -> PostOutcome {
    guard let status = response.status else { return .kept("network") }
    switch status {
    case 200: return (response.overCap ? nil : parseResults(response.body)).map(PostOutcome.results) ?? .kept("bad-body")
    case 404:
      // Only the route's own refusal ends an answer. A 404 with any other body (a proxy, a path that is not this
      // route, a hub that does not have it yet) says nothing about the delivery: the answer waits out its day.
      return goneReason(response.body).map(PostOutcome.dropped) ?? .kept("http-404")
    case 410, 400, 413: return .dropped("http-\(status)")
    case 401: return .kept("unauthorized")
    default: return .kept("http-\(status)")
    }
  }

  /// The `reason` of the route's own 404: `unknown` or `expired`, nil for any other body.
  static let goneReasons: Set<String> = ["unknown", "expired"]

  static func isGone(_ reason: String) -> Bool { goneReasons.contains(reason) }

  static func goneReason(_ body: Data) -> String? {
    guard body.count <= maxAnswerBytes, let root = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any],
      let reason = root["reason"] as? String, goneReasons.contains(reason)
    else { return nil }
    return reason
  }

  /// The per-answer results; nil when the body is not a result list. An entry this build cannot read is left out.
  static func parseResults(_ body: Data) -> [AskAnswerResult]? {
    guard body.count <= maxAnswerBytes, let root = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any],
      let list = root["results"] as? [Any]
    else { return nil }
    return list.compactMap { entry in
      guard let object = entry as? [String: Any], let step = id(object["step"], AskLimits.isStepID),
        let status = object["status"] as? String
      else { return nil }
      switch status {
      case "saved": return AskAnswerResult(step: step, status: .saved)
      case "already": return AskAnswerResult(step: step, status: .already(choice: id(object["choice"], AskLimits.isChoiceID)))
      case "refused": return AskAnswerResult(step: step, status: .refused)
      default: return nil
      }
    }
  }

  /// The answers that stand on the hub; nil when they could not be read (the block then starts fresh). Only version 1
  /// is read: a newer state is not guessed at.
  public static func stateOutcome(for response: LiveGrant.Response) -> [AskAnswer]? {
    guard response.status == 200, !response.overCap, response.body.count <= maxAnswerBytes,
      let root = (try? JSONSerialization.jsonObject(with: response.body)) as? [String: Any],
      (root["v"] as? NSNumber)?.intValue == 1, let list = root["answers"] as? [Any]
    else { return nil }
    return list.compactMap { entry in
      guard let object = entry as? [String: Any], let step = id(object["step"], AskLimits.isStepID),
        let choice = id(object["choice"], AskLimits.isChoiceID)
      else { return nil }
      return AskAnswer(step: step, choice: choice, at: (object["at"] as? NSNumber)?.int64Value ?? 0)
    }
  }

  private static func id(_ raw: Any?, _ accepts: (String) -> Bool) -> String? {
    guard let raw, !(raw is NSNumber), let value = raw as? String, accepts(value) else { return nil }
    return value
  }

  /// One POST. A 401 is the credential and is reported once to `onCredentialRefused`, like every hub call of the extension.
  public static func post(
    delivery: String, answers: [AskAnswer], credentials: ApiCredentials, transport: CameraControls.Transport,
    onCredentialRefused: CredentialRefusedHandler? = nil, completion: @escaping (PostOutcome) -> Void
  ) {
    guard let request = postRequest(delivery: delivery, answers: answers, credentials: credentials) else {
      // A clear-text endpoint may be replaced by a secure one later; a body that cannot be built never can.
      let insecure = credentials.endpoint.scheme?.lowercased() != "https"
      return completion(insecure ? .kept("insecure-endpoint") : .dropped("bad-request"))
    }
    transport.send(request, maxBodyBytes: maxAnswerBytes) { response in
      report(response, credentials: credentials, to: onCredentialRefused)
      completion(postOutcome(for: response))
    }
  }

  /// One read of the state. With no answers `reason` says why: one of `goneReasons` when the hub itself says that the
  /// delivery is over (`isGone`), else a log word.
  public static func loadState(
    delivery: String, credentials: ApiCredentials, transport: CameraControls.Transport,
    onCredentialRefused: CredentialRefusedHandler? = nil, completion: @escaping ([AskAnswer]?, _ reason: String) -> Void
  ) {
    guard let request = stateRequest(delivery: delivery, credentials: credentials) else { return completion(nil, "bad-request") }
    transport.send(request, maxBodyBytes: maxAnswerBytes) { response in
      report(response, credentials: credentials, to: onCredentialRefused)
      let answers = stateOutcome(for: response)
      let gone = response.status == 404 ? goneReason(response.body) : nil
      completion(answers, answers != nil ? "ok" : gone ?? response.status.map { $0 == 200 ? "bad-body" : "http-\($0)" } ?? "network")
    }
  }

  private static func report(_ response: LiveGrant.Response, credentials: ApiCredentials, to handler: CredentialRefusedHandler?) {
    guard response.status == 401 else { return }
    HubRefusal.of(status: 401, body: response.body).reportRefusal(token: credentials.token, to: handler)
  }
}
