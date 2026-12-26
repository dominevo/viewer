import SwiftUI
import os

/// The buttons of a notification that the watch runs itself, each once at a time with the notification's own capability (no
/// token), on the hub the notification names. The app's page offers all it can run; the long look only the mute durations it
/// took from the system's list. A destructive one is confirmed first. A failure stays in sight and can be tapped again.
@MainActor
final class NotificationActionsModel: ObservableObject {
  private let log = Logger(subsystem: "watch", category: "notification-open")
  @Published private(set) var buttons: [ButtonRecord] = []
  /// Buttons of the notification that only the phone can run; one muted line says so.
  @Published private(set) var leftToPhone = 0
  @Published private(set) var runs = WatchNotificationRuns()
  @Published var confirming: ButtonRecord?
  /// The mute durations are open in the list.
  @Published private var choosingMute = false
  private var userInfo: [AnyHashable: Any] = [:]
  private var delivery: String?
  private var delivered: String?
  private var tasks: [String: Task<Void, Never>] = [:]

  /// What the list shows: the buttons, with the mute durations behind one.
  var entries: [MuteGroup.Entry] { MuteGroup.entries(for: buttons, choosing: choosingMute) }

  var mutePhase: WatchNotificationRuns.Phase { runs.mutePhase(of: buttons) }

  func closes(liveUp: Bool) -> Bool { runs.closes(liveUp: liveUp, confirming: confirming != nil) }

  /// `drawn`: the alarm's own buttons, which the page draws elsewhere.
  func load(userInfo: [AnyHashable: Any], missed: Bool, drawn: Set<String>) {
    let split = WatchNotificationOpen.split(
      ButtonRecord.decode(userInfo: userInfo).filter { !drawn.contains($0.identifier) }, missed: missed, hasAccess: PushActionAccess(userInfo: userInfo) != nil)
    load(split.run, userInfo: userInfo)
    leftToPhone = split.leftToPhone
    if split.leftToPhone > 0 { log.notice("notification actions left to the phone: \(split.leftToPhone, privacy: .public)") }
  }

  /// The same notification delivered again keeps what is open and what is running; another one starts clean, and what still
  /// runs for the first finishes without touching it.
  /// `delivered`: the notification is still in the watch's list, under this id.
  func load(_ buttons: [ButtonRecord], userInfo: [AnyHashable: Any], delivered: String? = nil) {
    let delivery = ActionExecutor.notificationId(userInfo)
    if delivery != self.delivery {
      (runs, tasks, confirming, choosingMute) = (WatchNotificationRuns(), [:], nil, false)
      self.delivery = delivery
    }
    self.userInfo = userInfo
    self.delivered = delivered
    self.buttons = buttons
  }

  func showMuteDurations(_ shown: Bool) { choosingMute = shown }

  func tap(_ button: ButtonRecord) {
    guard runs.phase(of: button.identifier) != .running else { return }
    if button.action.destructive { confirming = button } else { run(button) }
  }

  func run(_ button: ButtonRecord) {
    confirming = nil
    let id = button.identifier
    guard runs.begin(id) else { return }
    let (userInfo, delivery, delivered) = (userInfo, delivery, delivered)
    tasks[id] = Task { [weak self] in
      let outcome = await WatchFinishingTime.hold(
        ask: { ProcessInfo.processInfo.performExpiringActivity(withReason: "notification-action", using: $0) },
        work: { await WatchNotificationRuns.run(button, userInfo: userInfo, http: URLSessionHTTP(), delivered: delivered) })
      guard let self, !Task.isCancelled, delivery == self.delivery else { return }
      self.tasks[id] = nil
      self.runs.finish(button, outcome: outcome)
      self.log.notice("notification action finished ok=\(outcome == .completed, privacy: .public)")
    }
  }

  func sceneEnded() {
    tasks.values.forEach { $0.cancel() }
    tasks = [:]
    runs.cancelRunning()
  }
}

/// The page's list: a heading, the rows and what stays on the phone.
struct NotificationActionsList: View {
  @ObservedObject var model: NotificationActionsModel

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      if !model.buttons.isEmpty {
        Text(WatchText.text(.actions)).font(.caption2).foregroundStyle(WatchPalette.muted).padding(.top, 4)
      }
      NotificationActionRows(model: model)
      if model.leftToPhone > 0 {
        Text(WatchText.text(.otherActionsOnPhone)).font(.caption2).foregroundStyle(WatchPalette.muted)
      }
    }
  }
}

/// The rows alone: the page and the long look draw the same ones.
struct NotificationActionRows: View {
  @ObservedObject var model: NotificationActionsModel

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      ForEach(model.entries, id: \.identifier) { entry in
        switch entry {
        case .button(let button):
          let phase = model.runs.phase(of: button.identifier)
          row(button.action.title ?? "", icon: WatchNotificationOpen.actionGlyph(for: button.action.type), phase: phase) { model.tap(button) }
            .disabled(phase == .running)
        case .open:
          row(MuteGroup.title(.open), icon: WatchNotificationOpen.actionGlyph(for: .snooze), phase: model.mutePhase) {
            model.showMuteDurations(true)
          }
        case .back: row(MuteGroup.title(.back), icon: "chevron-up", phase: .idle) { model.showMuteDurations(false) }
        }
      }
    }
    .confirmationDialog(
      model.confirming?.action.title ?? "",
      isPresented: Binding(get: { model.confirming != nil }, set: { if !$0 { model.confirming = nil } }),
      titleVisibility: .visible
    ) {
      if let button = model.confirming {
        Button(button.action.title ?? "", role: .destructive) { model.run(button) }
      }
    }
  }

  private func row(
    _ title: String, icon: String, phase: WatchNotificationRuns.Phase, action: @escaping () -> Void
  ) -> some View {
    Button(action: action) {
      HStack(spacing: 6) {
        glyph(icon, phase: phase)
        Text(title).font(.footnote.weight(.semibold)).lineLimit(2)
      }
      .foregroundStyle(WatchPalette.neutralOn)
      .frame(maxWidth: .infinity, minHeight: 40)
      .background(WatchPalette.neutralFill, in: Capsule())
      .contentShape(Capsule())
    }
    .buttonStyle(.plain)
  }

  @ViewBuilder private func glyph(_ icon: String, phase: WatchNotificationRuns.Phase) -> some View {
    switch phase {
    case .running: ProgressView()
    case .done: CatalogGlyph(key: "check", side: 16).foregroundStyle(WatchPalette.success)
    case .failed: CatalogGlyph(key: "triangle-alert", side: 16).foregroundStyle(WatchPalette.warning)
    case .idle: CatalogGlyph(key: icon, side: 16)
    }
  }
}
