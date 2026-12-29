import Foundation
import SwiftUI
import WatchKit
import os

/// One device's detail page (planning#1342): the read of `getDetail`, the hero's primary action (the row machinery,
/// `heroController`) and the runs of every other control (`WatchControlBoard`). The decisions are WatchCore's; this
/// class performs them. Log lines carry a status or a control kind, never the credential, an address or a name.
@MainActor
final class WatchDetailModel: ObservableObject {
  private let log = Logger(subsystem: "watchprobe", category: "detail")
  let deviceId: Int
  /// The tile the home already held: the hero while the first read is going.
  let poolTile: WatchTile?
  /// The container the opening tile stood in for (planning#1420), handed back on every read and run of this page; nil for a
  /// page that opens a device on its own (a notification).
  let choiceFrom: Int?
  /// The hub the page reads and runs on: a device opened from a notification of another hub stays on that hub.
  let hub: WatchHubTarget
  let heroController = WatchRowController()
  /// Called once a run of the page settled (the hero's or a control's), for the list that also draws this device.
  var onSettled: ((WatchTile, WatchRunOutcome) -> Void)?
  @Published private(set) var state = WatchDetailState()
  @Published private(set) var refreshing = false
  @Published private(set) var board = WatchControlBoard()
  /// The control the confirm sheet is up for.
  @Published var confirming: WatchControlCommand?
  /// The continuous control a swipe button asked for, until the page went to it: asked before the first answer, it waits.
  @Published var focus: WatchSecondaryKind?
  private var loadTask: Task<Void, Never>?
  private var reads = WatchDetailReads()
  private var runTasks: [String: Task<Void, Never>] = [:]

  init(deviceId: Int, poolTile: WatchTile?, choiceFrom: Int? = nil, focus: WatchSecondaryKind? = nil, hub: WatchHubTarget = .active) {
    self.focus = focus
    self.choiceFrom = choiceFrom
    self.deviceId = deviceId
    self.poolTile = poolTile
    self.hub = hub
    heroController.hub = hub
    heroController.onSettled = { [weak self] tile, outcome in self?.afterRun(tile, outcome) }
  }

  /// The page's hub is the one the app shows (the favourites are that hub's).
  func isOnShownHub(_ activeHubId: String?) -> Bool {
    switch hub {
    case .active: return true
    case .hub(let id): return id == activeHubId
    case .none: return false
    }
  }

  /// The row to scroll to, once: a later refresh must not pull the page back while the viewer scrolls. nil before the
  /// detail was read, and when it holds no such control.
  func takeFocus() -> String? {
    guard let wanted = focus, let detail = state.detail else { return nil }
    focus = nil
    return detail.rowId(for: wanted)
  }

  var heroTile: WatchTile? { state.detail?.tile ?? poolTile }

  /// Reads the detail, replacing a read still going (and the pending re-read, whose spinner ends with it).
  func load() {
    loadTask?.cancel()
    heroController.clearAwaiting()
    let mine = reads.begin()
    refreshing = true
    loadTask = Task { [weak self] in await self?.fetch(mine) }
  }

  /// The home was refreshed around this page. A command still awaited keeps its own re-read: replacing it would clear
  /// the spinner over a state that may be the old one (planning#1735).
  func followHome() {
    guard reads.followsHome else { return }
    load()
  }

