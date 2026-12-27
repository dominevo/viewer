import UIKit

/// The review frame with its boxes, zones and the subject's path drawn over it. The picture is shown as it came
/// (aspect-fit); they are drawn on top of it, never into its bytes, and are never moved or resized. A tap selects
/// the smallest box under it.
final class ReviewCanvasView: UIView {
  private static let selectedWidth: CGFloat = 3
  private static let otherWidth: CGFloat = 1.5
  /// The path is thinner than its box while the subject is selected, and as thin as it when another box is.
  private static let selectedPathWidth = 2.0
  private static let otherPathWidth = 1.5
  private static let zoneDash: [CGFloat] = [6, 4]

  var onTapBox: ((String) -> Void)?

  private var image: UIImage?
  private var state: ReviewState?

  override init(frame: CGRect) {
    super.init(frame: frame)
    backgroundColor = .black
    clipsToBounds = true
    addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tapped(_:))))
    // iOS 17 observes the appearance through the trait registry; below it the override below does.
    if #available(iOS 17.0, *) {
      registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (view: ReviewCanvasView, _) in view.setNeedsDisplay() }
    }
  }

  required init?(coder: NSCoder) { fatalError("not used") }

  func show(image: UIImage?, state: ReviewState) {
    self.image = image
    update(state)
  }

  /// The state changed (selection, answers): the picture stays.
  func update(_ state: ReviewState) {
    self.state = state
    setNeedsDisplay()
    rebuildAccessibility()
  }

  /// The height the pane takes at `width`: the frame's own ratio, within the media pane's bounds.
  func preferredHeight(forWidth width: CGFloat) -> CGFloat {
    // A count can come without a frame, and the notification without a picture to stand in for it: then there is no pane.
    if state != nil, drawnFrame == nil { return 0 }
    guard let frame = drawnFrame else { return CGFloat(ContentSizing.fallbackPictureHeight) }
    return CGFloat(ContentSizing.mediaHeight(kind: .image, width: Double(width), imageSize: (frame.width, frame.height)))
  }

  /// The review's frame, or the size of the picture that stands in for one the hub does not have.
  private var drawnFrame: ReviewFrame? {
    state?.review.frame
      ?? image.flatMap { $0.size.width > 0 ? ReviewFrame(path: "", width: Double($0.size.width), height: Double($0.size.height)) : nil }
  }

  /// The notification's own picture, for a count that has no frame. Nothing is drawn on it.
  func standIn(_ picture: UIImage) {
    guard state != nil, state?.review.frame == nil else { return }
    image = picture
    setNeedsDisplay()
  }

  private func fitted() -> ReviewRect? {
    guard let frame = drawnFrame else { return nil }
    let rect = ReviewGeometry.fitted(
      imageWidth: frame.width, imageHeight: frame.height, viewWidth: Double(bounds.width), viewHeight: Double(bounds.height))
    return rect.width > 0 ? rect : nil
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    setNeedsDisplay()
    rebuildAccessibility()
  }

  /// Below iOS 17 only: from 17 the registration in `init` already redraws.
  override func traitCollectionDidChange(_ previous: UITraitCollection?) {
    super.traitCollectionDidChange(previous)
    if #unavailable(iOS 17.0) { setNeedsDisplay() }
  }

  // MARK: drawing

  override func draw(_ rect: CGRect) {
    guard let state, let area = fitted() else { return }
    image?.draw(in: CGRect(x: area.x, y: area.y, width: area.width, height: area.height))
    for zone in state.review.zones { drawZone(zone, in: area) }
    drawPath(state, in: area)
    // Over the path, so a name it crosses stays readable.
    drawZoneNames(state, in: area)
    // The selected box last, so it is never hidden under another one.
    let others = state.review.boxes.filter { $0.id != state.selectedBoxID }
    for box in others + (state.selectedBox.map { [$0] } ?? []) {
      drawBox(box, selected: box.id == state.selectedBoxID, state: state, in: area)
    }
  }

  private func color(of box: ReviewBox, state: ReviewState) -> UIColor {
    if box.id == state.selectedBoxID || state.isCorrected(box.id) { return PaletteColors.primary }
    return state.isAnswered(box.id) ? PaletteColors.role(.success) : PaletteColors.onPicture
  }

  /// The path belongs to the subject: it wears that box's colour, whichever box is selected.
  private func drawPath(_ state: ReviewState, in area: ReviewRect) {
    guard let subject = state.review.subject, let context = UIGraphicsGetCurrentContext() else { return }
    ReviewPathDrawing.draw(
      state.review, in: area, color: color(of: subject, state: state).resolvedColor(with: traitCollection).cgColor,
      width: subject.id == state.selectedBoxID ? Self.selectedPathWidth : Self.otherPathWidth, context: context)
  }

  private func drawBox(_ box: ReviewBox, selected: Bool, state: ReviewState, in area: ReviewRect) {
    let view = ReviewGeometry.viewRect(of: box.bbox, in: area)
    let frame = CGRect(x: view.x, y: view.y, width: view.width, height: view.height)
    let answered = state.isAnswered(box.id)
    let path = UIBezierPath(rect: frame)
    path.lineWidth = selected ? Self.selectedWidth : Self.otherWidth
    color(of: box, state: state).resolvedColor(with: traitCollection).setStroke()
    path.stroke()
    if selected, answered {
      // Selected and answered: the thick primary edge keeps a success line inside it.
      let inner = UIBezierPath(rect: frame.insetBy(dx: Self.selectedWidth, dy: Self.selectedWidth))
      inner.lineWidth = Self.otherWidth
      PaletteColors.role(.success).resolvedColor(with: traitCollection).setStroke()
      inner.stroke()
    }
  }

  /// A zone and its name lie on the picture and on a dark pill, whatever the appearance: the dark palette's colours.
  private static let zoneColor = PaletteColors.fixed(Palette.dark.info)
  private static let zoneFillOpacity: CGFloat = 0.12
  /// The names grow with the text size up to here: larger, they would cover the picture that is judged.
  private static let largestName: CGFloat = 18
  private static let pillColor = PaletteColors.fixed(Palette.dark.background, alpha: 0.85)
  private static let pillInset = CGSize(width: 9, height: 3)

  private func drawZone(_ zone: ReviewZone, in area: ReviewRect) {
    let points = zone.points.map { ReviewGeometry.viewPoint(of: $0, in: area) }
    guard let first = points.first else { return }
    let path = UIBezierPath()
    path.move(to: CGPoint(x: first.x, y: first.y))
    for point in points.dropFirst() { path.addLine(to: CGPoint(x: point.x, y: point.y)) }
    path.close()
    path.lineWidth = 1.5
    path.setLineDash(Self.zoneDash, count: Self.zoneDash.count, phase: 0)
    Self.zoneColor.withAlphaComponent(Self.zoneFillOpacity).setFill()
    path.fill()
    Self.zoneColor.setStroke()
    path.stroke()
  }

  /// Each name on its pill, where `ReviewZoneNames` puts it. A name longer than the picture is cut with dots.
  private func drawZoneNames(_ state: ReviewState, in area: ReviewRect) {
    let named = state.review.zones.filter { $0.name?.isEmpty == false }
    let paragraph = NSMutableParagraphStyle()
    paragraph.alignment = .center
    paragraph.lineBreakMode = .byTruncatingTail
    let attributes: [NSAttributedString.Key: Any] = [
      .font: UIFontMetrics(forTextStyle: .caption1).scaledFont(for: .systemFont(ofSize: 12, weight: .bold), maximumPointSize: Self.largestName),
      .foregroundColor: Self.zoneColor, .paragraphStyle: paragraph,
    ]
    let names = named.map { zone -> ReviewZoneNames.Name in
      let text = ((zone.name ?? "") as NSString).size(withAttributes: attributes)
      return ReviewZoneNames.Name(
        outline: zone.points.map { ReviewGeometry.viewPoint(of: $0, in: area) },
        width: min(Double(ceil(text.width) + 2 * Self.pillInset.width), area.width), height: Double(ceil(text.height) + 2 * Self.pillInset.height))
    }
    let boxes = state.review.boxes.map { ReviewGeometry.viewRect(of: $0.bbox, in: area) }
    for (zone, place) in zip(named, ReviewZoneNames.place(names, in: area, avoiding: boxes)) {
      guard let place else { continue }
      let frame = CGRect(place)
      let pill = UIBezierPath(roundedRect: frame.insetBy(dx: 0.5, dy: 0.5), cornerRadius: frame.height / 2)
      Self.pillColor.setFill()
      pill.fill()
      Self.zoneColor.setStroke()
      pill.stroke()
      ((zone.name ?? "") as NSString).draw(in: frame.insetBy(dx: Self.pillInset.width, dy: Self.pillInset.height), withAttributes: attributes)
    }
  }

  // MARK: touch

  @objc private func tapped(_ gesture: UITapGestureRecognizer) {
    guard let state, let area = fitted() else { return }
    let at = gesture.location(in: self)
    if let id = ReviewGeometry.hit(ReviewPoint(x: Double(at.x), y: Double(at.y)), boxes: state.review.boxes, in: area) {
      onTapBox?(id)
    }
  }

  // MARK: VoiceOver

  /// One element per box, in box order, framed where the box is drawn; activating one selects it.
  private func rebuildAccessibility() {
    guard let state, let area = fitted() else {
      accessibilityElements = []
      return
    }
    accessibilityElements = state.review.boxes.map { box in
      let element = BoxElement(accessibilityContainer: self)
      let view = ReviewGeometry.viewRect(of: box.bbox, in: area)
      element.accessibilityFrameInContainerSpace = CGRect(x: view.x, y: view.y, width: view.width, height: view.height)
      element.accessibilityLabel = ReviewText.accessibilityLabel(of: box, answered: state.answered(box.id))
      element.accessibilityTraits = box.id == state.selectedBoxID ? [.button, .selected] : .button
      element.onActivate = { [weak self] in self?.onTapBox?(box.id) }
      return element
    }
  }
}

private final class BoxElement: UIAccessibilityElement {
  var onActivate: (() -> Void)?

  override func accessibilityActivate() -> Bool {
    onActivate?()
    return true
  }
}
