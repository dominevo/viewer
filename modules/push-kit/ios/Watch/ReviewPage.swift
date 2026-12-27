import SwiftUI

/// The detection review of a notification, over the notification's page. It lives in the app and not in the long look:
/// the system ends the long look's scene when the wrist drops, which would cut an answer on its way, and the long look
/// has no navigation bar for the way back and the count.
struct ReviewPage: View {
  let id: String
  @Binding var path: [WatchRoute]
  @StateObject private var model = WatchReviewModel()
  @Environment(\.dismiss) private var dismiss

  private var actions: WatchReviewActions {
    WatchReviewActions(
      answer: model.answer, other: model.chooseOther, resend: model.resend, reload: model.reload, next: model.next, done: { dismiss() },
      countRight: model.confirmCount, countWrong: model.disputeCount, turn: model.turn, report: model.report)
  }

  var body: some View {
    Group {
      // Outside the scroll view, which would take the crown for itself.
      if model.review.screen == .number { CountCrownPage(review: model.review, actions: actions) } else { scrolled }
    }
    .navigationTitle("")
    .navigationBarBackButtonHidden(back != nil)
    .toolbar {
      if let back {
        ToolbarItem(placement: .topBarLeading) {
          Button(action: back) { CatalogGlyph(key: "chevron-left", side: 18) }
            .accessibilityLabel(WatchReviewText.text(.back))
        }
      }
      if model.review.screen == .question, let position = model.review.position {
        ToolbarItem(placement: .topBarTrailing) {
          Text(WatchReviewText.position(position.index, of: position.count)).font(.footnote).foregroundStyle(WatchPalette.muted)
        }
      }
    }
    .onAppear { model.appear(userInfo: WatchNotificationInbox.shared.snapshot(for: id)?.userInfo) }
    .onDisappear { model.disappear() }
  }

  private var scrolled: some View {
    ScrollViewReader { proxy in
      ScrollView {
        WatchReviewView(
          review: model.review, picture: model.picture, actions: actions, title: WatchNotificationInbox.shared.snapshot(for: id)?.title)
        .id(Self.top)
        .padding(.horizontal, 4)
      }
      // Each screen starts at its top: the answer that was tapped may have been scrolled far down.
      .onChange(of: model.review.screen) { proxy.scrollTo(Self.top, anchor: .top) }
      .onChange(of: model.review.box?.id) { proxy.scrollTo(Self.top, anchor: .top) }
      .onChange(of: model.review.trouble) { _, trouble in
        if trouble != nil { proxy.scrollTo(Self.top, anchor: .top) }
      }
      .onChange(of: model.review.isComplete) { _, complete in
        if let rest = WatchNotificationOpen.closingReview(id, path: path, complete: complete) { path = rest }
      }
    }
  }

  private static let top = "top"
  /// The step back inside the review, where a screen has one.
  private var back: (() -> Void)? {
    switch model.review.screen {
    case .other: return model.leaveOther
    case .number: return model.leaveNumber
    default: return nil
    }
  }
}

/// The number with the crown on it: one detent, one choice.
private struct CountCrownPage: View {
  let review: WatchReview
  let actions: WatchReviewActions
  @State private var turned = 0.0
  @FocusState private var focused: Bool

  var body: some View {
    WatchCountNumberView(review: review, actions: actions)
      .padding(.horizontal, 4)
      .focusable()
      .focused($focused)
      .digitalCrownRotation(
        $turned, from: 0, through: Double(max((review.count?.choices.count ?? 1) - 1, 1)), by: 1, sensitivity: .low, isContinuous: false,
        isHapticFeedbackEnabled: true)
      .onAppear {
        turned = Double(review.numberIndex)
        focused = true
      }
      .onChange(of: turned) { _, value in
        let held = review.crown(at: value)
        guard held == value else { return turned = held }
        let index = Int(value.rounded())
        if index != review.numberIndex { actions.turn(index) }
      }
      // A tap on a button beside the number moves the crown's own value too, or the next detent would jump back.
      .onChange(of: review.numberIndex) { _, index in
        if Int(turned.rounded()) != index { turned = Double(index) }
      }
  }
}
