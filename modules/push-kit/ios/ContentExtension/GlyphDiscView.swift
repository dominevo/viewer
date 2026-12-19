import UIKit

/// The two-state glyph of a device in UIKit (planning#1382): a solid tone disc, an outline ring or a dashed ring, the
/// catalog icon inside, a spinner while a run is in flight, a lock badge for a guarded device. It draws what
/// `GlyphRule` (Core, shared with the watch) decided; colours come from the generated palette, the icon from the
/// generated catalog, so this view owns no colour or symbol of its own.
final class GlyphDiscView: UIView {
  private let ring = CAShapeLayer()
  private let symbolView = UIImageView()
  private let spinner = UIActivityIndicatorView(style: .medium)
  private let badge = UIView()
  private let badgeIcon = UIImageView()
  private var paint: GlyphPaint?
  private let side: CGFloat

  init(side: CGFloat) {
    self.side = side
    super.init(frame: .zero)
    isUserInteractionEnabled = false
    ring.fillColor = UIColor.clear.cgColor
    ring.lineWidth = max(2, side / 14)
    layer.addSublayer(ring)
    symbolView.contentMode = .scaleAspectFit
    badge.layer.cornerRadius = side * 0.18
    badge.clipsToBounds = true
    badge.layer.borderWidth = 1.5
    badgeIcon.contentMode = .scaleAspectFit
    badgeIcon.image = CatalogIconImage.image(for: "lock", side: side * 0.22)
    for item in [symbolView, spinner, badge] as [UIView] {
      item.translatesAutoresizingMaskIntoConstraints = false
      addSubview(item)
    }
    badgeIcon.translatesAutoresizingMaskIntoConstraints = false
    badge.addSubview(badgeIcon)
    let badgeSide = side * 0.36
    NSLayoutConstraint.activate([
      widthAnchor.constraint(equalToConstant: side),
      heightAnchor.constraint(equalToConstant: side),
      symbolView.centerXAnchor.constraint(equalTo: centerXAnchor),
      symbolView.centerYAnchor.constraint(equalTo: centerYAnchor),
      symbolView.widthAnchor.constraint(equalToConstant: side * 0.5),
      symbolView.heightAnchor.constraint(equalToConstant: side * 0.5),
      spinner.centerXAnchor.constraint(equalTo: centerXAnchor),
      spinner.centerYAnchor.constraint(equalTo: centerYAnchor),
      badge.widthAnchor.constraint(equalToConstant: badgeSide),
      badge.heightAnchor.constraint(equalToConstant: badgeSide),
      badge.trailingAnchor.constraint(equalTo: trailingAnchor, constant: 2),
      badge.bottomAnchor.constraint(equalTo: bottomAnchor, constant: 2),
      badgeIcon.centerXAnchor.constraint(equalTo: badge.centerXAnchor),
      badgeIcon.centerYAnchor.constraint(equalTo: badge.centerYAnchor),
      badgeIcon.widthAnchor.constraint(equalToConstant: badgeSide * 0.62),
      badgeIcon.heightAnchor.constraint(equalToConstant: badgeSide * 0.62),
    ])
  }

  required init?(coder: NSCoder) { fatalError("not used") }

  func apply(_ paint: GlyphPaint) {
    self.paint = paint
    symbolView.image = CatalogIconImage.image(for: paint.icon, side: side * 0.5)
    symbolView.alpha = paint.spinner ? 0.35 : 1
    badge.isHidden = paint.badge == nil
    if paint.spinner { spinner.startAnimating() } else { spinner.stopAnimating() }
    refreshColors()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let inset = ring.lineWidth / 2
    ring.path = UIBezierPath(ovalIn: bounds.insetBy(dx: inset, dy: inset)).cgPath
  }

  /// Colours that depend on the appearance: resolved again when light/dark changes and when the view lands in a window.
  private func refreshColors() {
    guard let paint else { return }
    let palette = traitCollection.userInterfaceStyle == .light ? Palette.light : Palette.dark
    let colors = GlyphRule.colors(of: paint, in: palette)
    let ink = PaletteColors.fixed(colors.ink)
    layer.cornerRadius = side / 2
    layer.backgroundColor = colors.background.map { PaletteColors.fixed($0).cgColor }
    ring.strokeColor = colors.ring.map { PaletteColors.fixed($0).cgColor }
    ring.lineDashPattern = paint.fill == .dashed ? [NSNumber(value: Double(side / 9)), NSNumber(value: Double(side / 9))] : nil
    symbolView.tintColor = ink
    spinner.color = ink
    badge.backgroundColor = PaletteColors.foreground.resolvedColor(with: traitCollection)
    badge.layer.borderColor = PaletteColors.background.resolvedColor(with: traitCollection).cgColor
    badgeIcon.tintColor = PaletteColors.background
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    refreshColors()
  }

  override func traitCollectionDidChange(_ previous: UITraitCollection?) {
    super.traitCollectionDidChange(previous)
    refreshColors()
  }
}
