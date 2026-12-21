import Foundation

/// One media item the service extension may download as the collapsed picture.
struct AttachmentCandidate: Equatable {
  let mediaType: String
  /// The attachment value `artifact:<id>`.
  let path: String
  let byteCap: Int
}

/// Why one attachment attempt produced no attachment; `reason` is what the log line carries.
enum AttachmentFailure: Error, Equatable {
  case invalidPath
  case insecureEndpoint
  case noCredentials
  case download(DownloadError)
  case unsupportedType
  case fileMove(String)
  case attachmentInit(String)

  var isCredentialRefusal: Bool {
    if case .download(.refused(.credential)) = self { return true }
    return false
  }

  var reason: String {
    switch self {
    case .invalidPath: return "invalid-path"
    case .insecureEndpoint: return "insecure-endpoint"
    case .noCredentials: return "no-credentials"
    case .download(let error): return error.reason
    case .unsupportedType: return "bad-mime-or-extension"
    case .fileMove(let detail): return "file-move-failed: \(detail)"
    case .attachmentInit(let detail): return "attachment-init-failed: \(detail)"
    }
  }
}

/// The order in which the extension tries to get a collapsed picture, and the loop that walks it.
enum AttachmentPlan {
  /// Most attempts per push: each can cost a full download, and the extension lives about 30 seconds.
  static let maxAttempts = 3
  /// The part of the extension's time the attempts may use together.
  static let budget: TimeInterval = 24
  static let perAttemptTimeout: TimeInterval = 20
  /// Below this much time left a new download cannot finish: stop trying.
  static let minimumUsefulTime: TimeInterval = 2

  /// Every image first, then every GIF, then the other capped items in payload order. Audio
  /// never: it reaches the strip through the hand-over only. An item with no byte cap is not a file.
  static func candidates(from attachments: [PushAttachment]) -> [AttachmentCandidate] {
    func rank(_ mediaType: String) -> Int {
      switch mediaType.uppercased() {
      case MediaItem.Kind.image.rawValue.uppercased(): return 0
      case "GIF": return 1
      default: return 2
      }
    }
    let usable: [(rank: Int, candidate: AttachmentCandidate)] = attachments.compactMap {
      let type = $0.mediaType.uppercased()
      guard type != MediaItem.Kind.audio.rawValue.uppercased(), let cap = AttachmentPolicy.byteCap(mediaType: type)
      else { return nil }
      return (rank(type), AttachmentCandidate(mediaType: $0.mediaType, path: $0.value, byteCap: cap))
    }
    // Stable by construction: the rank breaks ties by the original position.
    return usable.enumerated().sorted { ($0.element.rank, $0.offset) < ($1.element.rank, $1.offset) }
      .map { $0.element.candidate }
  }

  struct Outcome<Value> {
    /// 1-based position of the attempt that worked.
    let attempt: Int
    let candidate: AttachmentCandidate
    let value: Value
  }

  /// Tries the candidates in order and stops at the first that yields a value. `attempt` receives the
  /// time it may use; every failure goes to `onFailure` with its 1-based attempt number.
  static func firstAttachment<Value>(
    of candidates: [AttachmentCandidate], now: () -> Date = Date.init,
    attempt: (AttachmentCandidate, TimeInterval) async throws -> Value,
    onFailure: (Int, AttachmentCandidate, AttachmentFailure) -> Void
  ) async -> Outcome<Value>? {
    let deadline = now().addingTimeInterval(budget)
    for (offset, candidate) in candidates.prefix(maxAttempts).enumerated() {
      let remaining = deadline.timeIntervalSince(now())
      if Task.isCancelled || remaining < minimumUsefulTime { return nil }
      do {
        let value = try await attempt(candidate, min(perAttemptTimeout, remaining))
        return Outcome(attempt: offset + 1, candidate: candidate, value: value)
      } catch let failure as AttachmentFailure {
        onFailure(offset + 1, candidate, failure)
        // A refused credential is refused for every candidate: the next one would draw the same 401.
        if failure.isCredentialRefusal || failure == .noCredentials { return nil }
      } catch {
        onFailure(offset + 1, candidate, .download(.network(0)))
      }
    }
    return nil
  }
}
