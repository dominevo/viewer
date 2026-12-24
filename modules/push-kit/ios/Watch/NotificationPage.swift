import SwiftUI
import os

/// The notification's page in the app (planning#1467): the same body as the long look (header, text, pane, strip), the
/// "Open device" button, then the buttons the watch can run itself under "Actions". Back goes to the app's home. It
/// reads and runs on the notification's own hub, whichever hub the app shows.
struct NotificationPage: View {
  let id: String
  /// The home's path, read when the page disappears: a binding, so it is the path of that moment.
  @Binding var path: [WatchRoute]
  @StateObject private var model = LongLookModel()
  @StateObject private var actions = NotificationActionsModel()
  @State private var started = false

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 6) {
        if started {
          NotificationBody(model: model, showsFullText: true)
          NotificationOpenButtons(model: model, offersNotification: false)
          if !actions.buttons.isEmpty || actions.leftToPhone > 0 { NotificationActionsList(model: actions) }
        } else {
          Text(MediaText.text(.gone)).font(.footnote).foregroundStyle(WatchPalette.warning)
        }
      }
      .padding(.horizontal, 4)
    }
    .navigationTitle("")
    .onAppear {
      start()
      model.sceneActive()
      // Muted while the review was over this page.
      closeIfDone()
    }
    .onChange(of: actions.muted) { closeIfDone() }
    .onDisappear {
      // The review is over this page and Back returns here: what it was loading or running goes on.
      if WatchNotificationOpen.isUnderReview(id, path: path) { return model.covered() }
      model.sceneEnded()
      actions.sceneEnded()
    }
  }

  /// A mute the hub accepted closes the notification.
  private func closeIfDone() {
    if actions.muted, let rest = WatchNotificationOpen.closingPage(id, path: path) { path = rest }
  }

  private func start() {
    guard !started, let snapshot = WatchNotificationInbox.shared.snapshot(for: id) else { return }
    started = true
    let (delivery, missed) = LongLookModel.facts(of: snapshot)
    model.wantsRows = false
    model.onOpen = { link in WatchNotificationInbox.shared.offer(link) }
    model.received(snapshot, missed: missed, delivery: delivery)
    actions.load(userInfo: snapshot.userInfo, missed: missed)
  }
}

/// The page's buttons: the typed actions of the notification, each run once at a time with the notification's own
/// capability against its own hub. A destructive one asks first. Opening the page never runs one.
@MainActor
final class NotificationActionsModel: ObservableObject {
  enum Phase: Equatable { case idle, running, done, failed }

  private let log = Logger(subsystem: "watch", category: "notification-open")
  @Published private(set) var buttons: [ButtonRecord] = []
  /// Buttons of the notification that only the phone can run; one muted line says so.
  @Published private(set) var leftToPhone = 0
  @Published private(set) var phases: [String: Phase] = [:]
  @Published var confirming: ButtonRecord?
  /// The mute durations are open in the list.
  @Published private var choosingMute = false
  /// The hub accepted a mute: the page closes.
  @Published private(set) var muted = false
  private var userInfo: [AnyHashable: Any] = [:]
  private var tasks: [String: Task<Void, Never>] = [:]

  func load(userInfo: [AnyHashable: Any], missed: Bool) {
    self.userInfo = userInfo
    let split = WatchNotificationOpen.split(
      ButtonRecord.decode(userInfo: userInfo), missed: missed, hasAccess: PushActionAccess(userInfo: userInfo) != nil)
    buttons = split.run
    leftToPhone = split.leftToPhone
    if split.leftToPhone > 0 { log.notice("notification actions left to the phone: \(split.leftToPhone, privacy: .public)") }
  }

  /// What the list shows: the buttons, with the mute durations behind one.
  var entries: [MuteGroup.Entry] { MuteGroup.entries(for: buttons, choosing: choosingMute) }

  func showMuteDurations(_ shown: Bool) { choosingMute = shown }

  func tap(_ button: ButtonRecord) {
    guard phases[button.identifier] != .running else { return }
    if button.action.destructive { confirming = button } else { run(button) }
  }

  func run(_ button: ButtonRecord) {
    confirming = nil
    let id = button.identifier
    phases[id] = .running
    let userInfo = userInfo
    tasks[id] = Task { [weak self] in
      let executor = ActionExecutor(intents: nil, http: URLSessionHTTP(), credentials: nil)
      let outcome = await executor.execute(
        button.action, notificationId: ActionExecutor.notificationId(userInfo), tapURL: nil,
        pushAction: PushActionAccess(userInfo: userInfo))
      guard let self, !Task.isCancelled else { return }
      self.tasks[id] = nil
      if case .completed = outcome { self.phases[id] = .done } else { self.phases[id] = .failed }
      if WatchNotificationOpen.closesPage(after: button.action, outcome: outcome) { self.muted = true }
      self.log.notice("notification action finished ok=\(self.phases[id] == .done, privacy: .public)")
    }
  }

  func sceneEnded() {
    tasks.values.forEach { $0.cancel() }
    tasks = [:]
  }
}

private struct NotificationActionsList: View {
  @ObservedObject var model: NotificationActionsModel

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      if !model.buttons.isEmpty {
        Text(WatchText.text(.actions)).font(.caption2).foregroundStyle(WatchPalette.muted).padding(.top, 4)
      }
      ForEach(model.entries, id: \.identifier) { entry in
        switch entry {
        case .button(let button): row(button)
        case .open: MuteToggleButton(choosing: false) { model.showMuteDurations(true) }
        case .back: MuteToggleButton(choosing: true) { model.showMuteDurations(false) }
        }
      }
      if model.leftToPhone > 0 {
        Text(WatchText.text(.otherActionsOnPhone)).font(.caption2).foregroundStyle(WatchPalette.muted)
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

  private func row(_ button: ButtonRecord) -> some View {
    let phase = model.phases[button.identifier] ?? .idle
    return Button { model.tap(button) } label: {
      NotificationActionLabel(title: button.action.title ?? "") { glyph(for: button, phase: phase) }
    }
    .buttonStyle(.plain)
    .disabled(phase == .running)
  }

  @ViewBuilder private func glyph(for button: ButtonRecord, phase: NotificationActionsModel.Phase) -> some View {
    switch phase {
    case .running: ProgressView()
    case .done: CatalogGlyph(key: "check", side: 16).foregroundStyle(WatchPalette.success)
    case .failed: CatalogGlyph(key: "triangle-alert", side: 16).foregroundStyle(WatchPalette.warning)
    case .idle: CatalogGlyph(key: WatchNotificationOpen.actionGlyph(for: button.action.type), side: 16)
    }
  }
}
