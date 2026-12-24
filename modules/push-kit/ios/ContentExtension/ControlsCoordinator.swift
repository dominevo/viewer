import Foundation
import UIKit

/// The control chips of the notification on screen: lists what the camera links, runs a tap, lists again. All
/// rules (the confirm window, the refusal texts, what the hub offers) are in `Core`; this class only wires
/// them to the row and the hub. The reads are `GET controls/<dlv>` and a tap is `cameraControls.run`, both with the
/// device credential: there is no pass. A credential is never logged: a line carries a status or a count.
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
  /// The controls reference and the credential the reads and runs go with; nil until `start`.
  private var path: String?
  private var credentials: ApiCredentials?
  private var onCredentialRefused: CredentialRefusedHandler?
  /// The camera the last list (or the stored picture) answered for: a run names it.
  private var deviceID: Int?
  private var chips: [ControlChip] = []
  private var arm = ConfirmArm()
  private var running: Set<String> = []
  private var degraded = false
  /// The list version the chips were drawn from (cache or hub), and whether anything was drawn yet in this open.
  private var cachedVersion: String?
  /// The state-free list the cache holds under that version: the hub's version does not move when a toggle changes
  /// direction, so the stored list is compared, not only its version (`ControlsCacheStore`).
  private var cachedEntries: [CameraControls.Entry]?
  private var drawn = ControlsDrawnRecord()
  /// The hub's own state has arrived in this open (a successful GET); until then a device chip is drawn, not tappable.
  private var stateAnswered = false
  /// Where a list the hub answered with a new version is kept; nil without an App Group.
  var cache: ControlsPreviewCache?
  private var armTimer: DispatchWorkItem?
  private var messageTimer: DispatchWorkItem?
  private var flashText: String?
  /// The app is the way on for a guarded control tapped while the phone is locked.
  var onOpenApp: (() -> Void)?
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

  /// The review bar is open: the row gives its place to it and comes back, as it was, when the bar closes.
  private var visibility = ControlsRowVisibility()
  var isSuppressed: Bool { visibility.isSuppressed }

  func setSuppressed(_ value: Bool) {
    guard visibility.setSuppressed(value) else { return }
    row.isHidden = visibility.isHidden
    onChange?()
  }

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

  /// A new notification: no grant means no row, and nothing was asked of the hub. `reserve` holds the placeholder
  /// until the first answer (`ControlsReservation`).
  func reset(reserve: Bool) {
    stop()
    missingLogged = []
    path = nil
    credentials = nil
    onCredentialRefused = nil
    deviceID = nil
    chips = []
    arm.reset()
    running = []
    degraded = false
    cachedVersion = nil
    cachedEntries = nil
    drawn = ControlsDrawnRecord()
    stateAnswered = false
    armTimer?.cancel()
    messageTimer?.cancel()
    flashText = nil
    row.setMessage(nil)
    row.render([])
    visibility.holds(chipCount: 0, message: nil)
    row.isHidden = visibility.isHidden
    isAwaitingFirstAnswer = reserve
    if reserve { onChange?() }
  }

  /// The cached list of the push's version is trusted: drawn at once, at full opacity and tappable, at its real height.
  /// The first list of this open (`start` begins it) refreshes the state and replaces the chips if the version moved.
  func drawStored(_ preview: CameraControls.Preview) {
    deviceID = preview.deviceID
    chips = ControlChips.chips(from: preview.entries)
    cachedVersion = preview.version
    cachedEntries = preview.stateFree.entries
    drawn.drew()
    present()
  }

  /// The notification's controls reference and the credential of the slot: list now and keep listing. No credential
  /// means no read can be made: chips grey, the app is the way on.
  func start(path: String, credentials: ApiCredentials?, onCredentialRefused: CredentialRefusedHandler?) {
    guard let credentials else { return degrade() }
    self.path = path
    self.credentials = credentials
    self.onCredentialRefused = onCredentialRefused
    plan.startVisible(now: now())
    refresh()
  }

  private func degrade() {
    stopPolling()
    degraded = true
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
    guard path != nil else { return }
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

  func refresh() {
    guard let path, let credentials else { return }
    guard !listing else {
      log.info("controls list skipped", ["reason": "in-flight"])
      return
    }
    listing = true
    let current = generation
    let readAt = Date()
    ControlsPreview.list(
      path: path, credentials: credentials, transport: transport, onCredentialRefused: onCredentialRefused
    ) { [weak self] result in
      DispatchQueue.main.async {
        guard let self, self.generation == current else { return }
        self.listing = false
        var answered = false
        switch result {
        case .success(let preview):
          answered = true
          self.drawn.drew()
          self.stateAnswered = true
          self.deviceID = preview.deviceID
          self.chips = ControlChips.chips(from: preview.entries)
          self.degraded = false
          if ControlsCacheStore.shouldStore(preview, storedVersion: self.cachedVersion, storedEntries: self.cachedEntries) {
            self.cache?.write(preview, readAt: readAt)
            self.cachedVersion = preview.version
            self.cachedEntries = preview.stateFree.entries
          }
          self.log.info("controls listed", ["count": preview.entries.count, "chips": self.chips.count])
        case .failure(let failure):
          self.log.info("controls list failed", ["reason": "\(failure)"])
          self.degraded = true
          if self.drawn.clearsChipsOnFailedList { self.chips = [] }
          if failure == .unauthorized { self.stopPolling() }
        }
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
      ControlsTapPolicy.isTappable(chip: chip, stateKnown: stateAnswered), !running.contains(key)
    else { return }
    // A guarded control on a locked device is the app's to run: it opens the app, whose unlock is the check.
    if ControlTap.decide(guarded: chip.isGuarded, locked: isLocked()) == .openApp {
      onOpenApp?()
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
    guard let credentials, let deviceID else { return }
    running.insert(chip.key)
    let before = chip.rawState
    present()
    let current = generation
    // The phone's real lock state rides on every tap; the hub refuses a guarded control while it is locked.
    CameraControls.run(
      credentials: credentials, deviceID: deviceID, target: target, unlocked: !isLocked(), transport: transport,
      onCredentialRefused: onCredentialRefused
    ) { [weak self] result in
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
          self.degraded = true
          self.stopPolling()
          self.log.flush()
          return self.present()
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

  /// The grid's one line: a refusal while it flashes, else the steady "controls unavailable" while degraded.
  private func showMessage() {
    let message = ControlsMessage.text(flash: flashText, degraded: degraded)
    row.setMessage(message)
    visibility.holds(chipCount: chips.count, message: message)
    row.isHidden = visibility.isHidden
  }

  private func flash(_ text: String) {
    flashText = text
    showMessage()
    messageTimer?.cancel()
    let timer = DispatchWorkItem { [weak self] in
      self?.flashText = nil
      self?.showMessage()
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
      let busy = running.contains(chip.key) || plan.settlingKey == chip.key
      let enabled = chip.isEnabled && !degraded && ControlsTapPolicy.isTappable(chip: chip, stateKnown: stateAnswered)
      return RenderedChip(
        key: chip.key, title: chip.title, temperature: chip.temperatureLine(), actionLine: line,
        paint: ControlChipPaint.paint(of: chip, icon: iconName(for: chip), busy: busy, enabled: enabled, armed: armed),
        category: ControlCategory.of(chip.family), rawState: chip.rawState,
        guarded: chip.isGuarded, hasAction: chip.isEnabled, enabled: enabled, armed: armed, busy: busy)
    }
    row.render(rendered)
    showMessage()
    isAwaitingFirstAnswer = false
    onChange?()
  }

  /// The catalog icon a chip draws: the phone's own pick, then the hub's `ik`, else the one neutral icon (logged once).
  private func iconName(for chip: ControlChip) -> String {
    let local = chip.deviceID.flatMap { device in deviceID.flatMap { localPick($0, device) } }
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
