import SwiftUI

#if canImport(PushKitCore)
  import PushKitCore
#endif
#if canImport(WatchCore)
  import WatchCore
#endif

/// What the review's screens ask for. The value decides whether anything happens (a tap while a send runs does not).
struct WatchReviewActions {
  var answer: (String) -> Void = { _ in }
  var other: () -> Void = {}
  var resend: () -> Void = {}
  var reload: () -> Void = {}
  var next: () -> Void = {}
  var done: () -> Void = {}
  var countRight: () -> Void = {}
  var countWrong: () -> Void = {}
  /// Another choice of the number, by its index.
  var turn: (Int) -> Void = { _ in }
  var report: () -> Void = {}
}

/// The detection review, one object at a time (planning#1499), drawn from its value alone. No scrolling and no
/// navigation here: `ReviewPage` hosts it.
struct WatchReviewView: View {
  let review: WatchReview
  let picture: CGImage?
  let actions: WatchReviewActions
  /// The notification's own title, over the question about its count.
  var title: String?

  var body: some View {
    switch review.screen {
    case .loading:
      VStack(spacing: 8) {
        ProgressView()
        Text(WatchReviewText.text(.loading)).font(.footnote).foregroundStyle(WatchPalette.muted)
      }
      .frame(maxWidth: .infinity, minHeight: 110)
    case .problem(let problem): ReviewProblemView(problem: problem, actions: actions)
    case .question: question
    case .count: count
    case .number: WatchCountNumberView(review: review, actions: actions)
    case .counted(let saved): CountDoneView(review: review, saved: saved, actions: actions)
    case .other: objects
    case .done(let saved): ReviewDoneView(review: review, saved: saved, actions: actions)
    }
  }

  @ViewBuilder private var question: some View {
    if let box = review.box, let state = review.state {
      VStack(alignment: .leading, spacing: 6) {
        if let picture { ReviewCropView(picture: picture, review: state.review, box: box) } else { ReviewPicturePlace(state: review.picture, reload: actions.reload) }
        ReviewObjectName(box: box).padding(.horizontal, 4)
        if let trouble = review.trouble { ReviewTroubleView(trouble: trouble, review: review, resend: actions.resend) }
        ForEach(review.options, id: \.self) { option in
          ReviewCapsuleButton(
            title: WatchReviewText.title(of: option, box: box), glyph: WatchReviewText.icon(of: option, box: box), running: option == review.sendingAnswer.map(WatchReview.Option.answer)
          ) {
            switch option {
            case .answer(let id): actions.answer(id)
            case .other: actions.other()
            }
          }
          .disabled(!review.canAnswer)
          .opacity(review.picture == .shown ? 1 : 0.45)
        }
      }
    }
  }

  /// The count of the whole picture (planning#1650), before any object is asked about.
  @ViewBuilder private var count: some View {
    if let count = review.count, let state = review.state {
      VStack(alignment: .leading, spacing: 6) {
        if let title, !title.isEmpty {
          Text(title).font(.footnote.weight(.semibold)).foregroundStyle(WatchPalette.foreground).lineLimit(2).padding(.horizontal, 4)
        }
        if let frame = state.review.frame {
          let aspect = CGFloat(frame.width / frame.height)
          if let picture {
            ReviewCropView(picture: picture, review: state.review, box: nil, aspect: aspect)
          } else {
            ReviewPicturePlace(state: review.picture, aspect: aspect, reload: actions.reload)
          }
        }
        Text(WatchReviewText.countQuestion(count.counted)).font(.headline).foregroundStyle(WatchPalette.foreground)
          .fixedSize(horizontal: false, vertical: true).padding(.horizontal, 4)
        if let trouble = review.trouble { ReviewTroubleView(trouble: trouble, review: review, resend: actions.resend) }
        HStack(spacing: 6) {
          ReviewCapsuleButton(title: ReviewText.count(.right), running: review.isSending, action: actions.countRight)
          ReviewCapsuleButton(title: ReviewText.count(.wrong), action: actions.countWrong)
        }
        .disabled(!review.canAnswer)
        .opacity(review.picture == .shown ? 1 : 0.45)
      }
    }
  }

