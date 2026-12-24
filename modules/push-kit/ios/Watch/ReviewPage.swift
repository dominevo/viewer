import SwiftUI

/// The detection review of a notification, over the notification's page. It lives in the app and not in the long look:
/// the system ends the long look's scene when the wrist drops, which would cut an answer on its way, and the long look
/// has no navigation bar for the way back and the count.
struct ReviewPage: View {
  let id: String
  @Binding var path: [WatchRoute]
  @StateObject private var model = WatchReviewModel()
  @Environment(\.dismiss) private var dismiss

  var body: some View {
    ScrollViewReader { proxy in
      ScrollView {
        WatchReviewView(
          review: model.review, picture: model.picture,
          actions: WatchReviewActions(
            answer: model.answer, other: model.chooseOther, resend: model.resend, reload: model.reload, next: model.next,
            done: { dismiss() })
        )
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
    .navigationTitle("")
    .navigationBarBackButtonHidden(choosesObject)
    .toolbar {
      if choosesObject {
        ToolbarItem(placement: .topBarLeading) {
          Button(action: model.leaveOther) { CatalogGlyph(key: "chevron-left", side: 18) }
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

  private static let top = "top"
  private var choosesObject: Bool { model.review.screen == .other }
}
