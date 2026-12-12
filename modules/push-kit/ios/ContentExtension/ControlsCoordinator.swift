import Foundation

/// The control chips of the notification on screen: lists what the camera links, runs a tap, lists again. All
/// rules (the confirm window, the refusal texts, what the hub offers) are in `Core`; this class only wires
/// them to the row and the hub. A pass is never logged: a line carries a status or a count.
@MainActor
final class ControlsCoordinator {
  private let row: ControlChipRow
  private let transport: CameraControls.Transport
  private let log: PushKitLog
  private let now: () -> Date
  private var pass: LivePass?
  private var chips: [ControlChip] = []
  private var arm = ConfirmArm()
  private var running: Set<String> = []
  private var degraded = false
  private var armTimer: DispatchWorkItem?
  private var messageTimer: DispatchWorkItem?
  /// A generation per notification: an answer for the one before is dropped.
  private var generation = 0

  /// The row appeared, changed size or went away.
  var onChange: (() -> Void)?

  init(
    row: ControlChipRow, transport: CameraControls.Transport = URLSessionControlsTransport(), log: PushKitLog,
    now: @escaping () -> Date = Date.init
  ) {
    self.row = row
    self.transport = transport
    self.log = log
    self.now = now
    row.onTap = { [weak self] key in self?.tapped(key) }
  }

  /// A new notification: no grant means no row, and nothing was asked of the hub.
  func reset(hasGrant: Bool) {
    generation += 1
    pass = nil
    chips = []
    arm.reset()
    running = []
    degraded = false
    armTimer?.cancel()
    messageTimer?.cancel()
    row.setMessage(nil)
    row.isHidden = true
    row.render([], openAppTitle: nil)
    if hasGrant { onChange?() }
  }

  /// The exchange gave a token: list what the camera links.
  func passArrived(_ pass: LivePass) {
    self.pass = pass
    refresh()
  }

  /// No usable token (refused, expired, never sent): chips grey, the app is the way on.
  func passUnavailable() {
    degraded = true
    present()
  }

  func refresh() {
    guard let pass, pass.isValid(now: now()) else { return passUnavailable() }
    let current = generation
    CameraControls.list(pass, transport: transport) { [weak self] result in
      DispatchQueue.main.async {
        guard let self, self.generation == current else { return }
        switch result {
        case .success(let entries):
          self.chips = ControlChips.chips(from: entries)
          self.degraded = false
          self.log.info("controls listed", ["count": entries.count, "chips": self.chips.count])
        case .failure(let failure):
          self.degraded = true
          self.log.info("controls list failed", ["reason": "\(failure)"])
        }
        self.log.flush()
        self.present()
      }
    }
  }

  private func tapped(_ key: String) {
    guard let chip = chips.first(where: { $0.key == key }), let target = chip.target, !degraded,
      !running.contains(key)
    else { return }
    switch arm.tap(key: key, needsConfirm: chip.needsConfirm, now: now()) {
    case .armed:
      armTimer?.cancel()
      let timer = DispatchWorkItem { [weak self] in self?.present() }
      armTimer = timer
      DispatchQueue.main.asyncAfter(deadline: .now() + ConfirmArm.window + 0.05, execute: timer)
      present()
    case .run:
      armTimer?.cancel()
      run(chip, target: target)
    }
  }

  private func run(_ chip: ControlChip, target: CameraControls.Target) {
    guard let pass, pass.isValid(now: now()) else { return passUnavailable() }
    running.insert(chip.key)
    present()
    let current = generation
    CameraControls.run(pass, target: target, transport: transport) { [weak self] result in
      DispatchQueue.main.async {
        guard let self, self.generation == current else { return }
        self.running.remove(chip.key)
        switch result {
        case .success(.ok):
          self.log.info("control ran", ["status": "ok"])
        case .success(.refused(let refusal)):
          self.log.info("control refused", ["reason": refusal.rawValue])
          self.flash(ControlChips.text(for: refusal))
        case .failure(.unauthorized):
          self.log.info("control run refused", ["status": "unauthorized"])
          self.log.flush()
          return self.passUnavailable()
        case .failure(.unavailable):
          self.log.info("control run failed", ["status": "unavailable"])
          self.flash(ControlChips.text(for: .unavailable))
        }
        self.log.flush()
        // The state may have changed whatever the answer was.
        self.refresh()
      }
    }
  }

  private func flash(_ text: String) {
    row.setMessage(text)
    messageTimer?.cancel()
    let timer = DispatchWorkItem { [weak self] in
      self?.row.setMessage(nil)
      self?.onChange?()
    }
    messageTimer = timer
    DispatchQueue.main.asyncAfter(deadline: .now() + 3, execute: timer)
  }

  private func present() {
    let at = now()
    let rendered = chips.map { chip in
      RenderedChip(
        key: chip.key, title: chip.title,
        subtitle: arm.isArmed(key: chip.key, now: at)
          ? ControlChips.text(.confirm) : [chip.state, chip.verb].compactMap { $0 }.joined(separator: " · ").nilIfEmpty,
        enabled: chip.isEnabled && !degraded, armed: arm.isArmed(key: chip.key, now: at),
        busy: running.contains(chip.key))
    }
    row.render(rendered, openAppTitle: degraded ? ControlChips.text(.openApp) : nil)
    row.isHidden = rendered.isEmpty && !degraded
    onChange?()
  }
}

private extension String {
  var nilIfEmpty: String? { isEmpty ? nil : self }
}
