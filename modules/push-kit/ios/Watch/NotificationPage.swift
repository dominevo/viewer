import SwiftUI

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
    .onChange(of: actions.closes(liveUp: model.liveUp)) { closeIfDone() }
    .onDisappear {
      // The review is over this page and Back returns here: what it was loading or running goes on.
      if WatchNotificationOpen.isUnderReview(id, path: path) { return model.covered() }
      model.sceneEnded()
      actions.sceneEnded()
    }
  }

  /// A mute the hub accepted closes the notification.
  private func closeIfDone() {
    let rest = WatchNotificationOpen.closingPage(
      id, path: path, runs: actions.runs, liveUp: model.liveUp, confirming: actions.confirming != nil)
    if let rest { path = rest }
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
