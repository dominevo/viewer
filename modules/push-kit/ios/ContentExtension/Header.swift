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

  /// A tap on the text opens the app, like a tap on the collapsed notification.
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
    axis = .horizontal
    alignment = .center
    spacing = 12
    isLayoutMarginsRelativeArrangement = true
    layoutMargins = UIEdgeInsets(top: 8, left: 12, bottom: 8, right: 12)
    addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tapped)))
  }

  required init(coder: NSCoder) { fatalError("not used") }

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

  func apply(title: String, subtitle: String, body: String, bucket: BucketIdentity?) {
    applyIcon(bucket: bucket)
    titleLabel.text = title
    subtitleLabel.text = subtitle
    subtitleLabel.isHidden = subtitle.isEmpty
    bodyLabel.text = body
    bodyLabel.isHidden = body.isEmpty
  }

  /// A line under the text, when the media pane has nowhere to say it.
  func appendToBody(_ text: String) {
    bodyLabel.text = [bodyLabel.text, text].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: "\n")
    bodyLabel.isHidden = false
  }

  @objc private func tapped() { onTap?() }
}
