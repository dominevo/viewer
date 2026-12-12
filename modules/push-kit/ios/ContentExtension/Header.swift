import UIKit

/// Title, subtitle and text of the expanded notification. The default content is hidden (Info.plist), so
/// everything shown is drawn here, in the system's own colours.
final class HeaderView: UIStackView {
  private let titleLabel = UILabel()
  private let subtitleLabel = UILabel()
  private let bodyLabel = UILabel()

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
    for label in [titleLabel, subtitleLabel, bodyLabel] {
      label.numberOfLines = 0
      addArrangedSubview(label)
    }
    axis = .vertical
    spacing = 2
    isLayoutMarginsRelativeArrangement = true
    layoutMargins = UIEdgeInsets(top: 8, left: 12, bottom: 8, right: 12)
    addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tapped)))
  }

  required init(coder: NSCoder) { fatalError("not used") }

  func apply(title: String, subtitle: String, body: String) {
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