  private var objects: some View {
    VStack(alignment: .leading, spacing: 6) {
      Text(WatchReviewText.objectsTitle(of: review.box)).font(.headline).foregroundStyle(WatchPalette.foreground).padding(.horizontal, 4)
      ForEach(review.objects, id: \.self) { id in
        ReviewCapsuleButton(title: WatchReviewText.object(id, of: review.box), running: id == review.sendingAnswer) { actions.answer(id) }
          .disabled(review.isSending)
      }
    }
  }
}

/// Right above the answers, so a send that failed is never out of sight, with the same answer one tap away.
private struct ReviewTroubleView: View {
  let trouble: WatchReview.Trouble
  let review: WatchReview
  let resend: () -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      ReviewTroubleLine(trouble: trouble)
      if review.resending() != nil {
        ReviewCapsuleButton(title: WatchReviewText.text(.retry), glyph: "refresh-cw", primary: true, action: resend)
      }
    }
  }
}

private struct ReviewTroubleLine: View {
  let trouble: WatchReview.Trouble

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: 4) {
      CatalogGlyph(key: "triangle-alert", side: 13).alignmentGuide(.firstTextBaseline) { $0[.bottom] - 2 }
      Text(WatchReviewText.trouble(trouble)).font(.footnote.weight(.semibold)).fixedSize(horizontal: false, vertical: true)
    }
    .foregroundStyle(WatchPalette.danger)
    .padding(.horizontal, 4)
  }
}

/// How many there really are: the crown (`ReviewPage`) or the two buttons turn the number, over the hub's choices.
struct WatchCountNumberView: View {
  let review: WatchReview
  let actions: WatchReviewActions

  var body: some View {
    VStack(spacing: 4) {
      Text(ReviewText.count(.howMany)).font(.headline).foregroundStyle(WatchPalette.foreground)
        .lineLimit(1).minimumScaleFactor(0.7).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 4)
      Spacer(minLength: 0)
      HStack(spacing: 4) {
        step("minus", by: -1, label: .fewer)
        VStack(spacing: 0) {
          Text(review.numberText).font(.system(size: 42, weight: .bold, design: .rounded)).monospacedDigit()
            .foregroundStyle(WatchPalette.foreground).lineLimit(1).minimumScaleFactor(0.6)
          Text(WatchReviewText.countedNumber(review.count?.counted ?? 0)).font(.footnote).foregroundStyle(WatchPalette.muted)
            .lineLimit(1).minimumScaleFactor(0.7)
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .combine)
        .accessibilityAdjustableAction { direction in
          switch direction {
          case .increment: actions.turn(review.numberIndex + 1)
          case .decrement: actions.turn(review.numberIndex - 1)
          @unknown default: break
          }
        }
        step("plus", by: 1, label: .more)
      }
      .disabled(review.isSending)
      Spacer(minLength: 0)
      if let trouble = review.trouble {
        ReviewTroubleLine(trouble: trouble)
      } else {
        Text(WatchReviewText.count(.crown)).font(.footnote).foregroundStyle(WatchPalette.muted).lineLimit(1).minimumScaleFactor(0.7)
      }
      if review.resending() != nil {
        ReviewCapsuleButton(title: WatchReviewText.text(.retry), glyph: "refresh-cw", primary: true, action: actions.resend)
      } else {
        ReviewCapsuleButton(title: WatchReviewText.count(.report), primary: true, running: review.isSending, action: actions.report)
          .disabled(!review.canReport)
      }
    }
  }

  private func step(_ glyph: String, by change: Int, label: WatchReviewText.CountLabel) -> some View {
    Button { actions.turn(review.numberIndex + change) } label: {
      CatalogGlyph(key: glyph, side: 18).foregroundStyle(WatchPalette.neutralOn)
        .frame(width: 44, height: 44).background(WatchPalette.neutralFill, in: Circle()).contentShape(Circle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel(WatchReviewText.count(label))
  }
}

/// The answer about the count that stands, and the way on to the objects.
private struct CountDoneView: View {
  let review: WatchReview
  let saved: Bool
  let actions: WatchReviewActions

  var body: some View {
    let words = WatchReviewText.countDone(review)
    VStack(spacing: 6) {
      CatalogGlyph(key: "check", side: 32).foregroundStyle(saved ? WatchPalette.success : WatchPalette.muted).padding(.top, 10)
      Text(words.title).font(.headline).foregroundStyle(WatchPalette.foreground)
        .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
      if let line = words.line {
        Text(line).font(.footnote).foregroundStyle(WatchPalette.muted).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
      }
      if let next = review.nextBox {
        ReviewCapsuleButton(title: WatchReviewText.next(next), action: actions.next).padding(.top, 6)
      }
      ReviewCapsuleButton(title: WatchReviewText.text(.done), primary: true, action: actions.done)
    }
    .frame(maxWidth: .infinity)
  }
}

/// "Person 87%": the name bold, the score muted.
private struct ReviewObjectName: View {
  let box: ReviewBox

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: 5) {
      Text(WatchReviewText.name(of: box)).font(.headline).foregroundStyle(WatchPalette.foreground).lineLimit(1)
      if let score = WatchReviewText.score(of: box) { Text(score).font(.subheadline).foregroundStyle(WatchPalette.muted) }
    }
    .accessibilityElement(children: .combine)
  }
}

