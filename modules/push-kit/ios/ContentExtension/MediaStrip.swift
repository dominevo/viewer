import UIKit

/// The row of tappable tiles under the main pane: live, the still, the GIF, the clip, the audio, other cameras' stills.
/// With two live cameras each has its own live tile, the symbol with the camera's name under it (planning#1249).
/// A GIF or clip tile shows the still as its poster with a kind badge; a tile whose file failed shows an error
/// and a retry action instead.
final class MediaStrip: UIScrollView {
  enum TileState: Equatable {
    /// Not fetched yet: a GIF, a clip or audio waits for its tile to be selected. The tile shows its poster, no spinner.
    case idle, loading, ready, failed
    /// The hub says the media is gone (404/410): the tile says so and a tap does not retry.
    case gone
    /// The hub refused this device's credential: the tile says so and a tap does not retry.
    case denied
  }

  static let height: CGFloat = 64

  var onSelect: ((String) -> Void)?
  var onRetry: ((String) -> Void)?

  private let row = UIStackView()
  private var tiles: [String: TileView] = [:]

  override init(frame: CGRect) {
    super.init(frame: frame)
    showsHorizontalScrollIndicator = false
    row.axis = .horizontal
    row.spacing = CGFloat(MediaStripMetrics.spacing)
    row.isLayoutMarginsRelativeArrangement = true
    row.layoutMargins = UIEdgeInsets(top: 4, left: CGFloat(PanelMargins.side), bottom: 4, right: CGFloat(PanelMargins.side))
    row.translatesAutoresizingMaskIntoConstraints = false
    addSubview(row)
    NSLayoutConstraint.activate([
      row.leadingAnchor.constraint(equalTo: contentLayoutGuide.leadingAnchor),
      row.trailingAnchor.constraint(equalTo: contentLayoutGuide.trailingAnchor),
      row.topAnchor.constraint(equalTo: contentLayoutGuide.topAnchor),
      row.bottomAnchor.constraint(equalTo: contentLayoutGuide.bottomAnchor),
      row.heightAnchor.constraint(equalTo: frameLayoutGuide.heightAnchor),
    ])
  }

  required init?(coder: NSCoder) { fatalError("not used") }

  func configure(_ model: MediaTileModel) {
    row.arrangedSubviews.forEach { $0.removeFromSuperview() }
    tiles = [:]
    for tile in model.tiles {
      let view = TileView(tile: tile)
      view.onTap = { [weak self] id, failed in
        if failed { self?.onRetry?(id) } else { self?.onSelect?(id) }
      }
      tiles[tile.id] = view
      row.addArrangedSubview(view)
    }
  }

  /// The tile of an item that will never come; the others keep what they show.
  func remove(_ id: String) { tiles.removeValue(forKey: id)?.removeFromSuperview() }

  func setState(_ state: TileState, for id: String) { tiles[id]?.setState(state) }
  func setPicture(_ image: UIImage?, for id: String) { tiles[id]?.setPicture(image) }

  func select(_ id: String?) {
    for (tileID, view) in tiles { view.setSelected(tileID == id) }
  }
}

private final class TileView: UIControl {
  let tile: MediaTile
  var onTap: ((String, Bool) -> Void)?
  private let picture = UIImageView()
  private let badge = UILabel()
  private let spinner = UIActivityIndicatorView(style: .medium)
  private let errorLabel = UILabel()
  /// The camera of a live tile, on one line under the symbol; nil on every tile without a name.
  private var nameLabel: UILabel?
  private var failed = false

