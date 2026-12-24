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
    guard let frame = state?.review.frame else { return CGFloat(ContentSizing.fallbackPictureHeight) }
    return CGFloat(ContentSizing.mediaHeight(kind: .image, width: Double(width), imageSize: (frame.width, frame.height)))
  }

  private func fitted() -> ReviewRect? {
    guard let frame = state?.review.frame else { return nil }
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
    for zone in state.review.zones { drawZoneName(zone, in: area) }
    // The selected box last, so it is never hidden under another one.
    let others = state.review.boxes.filter { $0.id != state.selectedBoxID }
    for box in others + (state.selectedBox.map { [$0] } ?? []) {
      drawBox(box, selected: box.id == state.selectedBoxID, state: state, in: area)
    }
  }

  private func color(of box: ReviewBox, state: ReviewState) -> UIColor {
    if box.id == state.selectedBoxID { return PaletteColors.primary }
    return state.isAnswered(box.id) ? PaletteColors.role(.success) : PaletteColors.onPicture
  }

  /// The path belongs to the subject: it wears that box's colour, whichever box is selected.
  private func drawPath(_ state: ReviewState, in area: ReviewRect) {
    guard let subject = state.review.subject, let context = UIGraphicsGetCurrentContext() else { return }
    ReviewPathDrawing.draw(
      state.review.path, in: area, color: color(of: subject, state: state).resolvedColor(with: traitCollection).cgColor,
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

  private var zoneColor: UIColor { PaletteColors.role(.info).resolvedColor(with: traitCollection) }

  private func drawZone(_ zone: ReviewZone, in area: ReviewRect) {
    let points = zone.points.map { ReviewGeometry.viewPoint(of: $0, in: area) }
    guard let first = points.first else { return }
    let path = UIBezierPath()
    path.move(to: CGPoint(x: first.x, y: first.y))
    for point in points.dropFirst() { path.addLine(to: CGPoint(x: point.x, y: point.y)) }
    path.close()
    path.lineWidth = 1.5
    path.setLineDash(Self.zoneDash, count: Self.zoneDash.count, phase: 0)
    zoneColor.setStroke()
    path.stroke()
  }

  /// At the zone's first corner.
  private func drawZoneName(_ zone: ReviewZone, in area: ReviewRect) {
    guard let name = zone.name, !name.isEmpty, let corner = zone.points.first else { return }
    let first = ReviewGeometry.viewPoint(of: corner, in: area)
    let attributes: [NSAttributedString.Key: Any] = [
      .font: UIFontMetrics(forTextStyle: .caption2).scaledFont(for: .systemFont(ofSize: 11, weight: .semibold)),
      .foregroundColor: zoneColor,
    ]
    (name as NSString).draw(at: CGPoint(x: first.x + 4, y: first.y + 3), withAttributes: attributes)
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
