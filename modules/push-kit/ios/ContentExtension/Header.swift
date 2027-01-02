import UIKit

/// Title, subtitle and text of the expanded notification. The default content is hidden (Info.plist), so
/// everything shown is drawn here, in the system's own colours. The icon is a column of its own on the
/// left, centred against the whole text block.
final class HeaderView: UIStackView {
  private let titleLabel = UILabel()
  private let subtitleLabel = UILabel()
  private let bodyLabel = UILabel()
  private let iconView = UIImageView()
  private let glyphView = UIImageView()
  private let textColumn = UIStackView()
  private static let iconSide: CGFloat = 44
  /// The app icon the plugin copies into the extension at prebuild; absent, the row shows no icon.
  private static let appIcon = Bundle.main.path(forResource: "PushKitAppIcon", ofType: "png").flatMap {
    UIImage(contentsOfFile: $0)
  }

  private let openButton = OpenAppButtonView()
  private static let openSide: CGFloat = 40
  private static let openGlyph: CGFloat = 19

  /// The notification's text, the lines of our own under it, and whether the text is left out for the area that says it.
  private var body = ""
  private var notes: [String] = []
  private var bodyIsOut = false
  /// The content's own line for the opened notification (planning#1818): shown in place of the text while it is there.
  private var summary: String?
  private var isJoined = false
  /// The card a header shares with the question: the corner of every card of the notification, the inset of the question.
  private static let cardCorner: CGFloat = 14
  private static let apartMargins = UIEdgeInsets(top: 8, left: CGFloat(PanelMargins.side), bottom: 8, right: CGFloat(PanelMargins.side))
  private static let joinedMargins = UIEdgeInsets(
    top: CGFloat(PanelMargins.side), left: CGFloat(PanelMargins.side), bottom: CGFloat(PanelMargins.side), right: CGFloat(PanelMargins.side))

  /// A tap on the text, or on the round button, opens the app, like a tap on the collapsed notification.
  var onTap: (() -> Void)?

