import UIKit

/// Loads the review set of the notification on screen, owns its `ReviewState` and keeps the canvas and the panel drawn from
/// it. It is ready only once the set AND its frame are in; a read that fails, expires, is refused or has no box ends the
/// phase the other way, and the controller gives the pane back. The frame's bytes are shown as they came; boxes are drawn over them.
@MainActor
final class ReviewCoordinator {
  private nonisolated static let maxDrawnSide = 1280

  private let canvas: ReviewCanvasView
  private let panel: ReviewPanelView
  private let transport: CameraControls.Transport
  private let log: PushKitLog
  private var path: String?
  private var credentials: ApiCredentials?
  private var onCredentialRefused: CredentialRefusedHandler?
  /// Bumped on every `reset`: an answer for a previous notification is dropped.
  private var generation = StaleGuard()

  private(set) var state: ReviewState?

  private(set) var phase = ReviewPhase.absent

  /// The read ended, or started again: `ready` comes with the frame as a picture for the strip.
  var onPhase: ((ReviewPhase, UIImage?) -> Void)?
  /// The state changed: the layout may have.
  var onChange: (() -> Void)?
  /// What is under the finger is another thing now: the same answers stand for another object, or the parts under them moved.
  var onObjectChange: (() -> Void)?
  /// The hub saved every answer that was sent, for the notification still on screen.
  var onFullySaved: (() -> Void)?

  init(canvas: ReviewCanvasView, panel: ReviewPanelView, transport: CameraControls.Transport = URLSessionControlsTransport(), log: PushKitLog) {
    self.canvas = canvas
    self.panel = panel
    self.transport = transport
    self.log = log
    canvas.onTapBox = { [weak self] id in self?.apply { $0.selecting(id) } }
    panel.onSelectBox = { [weak self] id in self?.apply { $0.selecting(id) } }
    panel.onChoose = { [weak self] id in self?.answer(id) }
    panel.onMore = { [weak self] in self?.apply { $0.revealingMore() } }
    panel.onLess = { [weak self] in self?.apply { $0.hidingMore() } }
    panel.onBoxOff = { [weak self] off in self?.apply { $0.markingBoxOff(off) } }
    panel.onSend = { [weak self] in self?.send { $0.beginningSend() } }
    panel.onRight = { [weak self] in self?.send { $0.confirmingCount() } }
    panel.onWrong = { [weak self] in self?.apply { $0.disputingCount() } }
    panel.onNumber = { [weak self] id in self?.apply { $0.choosingNumber(id) } }
  }

  /// Another notification: `phase` is where its review starts.
  func reset(to phase: ReviewPhase) {
    generation.advance()
    self.phase = phase
    state = nil
    isFrameless = false
    panel.render(nil)
    path = nil
    credentials = nil
    onCredentialRefused = nil
  }

  func start(path: String, credentials: ApiCredentials?, onCredentialRefused: CredentialRefusedHandler?) {
    guard phase == .loading, let credentials else { return log.info("review skipped", ["reason": "no-credentials"]) }
    self.path = path
    self.credentials = credentials
    self.onCredentialRefused = onCredentialRefused
    load()
  }

  /// The failed tile was tapped: the same read again.
  func retry() {
    guard phase.canRetry else { return }
    move(to: .loading)
    load()
  }

  private func load() {
    guard let path, let credentials else { return }
    let token = generation.current
    let transport = self.transport
    ReviewClient.load(path: path, credentials: credentials, transport: transport, onCredentialRefused: onCredentialRefused) { [weak self] result in
      DispatchQueue.main.async {
        guard let self, self.generation.isCurrent(token) else { return }
        switch result {
        case .failure(let failure): self.failed(ReviewPhase.after(failure), reason: failure.logReason)
        case .success(let set) where set.boxes.isEmpty && set.count == nil: self.failed(.failed, reason: "no-boxes")
        case .success(let set): self.loadFrame(of: set, token: token)
        }
      }
    }
  }

  /// The hub kept no frame for this count: the notification's own picture stays in the pane (`standIn`).
  private(set) var isFrameless = false

  func standIn(_ picture: UIImage) { canvas.standIn(picture) }

