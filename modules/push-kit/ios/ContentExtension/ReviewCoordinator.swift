import ImageIO
import UIKit

/// Loads the review set of the notification on screen, owns its `ReviewState` and keeps the canvas and the bar drawn from
/// it. Nothing is shown until the set AND its frame are in: a read that fails, expires, is refused or has no box leaves
/// the notification exactly as it was. The frame's bytes are shown as they came; boxes are drawn over them.
@MainActor
final class ReviewCoordinator {
  private nonisolated static let maxDrawnSide = 1280

  private let canvas: ReviewCanvasView
  private let bar: ReviewBarView
  private let transport: CameraControls.Transport
  private let log: PushKitLog
  private var path: String?
  private var credentials: ApiCredentials?
  private var onCredentialRefused: CredentialRefusedHandler?
  /// Bumped on every `reset`: an answer for a previous notification is dropped.
  private var generation = StaleGuard()

  private(set) var state: ReviewState?

  /// The set and its frame are in (called once, with the frame as a picture for the strip).
  var onReady: ((UIImage) -> Void)?
  /// The state changed: the layout may have.
  var onChange: (() -> Void)?

  var isReady: Bool { state != nil }
  var isOpen: Bool { state?.isOpen ?? false }

  init(canvas: ReviewCanvasView, bar: ReviewBarView, transport: CameraControls.Transport = URLSessionControlsTransport(), log: PushKitLog) {
    self.canvas = canvas
    self.bar = bar
    self.transport = transport
    self.log = log
    canvas.onTapBox = { [weak self] id in self?.apply { $0.selecting(id) } }
    bar.onToggle = { [weak self] in self?.apply { $0.toggled() } }
    bar.onSelectBox = { [weak self] id in self?.apply { $0.selecting(id) } }
    bar.onChoose = { [weak self] id in self?.apply { $0.choosing(id) } }
    bar.onMore = { [weak self] in self?.apply { $0.revealingMore() } }
    bar.onSend = { [weak self] in self?.send() }
  }

  func reset() {
    generation.advance()
    state = nil
    path = nil
    credentials = nil
    onCredentialRefused = nil
  }

  func start(path: String, credentials: ApiCredentials?, onCredentialRefused: CredentialRefusedHandler?) {
    guard let credentials else { return log.info("review skipped", ["reason": "no-credentials"]) }
    self.path = path
    self.credentials = credentials
    self.onCredentialRefused = onCredentialRefused
    let token = generation.current
    let transport = self.transport
    ReviewClient.load(path: path, credentials: credentials, transport: transport, onCredentialRefused: onCredentialRefused) { [weak self] result in
      DispatchQueue.main.async {
        guard let self, self.generation.isCurrent(token) else { return }
        switch result {
        case .failure(let failure): self.log.info("review unavailable", ["reason": failure.logReason])
        case .success(let set) where set.boxes.isEmpty: self.log.info("review unavailable", ["reason": "no-boxes"])
        case .success(let set): self.loadFrame(of: set, token: token)
        }
      }
    }
  }

  private func loadFrame(of set: ReviewSet, token: Int) {
    guard let credentials else { return }
    ReviewClient.loadFrame(path: set.frame.path, credentials: credentials, transport: transport, onCredentialRefused: onCredentialRefused) {
      [weak self] result in
      // Decoded off the main thread, bounded: the extension has little memory.
      let decoded: Swift.Result<UIImage, ReviewClient.LoadFailure> = result.flatMap { Self.picture(from: $0) }
      DispatchQueue.main.async {
        guard let self, self.generation.isCurrent(token) else { return }
        switch decoded {
        case .failure(let failure): self.log.info("review unavailable", ["reason": failure.logReason])
        case .success(let image):
          // Boxes are fractions of the picture: the picture's own aspect lays them out, whatever the hub declared.
          let drawn = set.frame.reconciled(imageWidth: Double(image.size.width), imageHeight: Double(image.size.height))
          if drawn.disagrees { self.log.warning("review frame size disagrees with the picture") }
          let initial = ReviewState(review: set.with(frame: drawn.frame))
          self.state = initial
          self.canvas.show(image: image, state: initial)
          self.bar.render(initial)
          self.log.info("review ready", ["boxes": set.boxes.count, "zones": set.zones.count])
          self.onReady?(image)
          self.onChange?()
        }
      }
    }
  }

  /// The picture's declared size is read from its header and judged before a pixel is decoded.
  private nonisolated static func picture(from data: Data) -> Swift.Result<UIImage, ReviewClient.LoadFailure> {
    guard let source = CGImageSourceCreateWithData(data as CFData, nil),
      let header = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
      let width = (header[kCGImagePropertyPixelWidth] as? NSNumber)?.intValue,
      let height = (header[kCGImagePropertyPixelHeight] as? NSNumber)?.intValue
    else { return .failure(.unavailable("bad-image")) }
    guard ReviewClient.frameFits(pixelWidth: width, pixelHeight: height) else { return .failure(.unavailable("image-too-large")) }
    guard
      let image = CGImageSourceCreateThumbnailAtIndex(
        source, 0,
        [
          kCGImageSourceCreateThumbnailFromImageAlways: true,
          kCGImageSourceCreateThumbnailWithTransform: true,
          kCGImageSourceThumbnailMaxPixelSize: maxDrawnSide,
        ] as CFDictionary)
    else { return .failure(.unavailable("bad-image")) }
    return .success(UIImage(cgImage: image))
  }

  // MARK: state

  private func apply(_ change: (ReviewState) -> ReviewState) {
    guard let current = state else { return }
    set(change(current))
  }

  private func set(_ next: ReviewState) {
    state = next
    canvas.update(next)
    bar.render(next)
    onChange?()
  }

  /// One request at a time: `beginningSend` refuses while one runs, so a double tap never sends twice.
  private func send() {
    guard let current = state, let path, let credentials, let begun = current.beginningSend() else { return }
    set(begun.state)
    let token = generation.current
    let count = begun.answers.count
    ReviewClient.submit(
      path: path, answers: begun.answers, credentials: credentials, transport: transport, onCredentialRefused: onCredentialRefused
    ) { [weak self] outcome in
      DispatchQueue.main.async {
        guard let self, self.generation.isCurrent(token), let latest = self.state else { return }
        self.log.info("review sent", ["answers": count, "outcome": Self.word(outcome)])
        self.set(latest.finishing(outcome))
      }
    }
  }

  private static func word(_ outcome: ReviewSendOutcome) -> String {
    switch outcome {
    case .results: return "results"
    case .notSent: return "not-sent"
    case .refused: return "refused"
    case .unavailable: return "unavailable"
    }
  }
}
