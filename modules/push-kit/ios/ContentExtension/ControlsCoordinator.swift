import Foundation
import UIKit

/// The control chips of the notification on screen: lists what the camera links, runs a tap, lists again. All
/// rules (the confirm window, the refusal texts, what the hub offers) are in `Core`; this class only wires
/// them to the row and the hub. A pass is never logged: a line carries a status or a count.
@MainActor
final class ControlsCoordinator {
  private let row: ControlGridView
  private let transport: CameraControls.Transport
  private let log: PushKitLog
  private let now: () -> Date
  private let isLocked: () -> Bool
  /// The phone's own icon pick for (camera, device), written by the app; nil when none.
  private let localPick: (Int, Int) -> String?
  /// Whether the extension's bundle carries the catalog icon of a key.
  private let hasIcon: (String) -> Bool
  private var missingLogged: Set<String> = []
  private var pass: LivePass?
  private var chips: [ControlChip] = []
  private var arm = ConfirmArm()
  private var running: Set<String> = []
  private var degraded = false
  /// The chips are a stored picture until the first list of this open answers; a tap waits for it.
  private var freshListAnswered = true
  /// The camera of a stored picture, for the icon pick before any pass exists.
  private var previewDeviceID: Int?
  private var armTimer: DispatchWorkItem?
  private var messageTimer: DispatchWorkItem?
  /// A generation per notification: an answer for the one before is dropped.
  private var generation = 0
  /// What the next read is: the settle after a run, then the slow refresh while the notification is on screen.
  private var plan = ControlsRefreshPlan()
  private var refreshTimer: DispatchWorkItem?
  /// One list in flight at a time: a tick that finds one running waits for its answer to reschedule.
  private var listing = false

  /// The row appeared, changed size or went away.
  var onChange: (() -> Void)?

  /// A grant was given and the first list (or its failure) has not been drawn yet: the row's space is held.
  private(set) var isAwaitingFirstAnswer = false

  /// Asks for a fresh pass (the argument: the hub refused the current one). Set only when the notification carries a
  /// controls reference, which stays valid long after one pass; nil keeps the old behaviour (expired means grey).
  var renewPass: ((_ refused: Bool) -> Void)?
  /// The one-renewal bound (`ControlsPassRenewal`): a hub that keeps refusing cannot loop.
  private var renewal = ControlsPassRenewal()

  init(
    row: ControlGridView, transport: CameraControls.Transport = URLSessionControlsTransport(), log: PushKitLog,
    now: @escaping () -> Date = Date.init, isLocked: (() -> Bool)? = nil,
    localPick: @escaping (Int, Int) -> String? = { _, _ in nil },
    // A key counts as drawable only when its path reads: one that does not takes the neutral icon and is logged.
    hasIcon: @escaping (String) -> Bool = { CatalogIcons.path(for: $0) != nil }
  ) {
    self.localPick = localPick
    self.hasIcon = hasIcon
    self.isLocked = isLocked ?? { DeviceLockProbe.isLocked(log: log) }
    self.row = row
    self.transport = transport
    self.log = log
    self.now = now
    row.onTap = { [weak self] key in self?.tapped(key) }
  }

  /// A new notification: no grant means no row, and nothing was asked of the hub.
  func reset(hasGrant: Bool) {
    stop()
    missingLogged = []
    pass = nil
    renewal.reset()
    chips = []
    arm.reset()
    running = []
    degraded = false
    freshListAnswered = true
    previewDeviceID = nil
    armTimer?.cancel()
    messageTimer?.cancel()
    row.setMessage(nil)
    row.isHidden = true
    row.render([], openAppTitle: nil)
    isAwaitingFirstAnswer = hasGrant
    if hasGrant { onChange?() }
  }

  /// The chips the service extension stored are drawn at once, at their real height, and greyed as "refreshing" until
  /// the first list of this open answers (`passArrived` starts it). No pass is held yet: the exchange still runs.
  func drawStored(_ preview: CameraControls.Preview) {
    previewDeviceID = preview.deviceID
    chips = ControlChips.chips(from: preview.entries)
    freshListAnswered = false
    present()
  }

  /// The exchange gave a token: list what the camera links.
  func passArrived(_ pass: LivePass) {
    self.pass = pass
    plan.startVisible(now: now())
    refresh()
  }

  /// No usable token (refused, expired, never sent): chips grey, the app is the way on.
  func passUnavailable() {
    stopPolling()
    degraded = true
    freshListAnswered = true
    present()
  }

  /// The notification left the screen (or a new one came): nothing is read again, and an answer still in
  /// flight is dropped, so a late run cannot restart the polling.
  func stop() {
    generation += 1
    listing = false
    running = []
    stopPolling()
  }

  /// The same notification is on screen again: read now and carry on.
  func resume() {
    guard pass != nil else { return }
    plan.startVisible(now: now())
    refresh()
  }

  private func stopPolling() {
    plan.stop()
    refreshTimer?.cancel()
    refreshTimer = nil
  }

