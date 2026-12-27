import SwiftUI
import WatchKit
import os

/// The effects of the review: the set, its picture and the answers, all with the watch's own credential against the
/// notification's own hub. What each answer means is `WatchReview`'s to say.
@MainActor
final class WatchReviewModel: ObservableObject {
  /// The watch often goes through the phone or a radio that is just waking up: longer than the phone's own wait.
  private nonisolated static let timeout: TimeInterval = 20

  private let log = Logger(subsystem: "watch", category: "review")
  @Published private(set) var review = WatchReview()
  @Published private(set) var picture: CGImage?
  private var path: String?
  private var hub: WatchHubTarget = .none
  private var loading: Task<Void, Never>?

  /// Called every time the page appears: a load cut by the page going away starts again, anything else stays.
  func appear(userInfo: [AnyHashable: Any]?) {
    guard review.missing != nil, loading == nil else { return }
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
    guard let next = review.reloading() ?? review.reloadingPicture() else { return }
    review = next
    load()
  }

  func answer(_ id: String) { send(review.answering(id)) }
  func resend() { send(review.resending()) }
  func chooseOther() { review = review.choosingOther() }
  func leaveOther() { review = review.leavingOther() }
  func next() { review = review.next() }
  func confirmCount() { send(review.confirmingCount()) }
  func disputeCount() { review = review.disputingCount() }
  func turn(to index: Int) { review = review.turning(to: index) }
  func report() { send(review.reportingCount()) }
  func leaveNumber() { review = review.leavingNumber() }

  // MARK: effects

  /// Whatever is missing: the set and then its picture, or the picture alone.
  private func load() {
    guard let path else { return }
    loading = Task { [weak self] in
      guard let self else { return }
      if self.review.missing == .set { await self.loadSet(path: path) }
      if !Task.isCancelled, self.review.missing == .picture { await self.loadPicture() }
      if !Task.isCancelled { self.loading = nil }
    }
  }

  private func loadSet(path: String) async {
    let reply = await call(maxBody: ReviewSetDecoder.maxBodyBytes) { ReviewClient.setRequest(path: path, credentials: $0) }
    guard !Task.isCancelled else { return }
    switch WatchReview.readSet(reply, reference: path) {
    case .failure(let problem):
      review = review.failed(problem)
      log.notice("review not shown: \(String(describing: problem), privacy: .public)")
    case .success(let set):
      review = review.ready(set)
      log.notice("review ready boxes=\(set.boxes.count, privacy: .public) zones=\(set.zones.count, privacy: .public)")
    }
  }

  private func loadPicture() async {
    guard let framePath = review.state?.review.frame?.path else { return }
    let started = Date()
    let reply = await call(maxBody: ReviewClient.maxFrameBytes) {
      ReviewClient.frameRequest(path: framePath, width: WatchReview.pictureSide, credentials: $0)
    }
    guard !Task.isCancelled else { return }
    var problem = WatchReview.Problem.noPicture
    switch WatchReview.readFrame(reply) {
    case .failure(let found): problem = found
    case .success(let data):
      let decoded = await Self.decode(data)
      guard !Task.isCancelled else { return }
      if case .success(let image) = decoded {
        picture = image
        review = review.pictureShown()
        log.notice("review picture bytes=\(data.count, privacy: .public) ms=\(Int(Date().timeIntervalSince(started) * 1000), privacy: .public)")
        return
      }
    }
    review = review.pictureFailed(problem)
    log.notice(
      "review picture not shown: \(String(describing: problem), privacy: .public) ms=\(Int(Date().timeIntervalSince(started) * 1000), privacy: .public)")
  }

  /// The value hands out a send at most once per tap, so a double tap has nothing to send.
  private func send(_ started: WatchReview.Send?) {
    guard let started, let path else { return }
    review = started.review
    let (answers, count) = (started.answers, started.count)
    Task {
      let reply = await call(maxBody: ReviewSetDecoder.maxBodyBytes) {
        ReviewClient.submitRequest(path: path, answers: answers, count: count, credentials: $0)
      }
      let finished = review.finishing(reply)
      let saved = finished.tookAnswer
      review = finished.goingOn()
      WKInterfaceDevice.current().play(saved ? .success : .failure)
      log.notice("review answer finished saved=\(saved, privacy: .public)")
    }
  }

  private func call(maxBody: Int, _ build: @escaping @Sendable (ApiCredentials) -> URLRequest?) async -> WatchReview.Reply {
    let result = await WatchHub.shared.authorized(hub: hub, maxBody: maxBody, plane: WatchReview.plane) { base, token in
      var request = build(ApiCredentials(endpoint: base, token: token))
      request?.timeoutInterval = Self.timeout
      return request
    }
    return result.reply
  }

  nonisolated private static func decode(_ data: Data) async -> Swift.Result<CGImage, ReviewClient.LoadFailure> {
    ReviewPicture.decode(data, maxSide: WatchReview.pictureSide)
  }
}