/// A full-width capsule, tall enough for a thumb. The one whose answer is on its way spins.
struct ReviewCapsuleButton: View {
  let title: String
  var glyph: String?
  var primary = false
  var running = false
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      HStack(spacing: 6) {
        if running {
          ProgressView().frame(width: 18, height: 18)
        } else if let glyph {
          CatalogGlyph(key: glyph, side: 16)
        }
        Text(title).font(.body.weight(primary ? .semibold : .regular)).lineLimit(1).minimumScaleFactor(0.7)
      }
      .padding(.horizontal, 10)
      .foregroundStyle(primary ? WatchPalette.primaryOn : WatchPalette.neutralOn)
      .frame(maxWidth: .infinity, minHeight: 44)
      .background(primary ? WatchPalette.primaryFill : WatchPalette.neutralFill, in: Capsule())
      .contentShape(Capsule())
    }
    .buttonStyle(.plain)
  }
}

private struct ReviewDoneView: View {
  let review: WatchReview
  let saved: Bool
  let actions: WatchReviewActions

  var body: some View {
    VStack(spacing: 6) {
      // The green tick is this watch's own answer, taken by the hub. Somebody else's answer gets a neutral one.
      CatalogGlyph(key: "check", side: 22)
        .foregroundStyle(saved ? WatchPalette.background : WatchPalette.neutralOn)
        .frame(width: 38, height: 38)
        .background(saved ? WatchPalette.success : WatchPalette.neutralFill, in: Circle())
      Text(WatchReviewText.doneTitle(saved: saved)).font(.headline).foregroundStyle(WatchPalette.foreground)
      Text(WatchReviewText.doneLine(review)).font(.footnote).foregroundStyle(WatchPalette.muted)
        .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true).padding(.bottom, 6)
      if let next = review.nextBox { ReviewCapsuleButton(title: WatchReviewText.next(next), action: actions.next) }
      ReviewCapsuleButton(title: WatchReviewText.text(.done), primary: true, action: actions.done)
    }
    .frame(maxWidth: .infinity)
  }
}

private struct ReviewProblemView: View {
  let problem: WatchReview.Problem
  let actions: WatchReviewActions

  private var glyph: String {
    switch problem {
    case .unreachable: return "wifi-off"
    case .noPicture: return "image-off"
    case .nothing: return "check"
    default: return "triangle-alert"
    }
  }

  var body: some View {
    VStack(spacing: 8) {
      CatalogGlyph(key: glyph, side: 26).foregroundStyle(problem == .nothing ? WatchPalette.muted : WatchPalette.warning)
      Text(WatchReviewText.problem(problem)).font(.subheadline).foregroundStyle(WatchPalette.foreground)
        .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
      if problem.retries {
        ReviewCapsuleButton(title: WatchReviewText.text(.retry), glyph: "refresh-cw", primary: true, action: actions.reload)
      }
      ReviewCapsuleButton(title: WatchReviewText.text(.done), primary: !problem.retries, action: actions.done)
    }
    .frame(maxWidth: .infinity)
    .padding(.top, 4)
  }
}

/// Where the picture goes, as large as it will be, while it is on its way or after it failed: the answers under it do not move when it comes.
private struct ReviewPicturePlace: View {
  let state: WatchReview.Picture
  var aspect: CGFloat = ReviewCropView.aspect
  let reload: () -> Void