  private func open(_ set: ReviewSet, image: UIImage?) {
    let initial = ReviewState(review: set)
    state = initial
    isFrameless = set.frame == nil
    canvas.show(image: image, state: initial)
    panel.render(initial)
    log.info("review ready", ["boxes": set.boxes.count, "zones": set.zones.count, "count": set.count != nil, "frame": set.frame != nil])
    move(to: .ready, picture: image)
  }

  private func loadFrame(of set: ReviewSet, token: Int) {
    guard let frame = set.frame else { return open(set, image: nil) }
    guard let credentials else { return }
    ReviewClient.loadFrame(path: frame.path, credentials: credentials, transport: transport, onCredentialRefused: onCredentialRefused) {
      [weak self] result in
      // Decoded off the main thread, bounded: the extension has little memory.
      let decoded: Swift.Result<UIImage, ReviewClient.LoadFailure> = result.flatMap {
        ReviewPicture.decode($0, maxSide: Self.maxDrawnSide).map { UIImage(cgImage: $0) }
      }
      DispatchQueue.main.async {
        guard let self, self.generation.isCurrent(token) else { return }
        switch decoded {
        case .failure(let failure): self.failed(ReviewPhase.after(failure), reason: failure.logReason)
        case .success(let image):
          // Boxes are fractions of the picture: the picture's own aspect lays them out, whatever the hub declared.
          let drawn = frame.reconciled(imageWidth: Double(image.size.width), imageHeight: Double(image.size.height))
          if drawn.disagrees { self.log.warning("review frame size disagrees with the picture") }
          self.open(set.with(frame: drawn.frame), image: image)
        }
      }
    }
  }

  private func failed(_ phase: ReviewPhase, reason: String) {
    log.info("review unavailable", ["reason": reason])
    move(to: phase)
  }

  private func move(to phase: ReviewPhase, picture: UIImage? = nil) {
    self.phase = phase
    onPhase?(phase, picture)
  }

  // MARK: state

  private func apply(_ change: (ReviewState) -> ReviewState) {
    guard let current = state else { return }
    set(change(current))
  }

  private func answer(_ id: String) {
    let before = state?.selectedBoxID
    apply { $0.answeringOnScreen(id) }
    // The answers under the finger are now another object's, and look the same: VoiceOver has to say which.
    guard let box = state?.selectedBox, box.id != before else { return }
    UIAccessibility.post(notification: .announcement, argument: ReviewText.accessibilityLabel(of: box, answered: nil))
  }

  private func set(_ next: ReviewState) {
    let moved = next.selectedBoxID != state?.selectedBoxID || next.asksNumber != state?.asksNumber || next.asksCount != state?.asksCount
      || next.showsObjects != state?.showsObjects
    let standing = next.countStanding()
    let answered = standing != nil && standing != state?.countStanding()
    state = next
    canvas.update(next)
    panel.render(next)
    if moved { onObjectChange?() }
    onChange?()
    // The question gave way to what the hub answered.
    if answered, let standing {
      UIAccessibility.post(notification: .announcement, argument: [standing.title, standing.note].compactMap { $0 }.joined(separator: ". "))
    }
  }

  /// One request at a time: `begin` gives nothing while one runs, so a double tap never sends twice.
  private func send(_ begin: (ReviewState) -> (state: ReviewState, answers: [ReviewAnswerChoice], count: ReviewCountAnswer?)?) {
    guard let current = state, let path, let credentials, let begun = begin(current) else { return }
    set(begun.state)
    let token = generation.current
    let count = begun.answers.count
    ReviewClient.submit(
      path: path, answers: begun.answers, count: begun.count, credentials: credentials, transport: transport, onCredentialRefused: onCredentialRefused
    ) { [weak self] outcome in
      DispatchQueue.main.async {
        guard let self, self.generation.isCurrent(token), let latest = self.state else { return }
        self.log.info("review sent", ["answers": count, "count": begun.count != nil, "outcome": Self.word(outcome)])
        let finished = latest.finishing(outcome)
        self.set(finished)
        if finished.nothingLeft { self.onFullySaved?() }
      }
    }
  }

  private static func word(_ outcome: ReviewSendOutcome) -> String {
    switch outcome {
    case .results: return "results"
    case .notSent: return "not-sent"
    case .refused: return "refused"
    case .unavailable: return "unavailable"
    case .credentialRefused: return "credential-refused"
    }
  }
}
