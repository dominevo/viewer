import UIKit

/// The row of tappable tiles under the main pane: live, the still, the GIF, the clip, the audio, other cameras' stills.
/// A GIF or clip tile shows the still as its poster with a kind badge; a tile whose file failed shows an error
/// and a retry action instead.
final class MediaStrip: UIScrollView {
  enum TileState: Equatable {
    /// Not fetched yet: a GIF, a clip or audio waits for its tile to be selected. The tile shows its poster, no spinner.
    case idle, loading, ready, failed
    /// The hub says the media is gone (404/410): the tile says so and a tap does not retry.
    case gone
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
    row.layoutMargins = UIEdgeInsets(top: 4, left: CGFloat(MediaStripMetrics.margin), bottom: 4, right: CGFloat(MediaStripMetrics.margin))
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

  /// The review tile in front of the others, which keep their pictures and states.
  func addReview(_ tile: MediaTile, picture: UIImage?) { insert(tile, at: 0, picture: picture) }

  /// One more tile at `index` of the row; the others keep their pictures and states.
  func insert(_ tile: MediaTile, at index: Int, picture: UIImage?) {
    guard tiles[tile.id] == nil else { return }
    let view = TileView(tile: tile)
    view.onTap = { [weak self] id, failed in
      if failed { self?.onRetry?(id) } else { self?.onSelect?(id) }
    }
    view.setPicture(picture)
    tiles[tile.id] = view
    row.insertArrangedSubview(view, at: min(max(index, 0), row.arrangedSubviews.count))
  }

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
    if tile.kind == .review {
      picture.contentMode = .scaleAspectFill
    }
    if tile.kind == .live || tile.kind == .audio {
      picture.image = UIImage(systemName: tile.kind == .live ? "dot.radiowaves.left.and.right" : "waveform")
      picture.contentMode = .center
      picture.tintColor = .label
    }
    badge.font = .systemFont(ofSize: 10, weight: .bold)
    badge.textColor = .white
    badge.backgroundColor = UIColor.black.withAlphaComponent(0.6)
    badge.textAlignment = .center
    badge.layer.cornerRadius = 3
    badge.clipsToBounds = true
    badge.isUserInteractionEnabled = false
    switch tile.kind {
    case .live: badge.text = MediaText.text(.live)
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
  }

  func setPicture(_ image: UIImage?) {
    guard tile.kind != .live, tile.kind != .audio else { return }
    picture.image = image
  }

  func setState(_ state: MediaStrip.TileState) {
    failed = state == .failed
    if state == .loading { spinner.startAnimating() } else { spinner.stopAnimating() }
    errorLabel.isHidden = state != .failed && state != .gone
    switch state {
    case .failed: errorLabel.text = "\(MediaText.text(.unavailable))\n\(MediaText.text(.retry))"
    case .gone: errorLabel.text = MediaText.text(.gone)
    default: errorLabel.text = nil
    }
    picture.alpha = state == .failed || state == .gone ? 0.3 : 1
  }

  func setSelected(_ selected: Bool) {
    layer.borderColor = (selected ? UIColor.tintColor : UIColor.clear).cgColor
    accessibilityTraits = selected ? [.button, .selected] : .button
  }

  @objc private func tapped() { onTap?(tile.id, failed) }
}