  init() {
    super.init(frame: .zero)
    titleLabel.font = .systemFont(ofSize: 16, weight: .semibold)
    titleLabel.textColor = .label
    for label in [subtitleLabel, bodyLabel] {
      label.font = .systemFont(ofSize: 12)
      label.textColor = .secondaryLabel
    }
    for label in [titleLabel, subtitleLabel, bodyLabel] { label.numberOfLines = 0 }
    configureIcon()
    textColumn.axis = .vertical
    textColumn.spacing = 2
    for row in [titleLabel, subtitleLabel, bodyLabel] { textColumn.addArrangedSubview(row) }
    addArrangedSubview(iconView)
    addArrangedSubview(textColumn)
    configureOpenButton()
    addArrangedSubview(openButton)
    axis = .horizontal
    alignment = .center
    spacing = 12
    isLayoutMarginsRelativeArrangement = true
    layoutMargins = Self.apartMargins
    layer.cornerRadius = Self.cardCorner
    layer.cornerCurve = .continuous
    layer.maskedCorners = [.layerMinXMinYCorner, .layerMaxXMinYCorner]
    addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tapped)))
  }

  required init(coder: NSCoder) { fatalError("not used") }

  /// Fixed size and never compressed, so long text wraps beside it; the stack centres it vertically.
  private func configureOpenButton() {
    openButton.translatesAutoresizingMaskIntoConstraints = false
    openButton.backgroundColor = PaletteColors.dynamic({ $0.primary }, alpha: 0.18)
    openButton.layer.cornerRadius = Self.openSide / 2
    openButton.tintColor = PaletteColors.primary
    openButton.accessibilityLabel = ControlChips.text(.openApp)
    openButton.setContentHuggingPriority(.required, for: .horizontal)
    openButton.setContentCompressionResistancePriority(.required, for: .horizontal)
    openButton.addAction(UIAction { [weak self] _ in self?.onTap?() }, for: .touchUpInside)
    NSLayoutConstraint.activate([
      openButton.widthAnchor.constraint(equalToConstant: Self.openSide),
      openButton.heightAnchor.constraint(equalToConstant: Self.openSide),
    ])
  }

  private func configureIcon() {
    iconView.translatesAutoresizingMaskIntoConstraints = false
    iconView.contentMode = .scaleAspectFill
    iconView.setContentHuggingPriority(.required, for: .horizontal)
    iconView.setContentCompressionResistancePriority(.required, for: .horizontal)
    iconView.clipsToBounds = true
    iconView.layer.cornerRadius = Self.iconSide * 0.22
    glyphView.translatesAutoresizingMaskIntoConstraints = false
    // Ink on the bucket's identity colour: `onPicture` does not flip with the appearance, the disc does not either.
    glyphView.tintColor = PaletteColors.fixed(Palette.dark.onPicture)
    glyphView.contentMode = .scaleAspectFit
    iconView.addSubview(glyphView)
    NSLayoutConstraint.activate([
      iconView.widthAnchor.constraint(equalToConstant: Self.iconSide),
      iconView.heightAnchor.constraint(equalToConstant: Self.iconSide),
      glyphView.centerXAnchor.constraint(equalTo: iconView.centerXAnchor),
      glyphView.centerYAnchor.constraint(equalTo: iconView.centerYAnchor),
      glyphView.widthAnchor.constraint(equalToConstant: Self.iconSide * 0.6),
      glyphView.heightAnchor.constraint(equalToConstant: Self.iconSide * 0.6),
    ])
  }

  /// The bucket's own image when the service extension cached it, else its glyph on its colour when the push has a resolved bucket face with a glyph, else the app icon.
  private func applyIcon(bucket: BucketIdentity?) {
    if let bucket = bucket, let id = bucket.imageId,
      let file = (try? PushKitConfig.load()).flatMap({ BucketImageStore(config: $0) })?.url(for: id),
      let picture = UIImage(contentsOfFile: file.path)
    {
      iconView.backgroundColor = .clear
      glyphView.image = nil
      iconView.image = picture
      iconView.isHidden = false
    } else if let bucket = bucket, let glyph = bucket.glyph,
      let symbol = UIImage(systemName: glyph.symbolName, withConfiguration: UIImage.SymbolConfiguration(weight: .semibold))
    {
      let rgb = bucket.rgb
      iconView.image = nil
      iconView.backgroundColor = UIColor(red: rgb.red, green: rgb.green, blue: rgb.blue, alpha: 1)
      glyphView.image = symbol
      iconView.isHidden = false
    } else {
      iconView.backgroundColor = .clear
      glyphView.image = nil
      iconView.image = Self.appIcon
      iconView.isHidden = Self.appIcon == nil
    }
  }

  func apply(title: String, subtitle: String, body: String, bucket: BucketIdentity?, openIcon: String) {
    applyIcon(bucket: bucket)
    openButton.setImage(CatalogIconImage.image(for: openIcon, side: Self.openGlyph), for: .normal)
    titleLabel.text = title
    subtitleLabel.text = subtitle
    subtitleLabel.isHidden = subtitle.isEmpty
    self.body = body
    notes = []
    bodyIsOut = false
    summary = nil
    drawBody()
  }

  /// The line of the content on screen, nil when it has none or is not shown: the text is then there as before.
  func showSummary(_ summary: String?) {
    guard summary != self.summary else { return }
    self.summary = summary
    drawBody()
  }

  /// The header is the upper half of the question's card (planning#1818): the card's surface and upper corners, the
  /// question's inset. Apart, it is the plain header of every other notification.
  func setJoined(_ joined: Bool) {
    guard joined != isJoined else { return }
    isJoined = joined
    backgroundColor = joined ? PaletteColors.dynamic { $0.surfaceHover } : .clear
    layoutMargins = joined ? Self.joinedMargins : Self.apartMargins
  }

  /// True while the content area on screen says what the text says: only the text goes, never a line of `appendToBody`.
  func leaveBodyOut(_ out: Bool) {
    guard out != bodyIsOut else { return }
    bodyIsOut = out
    drawBody()
  }

  /// A line under the text, when the media pane has nowhere to say it.
  func appendToBody(_ text: String) {
    notes.append(text)
    drawBody()
  }

  private func drawBody() {
    let text = ContentHandOver.openedText(body: body, summary: summary, leftOut: bodyIsOut)
    bodyLabel.text = ([text] + notes).filter { !$0.isEmpty }.joined(separator: "\n")
    bodyLabel.isHidden = bodyLabel.text?.isEmpty != false
  }

  @objc private func tapped() { onTap?() }
}

/// A round button whose touch area is never under 44 pt, whatever it draws.
private final class OpenAppButtonView: UIButton {
  private static let minimumTouch: CGFloat = 44

  override func point(inside point: CGPoint, with event: UIEvent?) -> Bool {
    let dx = max(0, Self.minimumTouch - bounds.width) / 2
    let dy = max(0, Self.minimumTouch - bounds.height) / 2
    return bounds.insetBy(dx: -dx, dy: -dy).contains(point)
  }
}