  init(tile: MediaTile) {
    self.tile = tile
    super.init(frame: .zero)
    layer.cornerRadius = 6
    layer.borderWidth = 2
    layer.borderColor = UIColor.clear.cgColor
    clipsToBounds = true
    backgroundColor = .secondarySystemFill
    translatesAutoresizingMaskIntoConstraints = false
    widthAnchor.constraint(equalToConstant: CGFloat(MediaStripMetrics.tileWidth)).isActive = true
    heightAnchor.constraint(equalToConstant: MediaStrip.height - 8).isActive = true
    picture.contentMode = .scaleAspectFill
    picture.clipsToBounds = true
    picture.frame = bounds
    picture.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    picture.isUserInteractionEnabled = false
    addSubview(picture)
    if tile.kind == .live || tile.kind == .audio {
      picture.image = UIImage(systemName: tile.kind == .live ? "dot.radiowaves.left.and.right" : "waveform")
      picture.contentMode = .center
      picture.tintColor = .label
    }
    if tile.id == MediaTileModel.pictureTileID {
      // Until the review brings the picture.
      picture.image = CatalogIconImage.image(for: "image", side: 24)
      picture.contentMode = .center
      picture.tintColor = .secondaryLabel
    }
    badge.font = .systemFont(ofSize: 10, weight: .bold)
    badge.textColor = .white
    badge.backgroundColor = UIColor.black.withAlphaComponent(0.6)
    badge.textAlignment = .center
    badge.layer.cornerRadius = 3
    badge.clipsToBounds = true
    badge.isUserInteractionEnabled = false
    switch tile.kind {
    case .live: badge.text = tile.name == nil ? MediaText.text(.live) : nil
    case .gif: badge.text = MediaText.text(.gif)
    case .clip: badge.text = MediaText.text(.clip)
    case .audio: badge.text = MediaText.text(.audio)
    case .review: badge.text = ReviewText.text(.tile)
    case .still, .otherStill: badge.text = nil
    }
    badge.isHidden = badge.text == nil
    badge.sizeToFit()
    addSubview(badge)
    errorLabel.font = .systemFont(ofSize: 10, weight: .semibold)
    errorLabel.textColor = .label
    errorLabel.textAlignment = .center
    errorLabel.numberOfLines = 2
    errorLabel.isHidden = true
    errorLabel.isUserInteractionEnabled = false
    if let name = tile.name {
      let label = UILabel()
      label.text = name
      label.font = .systemFont(ofSize: 12, weight: .semibold)
      label.textColor = .label
      label.textAlignment = .center
      label.lineBreakMode = .byTruncatingTail
      label.isUserInteractionEnabled = false
      addSubview(label)
      nameLabel = label
      picture.autoresizingMask = []
      accessibilityLabel = "\(MediaText.text(.live)), \(name)"
    }
    if tile.kind == .review || tile.name != nil {
      // "Not available" and "Retry" both fit above the badge or the name, in every language.
      errorLabel.adjustsFontSizeToFitWidth = true
      errorLabel.minimumScaleFactor = 0.7
    }
    addSubview(errorLabel)
    spinner.hidesWhenStopped = true
    spinner.isUserInteractionEnabled = false
    addSubview(spinner)
    addTarget(self, action: #selector(tapped), for: .touchUpInside)
    isAccessibilityElement = true
    accessibilityTraits = .button
  }

  required init?(coder: NSCoder) { fatalError("not used") }

  override func layoutSubviews() {
    super.layoutSubviews()
    spinner.center = CGPoint(x: bounds.midX, y: bounds.midY)
    errorLabel.frame = bounds.insetBy(dx: 4, dy: 4)
    let size = badge.sizeThatFits(CGSize(width: bounds.width, height: 16))
    badge.frame = CGRect(x: 4, y: bounds.height - 18, width: size.width + 8, height: 14)
    if tile.kind == .review { errorLabel.frame = CGRect(x: 4, y: 4, width: bounds.width - 8, height: badge.frame.minY - 6) }
    if let nameLabel {
      let height = ceil(nameLabel.font.lineHeight)
      nameLabel.frame = CGRect(x: 4, y: bounds.height - height - 5, width: bounds.width - 8, height: height)
      let above = CGRect(x: 4, y: 4, width: bounds.width - 8, height: nameLabel.frame.minY - 5)
      picture.frame = above
      spinner.center = CGPoint(x: above.midX, y: above.midY)
      errorLabel.frame = above
    }
  }

  func setPicture(_ image: UIImage?) {
    guard tile.kind != .live, tile.kind != .audio else { return }
    picture.contentMode = .scaleAspectFill
    picture.image = image
  }

  func setState(_ state: MediaStrip.TileState) {
    failed = state == .failed
    if state == .loading { spinner.startAnimating() } else { spinner.stopAnimating() }
    switch state {
    case .failed: errorLabel.text = "\(MediaText.text(.unavailable))\n\(MediaText.text(.retry))"
    case .gone: errorLabel.text = MediaText.text(.gone)
    case .denied: errorLabel.text = ReviewText.text(.notAllowed)
    case .idle, .loading, .ready: errorLabel.text = nil
    }
    errorLabel.isHidden = errorLabel.text == nil
    // On a live tile the text takes the symbol's place: one over the other cannot be read.
    picture.alpha = errorLabel.isHidden ? 1 : tile.kind == .live ? 0 : 0.3
    accessibilityValue = errorLabel.text
  }

  func setSelected(_ selected: Bool) {
    layer.borderColor = (selected ? UIColor.tintColor : UIColor.clear).cgColor
    accessibilityTraits = selected ? [.button, .selected] : .button
  }

  @objc private func tapped() { onTap?(tile.id, failed) }
}
