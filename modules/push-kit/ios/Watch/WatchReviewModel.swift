import SwiftUI
import WatchKit
import os

/// The effects of the review: the set, its picture and the answers, all with the watch's own credential against the
/// notification's own hub. What each answer means is `WatchReview`'s to say.
@MainActor
final class WatchReviewModel: ObservableObject {
  /// The watch often goes through the phone or a radio that is just waking up: longer than the phone's own wait.
  private nonisolated static let timeout: TimeInterval = 20
  private nonisolated static let maxDrawnSide = 1280

  private let log = Logger(subsystem: "watch", category: "review")
  @Published private(set) var review = WatchReview()
  @Published private(set) var picture: CGImage?
  private var path: String?
  private var hub: WatchHubTarget = .none
  private var loading: Task<Void, Never>?

  /// Called every time the page appears: a load cut by the page going away starts again, anything else stays.
  func appear(userInfo: [AnyHashable: Any]?) {
    guard review.screen == .loading, loading == nil else { return }
    guard let userInfo, let path = ReviewHandOver.path(fromUserInfo: userInfo) else {
      review = review.failed(.expired)
      return
    }
    self.path = path
    hub = WatchHub.shared.resolvedTarget(forBase: userInfo[PushKitUserInfo.hub] as? String)
    load()
  }

  /// Only the load is dropped. An answer on its way is left to finish: the viewer tapped it.
  func disappear() {
    loading?.cancel()
    loading = nil
  }

  func reload() {
    guard let next = review.reloading() else { return }
    review = next
    load()
  }

  func answer(_ id: String) { send(review.answering(id)) }
  func resend() { send(review.resending()) }
  func chooseOther() { review = review.choosingOther() }
  func leaveOther() { review = review.leavingOther() }
  func next() { review = review.next() }

  // MARK: effects

  private func load() {
    guard let path else { return }
    loading = Task { [weak self] in
      guard let self else { return }
      let loaded = await self.read(path: path)
      guard !Task.isCancelled else { return }
      self.loading = nil
      switch loaded {
      case .failure(let problem):
        self.review = self.review.failed(problem)
        self.log.notice("review not shown: \(String(describing: problem), privacy: .public)")
      case .success(let (set, image)):
        self.picture = image
        self.review = self.review.ready(set)
        self.log.notice("review ready boxes=\(set.boxes.count, privacy: .public) zones=\(set.zones.count, privacy: .public)")
      }
    }
  }

  private func read(path: String) async -> Swift.Result<(ReviewSet, CGImage), WatchReview.Problem> {
    let setReply = await call(maxBody: ReviewSetDecoder.maxBodyBytes) { ReviewClient.setRequest(path: path, credentials: $0) }
    switch WatchReview.readSet(setReply, reference: path) {
    case .failure(let problem): return .failure(problem)
    case .success(let set):
      guard !set.boxes.isEmpty else { return .failure(.nothing) }
      let framePath = set.frame.path
      let frameReply = await call(maxBody: ReviewClient.maxFrameBytes) {
        ReviewClient.frameRequest(path: framePath, credentials: $0)
      }
      switch WatchReview.readFrame(frameReply) {
      case .failure(let problem): return .failure(problem)
      case .success(let data):
        guard case .success(let image) = await Self.decode(data) else { return .failure(.noPicture) }
        return .success((set, image))
      }
    }
  }

  /// The value hands out a send at most once per tap, so a double tap has nothing to send.
  private func send(_ started: (review: WatchReview, answers: [ReviewAnswerChoice])?) {
    guard let started, let path else { return }
    review = started.review
    let answers = started.answers
    Task {
      let reply = await call(maxBody: ReviewSetDecoder.maxBodyBytes) {
        ReviewClient.submitRequest(path: path, answers: answers, credentials: $0)
      }
      review = review.finishing(reply)
      let saved = review.screen == .done(saved: true)
      WKInterfaceDevice.current().play(saved ? .success : .failure)
      log.notice("review answer finished saved=\(saved, privacy: .public)")
    }
  }

  /// `.controls`: the hub answers 401 `scope` to a watch that may not review, and on the media plane that word would
  /// unpair a watch whose credential is fine for everything else.
  private func call(maxBody: Int, _ build: @escaping @Sendable (ApiCredentials) -> URLRequest?) async -> WatchReview.Reply {
    let result = await WatchHub.shared.authorized(hub: hub, maxBody: maxBody, plane: .controls) { base, token in
      var request = build(ApiCredentials(endpoint: base, token: token))
      request?.timeoutInterval = Self.timeout
      return request
    }
    switch result {
    case .unpaired: return .unpaired
    case .unreachable: return .unreachable
    case .oversize: return .oversize
    case .response(let data, let http): return .response(status: http.statusCode, body: data)
    }
  }

  nonisolated private static func decode(_ data: Data) async -> Swift.Result<CGImage, ReviewClient.LoadFailure> {
    ReviewPicture.decode(data, maxSide: maxDrawnSide)
  }
}