  private func scheduleNext() {
    refreshTimer?.cancel()
    refreshTimer = nil
    guard let delay = plan.nextDelay(now: now()) else { return }
    let timer = DispatchWorkItem { [weak self] in self?.refresh() }
    refreshTimer = timer
    DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: timer)
  }

  /// The pass is gone (expired, or refused by the hub): ask for another once, else grey the chips.
  private func renewOrGiveUp(refused: Bool) {
    guard renewal.onPassLost(canRenew: renewPass != nil) == .renew, let renewPass else { return passUnavailable() }
    stopPolling()
    log.info("controls pass renew", ["reason": refused ? "refused" : "expired"])
    renewPass(refused)
  }

  func refresh() {
    guard let pass, pass.isValid(now: now()) else { return renewOrGiveUp(refused: false) }
    guard !listing else {
      log.info("controls list skipped", ["reason": "in-flight", "deviceId": pass.deviceID])
      return
    }
    listing = true
    let current = generation
    CameraControls.list(pass, transport: transport) { [weak self] result in
      DispatchQueue.main.async {
        guard let self, self.generation == current else { return }
        self.listing = false
        var answered = false
        switch result {
        case .success(let entries):
          answered = true
          self.renewal.onListed()
          self.chips = ControlChips.chips(from: entries)
          self.degraded = false
          self.log.info("controls listed", ["count": entries.count, "chips": self.chips.count])
        case .failure(let failure):
          self.log.info("controls list failed", ["reason": "\(failure)"])
          if failure == .unauthorized, self.renewPass != nil, !self.renewal.hasRenewed {
            self.log.flush()
            return self.renewOrGiveUp(refused: true)
          }
          self.degraded = true
        }
        self.freshListAnswered = true
        self.log.flush()
        let settling = self.plan.settlingKey
        self.plan.listed(
          state: settling.flatMap { key in self.chips.first { $0.key == key }?.rawState }, answered: answered,
          now: self.now())
        self.present()
        self.scheduleNext()
      }
    }
  }

  private func tapped(_ key: String) {
    guard let chip = chips.first(where: { $0.key == key }), let target = chip.target, !degraded,
      ControlsTapGate.allows(freshListAnswered: freshListAnswered), !running.contains(key)
    else { return }
    // A guarded control on a locked device is the app's to run: it opens the app, whose unlock is the check.
    if ControlTap.decide(guarded: chip.isGuarded, locked: isLocked()) == .openApp {
      row.onOpenApp?()
      return
    }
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
    guard let pass, pass.isValid(now: now()) else { return renewOrGiveUp(refused: false) }
    running.insert(chip.key)
    let before = chip.rawState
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
          return self.renewOrGiveUp(refused: true)
        case .failure(.unavailable):
          self.log.info("control run failed", ["status": "unavailable"])
          self.flash(ControlChips.text(for: .unavailable))
        }
        self.log.flush()
        // The state may have changed whatever the answer was; an actuator reports it seconds later.
        if case .success(.ok) = result { self.plan.startSettle(key: chip.key, before: before, now: self.now()) }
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
    let locked = isLocked()
    let rendered = chips.map { chip in
      let armed = arm.isArmed(key: chip.key, now: at)
      let line: String?
      if plan.settlingKey == chip.key { line = ControlChips.text(.refreshing) }
      else if armed { line = ControlChips.text(.confirm) }
      else if chip.isGuarded && locked && chip.isEnabled { line = ControlChips.text(.unlockToUse) }
      else { line = chip.actionLine }
      let busy = running.contains(chip.key) || plan.settlingKey == chip.key || !freshListAnswered
      let enabled = chip.isEnabled && !degraded
      return RenderedChip(
        key: chip.key, title: chip.title, actionLine: line,
        paint: ControlChipPaint.paint(of: chip, icon: iconName(for: chip), busy: busy, enabled: enabled, armed: armed),
        category: ControlCategory.of(chip.family), rawState: chip.rawState,
        guarded: chip.isGuarded, enabled: enabled, armed: armed, busy: busy)
    }
    row.render(rendered, openAppTitle: degraded ? ControlChips.text(.openApp) : nil)
    row.isHidden = rendered.isEmpty && !degraded
    isAwaitingFirstAnswer = false
    onChange?()
  }

  /// The catalog icon a chip draws: the phone's own pick, then the hub's `ik`, else the one neutral icon (logged once).
  private func iconName(for chip: ControlChip) -> String {
    let local = chip.deviceID.flatMap { device in (pass?.deviceID ?? previewDeviceID).flatMap { localPick($0, device) } }
    switch ControlIcon.resolve(local: local, hub: chip.iconKey, exists: hasIcon) {
    case .icon(let name): return name
    case .neutral(let missing):
      let reason = missing ?? "none-given"
      if missingLogged.insert(chip.key).inserted {
        log.info("control icon missing", ["key": reason, "chip": chip.key])
      }
      return ControlIcon.neutralKey
    }
  }
}
