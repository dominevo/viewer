import UIKit

/// What one chip shows now.
struct RenderedChip: Equatable {
  let key: String
  let title: String
  let subtitle: String?
  let enabled: Bool
  /// Waiting for its second tap.
  let armed: Bool
  let busy: Bool
}

/// The row of control chips under the tile strip: the camera's linked actions and devices. System colours only.
/// When the token is gone the chips stay but grey, and an "Open in app" chip is the way on.
final class ControlChipRow: UIView {
  static let height: CGFloat = 52

  var onTap: ((String) -> Void)?
  var onOpenApp: (() -> Void)?

  private let scroll = UIScrollView()
  private let row = UIStackView()
  private let messageLabel = UILabel()

  override init(frame: CGRect) {
    super.init(frame: frame)
    messageLabel.font = .systemFont(ofSize: 12)
    messageLabel.textColor = .secondaryLabel
    messageLabel.numberOfLines = 1
    messageLabel.isHidden = true

    scroll.showsHorizontalScrollIndicator = false
    row.axis = .horizontal
    row.spacing = 8
    row.isLayoutMarginsRelativeArrangement = true
    row.layoutMargins = UIEdgeInsets(top: 4, left: 12, bottom: 4, right: 12)
    row.translatesAutoresizingMaskIntoConstraints = false
    scroll.addSubview(row)
    NSLayoutConstraint.activate([
      row.leadingAnchor.constraint(equalTo: scroll.contentLayoutGuide.leadingAnchor),
      row.trailingAnchor.constraint(equalTo: scroll.contentLayoutGuide.trailingAnchor),
      row.topAnchor.constraint(equalTo: scroll.contentLayoutGuide.topAnchor),
      row.bottomAnchor.constraint(equalTo: scroll.contentLayoutGuide.bottomAnchor),
      row.heightAnchor.constraint(equalTo: scroll.frameLayoutGuide.heightAnchor),
    ])

    let column = UIStackView(arrangedSubviews: [scroll, messageLabel])
    column.axis = .vertical
    column.spacing = 2
    column.translatesAutoresizingMaskIntoConstraints = false
    addSubview(column)
    NSLayoutConstraint.activate([
      column.topAnchor.constraint(equalTo: topAnchor),
      column.bottomAnchor.constraint(equalTo: bottomAnchor),
      column.leadingAnchor.constraint(equalTo: leadingAnchor),
      column.trailingAnchor.constraint(equalTo: trailingAnchor),
      scroll.heightAnchor.constraint(equalToConstant: ControlChipRow.height),
    ])
    messageLabel.setContentHuggingPriority(.required, for: .vertical)
  }

  required init?(coder: NSCoder) { fatalError("not used") }

  /// A short line under the chips (a refusal); nil clears it.
  func setMessage(_ text: String?) {
    messageLabel.text = text.map { "  " + $0 }
    messageLabel.isHidden = text == nil
  }

  /// `openApp`: the "Open in app" chip is appended (the token is not usable).
  func render(_ chips: [RenderedChip], openAppTitle: String?) {
    row.arrangedSubviews.forEach { $0.removeFromSuperview() }
    for chip in chips { row.addArrangedSubview(button(for: chip)) }
    if let title = openAppTitle {
      let open = RenderedChip(key: "open-app", title: title, subtitle: nil, enabled: true, armed: false, busy: false)
      row.addArrangedSubview(button(for: open))
    }
  }

  private func button(for chip: RenderedChip) -> UIButton {
    var config: UIButton.Configuration = chip.armed ? .filled() : .tinted()
    config.title = chip.title
    config.subtitle = chip.subtitle
    config.cornerStyle = .capsule
    config.titleLineBreakMode = .byTruncatingTail
    config.contentInsets = NSDirectionalEdgeInsets(top: 6, leading: 12, bottom: 6, trailing: 12)
    config.baseBackgroundColor = chip.armed ? .systemOrange : nil
    config.showsActivityIndicator = chip.busy
    let button = UIButton(configuration: config)
    button.isEnabled = chip.enabled && !chip.busy
    let key = chip.key
    button.addAction(
      UIAction { [weak self] _ in
        if key == "open-app" { self?.onOpenApp?() } else { self?.onTap?(key) }
      }, for: .touchUpInside)
    button.widthAnchor.constraint(lessThanOrEqualToConstant: 220).isActive = true
    return button
  }
}