  /// A run the hub answered "still moving" (planning#1382): read the detail again after 2, 4 and 8 s until the hero's
  /// state moved off what the run handed back, so a slow lock or cover does not stay stale.
  private func rereadUntilChanged() {
    let baseline = heroTile
    loadTask?.cancel()
    let mine = reads.beginAwaited()
    refreshing = true
    loadTask = Task { [weak self] in
      defer { self?.endAwaited(mine, baseline) }
      var attempt = 0
      while let delay = WatchPendingReread.delay(afterAttempts: attempt) {
        try? await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000))
        guard let self, !Task.isCancelled, self.reads.isCurrent(mine) else { return }
        await self.fetch(mine)
        guard !Task.isCancelled, self.reads.isCurrent(mine) else { return }
        if WatchPendingReread.settled(baseline: baseline, current: self.heroTile) { return }
        attempt += 1
      }
    }
  }

  /// Every end of the awaited read ends the hero's spinner, unless a newer read took over.
  private func endAwaited(_ mine: Int, _ baseline: WatchTile?) {
    guard reads.end(mine), let baseline else { return }
    heroController.endAwaiting(baseline.id)
  }

  func manualRefresh() {
    guard WatchHomeRefresh.manualRefreshAllowed(inFlight: refreshing) else { return }
    load()
  }

  private func fetch(_ mine: Int) async {
    guard !Task.isCancelled, reads.isCurrent(mine) else { return }
    let id = deviceId
    let locale = WatchTilesWire.locale()
    let since = state.ifChangedSince
    let from = choiceFrom
    let result = await WatchHub.shared.authorized(hub: hub, maxBody: 256 * 1024, plane: .controls) { base, token in
      WatchTilesWire.detailRequest(hub: base, token: token, deviceId: id, locale: locale, ifChangedSince: since, choiceFrom: from)
    }
    // An older read that lands after a newer one began must not overwrite it.
    guard !Task.isCancelled, reads.isCurrent(mine) else { return }
    let answer: WatchDetailAnswer
    switch result {
    case .unpaired, .unreachable, .oversize: answer = .unavailable
    case .response(let data, let http):
      answer = WatchTilesWire.decodeDetail(status: http.statusCode, data: data)
      log.notice("detail status \(http.statusCode, privacy: .public)")
    }
    state.apply(answer)
    refreshing = false
  }

  // MARK: Controls

  func submit(_ command: WatchControlCommand?) {
    guard let command, let tile = heroTile else { return }
    perform(board.submit(command, tileGuarded: tile.guarded), for: command)
  }

  /// The sheet's own button.
  func confirm() {
    guard let command = confirming else { return }
    confirming = nil
    perform(board.confirm(command.controlId), for: command)
  }

  func cancel() {
    guard let command = confirming else { return }
    confirming = nil
    board.cancel(command.controlId)
  }

  private func perform(_ effect: WatchControlEffect, for command: WatchControlCommand) {
    switch effect {
    case .none: break
    case .confirm: confirming = command
    case .run(let unlocked): send(command, unlocked: unlocked)
    }
  }

  private func send(_ command: WatchControlCommand, unlocked: Bool) {
    guard let tile = state.detail?.tile else { return }
    let authority = tile.authority
    let locale = WatchTilesWire.locale()
    let id = command.controlId
    let hub = hub
    let from = choiceFrom
    runTasks[id] = Task { [weak self] in
      let result = await WatchHub.shared.authorized(hub: hub, maxBody: 64 * 1024, plane: .controls) { base, token in
        WatchTilesWire.controlRequest(
          hub: base, token: token, deviceId: authority, command: command, unlocked: unlocked, locale: locale, choiceFrom: from)
      }
      guard let self, !Task.isCancelled else { return }
      self.runTasks[id] = nil
      self.settle(command, result)
    }
  }

  private func settle(_ command: WatchControlCommand, _ result: WatchHubResult) {
    let outcome: WatchRunOutcome
    switch result {
    case .unpaired: outcome = .unpaired
    case .unreachable, .oversize: outcome = .unavailable
    case .response(let data, let http):
      outcome = WatchTilesWire.decodeRun(status: http.statusCode, data: data)
      log.notice("control run status \(http.statusCode, privacy: .public)")
    }
    let effect = board.finish(command.controlId, outcome)
    if effect == .confirm {
      // The hub held a guarded call back: ask once, on the same sheet.
      confirming = command
      return
    }
    switch outcome {
    case .done: WKInterfaceDevice.current().play(.success)
    case .refused, .unavailable, .unpaired: WKInterfaceDevice.current().play(.failure)
    }
    if let tile = heroTile { afterRun(tile, outcome) }
  }

  /// A settled run (a control's or the hero's) reads the detail again: what the device now says is the hub's.
  private func afterRun(_ tile: WatchTile, _ outcome: WatchRunOutcome) {
    onSettled?(tile, outcome)
    switch outcome {
    case .done(_, let pending): if pending { rereadUntilChanged() } else { load() }
    case .refused(.stale), .refused(.changedMeanwhile), .refused(.notLinked): load()
    case .refused, .unavailable, .unpaired: break
    }
  }

  func sceneEnded() {
    loadTask?.cancel()
    loadTask = nil
    reads.stop()
    refreshing = false
    runTasks.values.forEach { $0.cancel() }
    runTasks = [:]
    board.abandonRunning()
    heroController.sceneEnded()
  }
}