  var body: some View {
    ZStack {
      WatchPalette.surface
      if case .failed(let problem) = state {
        Button(action: reload) {
          VStack(spacing: 3) {
            CatalogGlyph(key: problem == .unreachable ? "wifi-off" : "image-off", side: 18).foregroundStyle(WatchPalette.warning)
            Text(WatchReviewText.problem(problem == .failed ? .noPicture : problem)).font(.footnote).foregroundStyle(WatchPalette.foreground)
            Text(WatchReviewText.text(.retry)).font(.footnote.weight(.semibold)).foregroundStyle(WatchPalette.primary)
          }
          .lineLimit(1).minimumScaleFactor(0.7)
          .frame(maxWidth: .infinity, maxHeight: .infinity)
          .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
      } else {
        VStack(spacing: 4) {
          ProgressView().accessibilityLabel(WatchReviewText.text(.loading))
          Text(WatchReviewText.text(.pictureFirst)).font(.footnote).foregroundStyle(WatchPalette.muted)
            .multilineTextAlignment(.center).lineLimit(2).minimumScaleFactor(0.7)
        }
        .padding(4)
      }
    }
    .aspectRatio(aspect, contentMode: .fit)
    .frame(maxWidth: .infinity)
    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
  }
}

/// The part of the frame around one object, or the whole frame for a question about all of them: the asked object's box in the accent, the others white, the zones dashed, and the path of the
/// notified object in its own box's colour.
private struct ReviewCropView: View {
  let picture: CGImage
  let review: ReviewSet
  let box: ReviewBox?
  var aspect: CGFloat = Self.aspect

  static let aspect: CGFloat = 2

  var body: some View {
    Canvas { context, size in
      let width = Double(picture.width)
      let height = Double(picture.height)
      let crop = box.map { ReviewGeometry.crop(around: $0.bbox, imageWidth: width, imageHeight: height, aspect: Double(aspect)) }
        ?? ReviewBBox(x: 0, y: 0, w: 1, h: 1)
      let shown = ReviewGeometry.fitted(
        imageWidth: crop.w * width, imageHeight: crop.h * height, viewWidth: size.width, viewHeight: size.height)
      let frame = ReviewGeometry.frameRect(crop: crop, in: shown)
      context.clip(to: Path(Self.rect(shown)))
      context.draw(Image(decorative: picture, scale: 1), in: Self.rect(frame))
      for zone in review.zones {
        context.stroke(
          Self.path(of: zone, in: frame), with: .color(WatchPalette.color(WatchPalette.palette.info)),
          style: StrokeStyle(lineWidth: 1.5, dash: [4, 3]))
      }
      if let subject = review.subject, !(review.path + review.pathAfter).isEmpty {
        let asked = subject.id == box?.id
        let ink = asked ? WatchPalette.palette.primary : WatchPalette.palette.onPicture
        context.withCGContext { cgContext in
          ReviewPathDrawing.draw(
            review, in: frame, color: CGColor(srgbRed: ink.red, green: ink.green, blue: ink.blue, alpha: 1), width: asked ? 1.5 : 1,
            context: cgContext)
        }
      }
      for other in review.boxes where other.id != box?.id {
        context.stroke(
          Path(Self.rect(ReviewGeometry.viewRect(of: other.bbox, in: frame))), with: .color(WatchPalette.onPicture), lineWidth: 1.5)
      }
      // Last, so nothing covers the object that is being asked about.
      if let box {
        context.stroke(
          Path(Self.rect(ReviewGeometry.viewRect(of: box.bbox, in: frame))), with: .color(WatchPalette.primary), lineWidth: 2.5)
      }
    }
    .aspectRatio(aspect, contentMode: .fit)
    .frame(maxWidth: .infinity)
    .background(WatchPalette.surface)
    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
    .accessibilityHidden(true)
  }

  private static func rect(_ rect: ReviewRect) -> CGRect { CGRect(x: rect.x, y: rect.y, width: rect.width, height: rect.height) }

  private static func path(of zone: ReviewZone, in frame: ReviewRect) -> Path {
    var path = Path()
    path.addLines(
      zone.points.map { point in
        let at = ReviewGeometry.viewPoint(of: point, in: frame)
        return CGPoint(x: at.x, y: at.y)
      })
    path.closeSubpath()
    return path
  }
}
