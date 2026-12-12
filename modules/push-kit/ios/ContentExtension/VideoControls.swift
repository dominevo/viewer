import AVFoundation
import UIKit

/// The controls under a clip: play / pause, a scrub slider, the time and mute. Drawn over the black stage, so
/// the glyphs are white and the bar is a translucent scrim (the same treatment as the stage's notice).
final class VideoControls: UIView {
  private let player: AVPlayer
  private let playButton = UIButton(type: .system)
  private let muteButton = UIButton(type: .system)
  private let slider = UISlider()
  private let timeLabel = UILabel()
  private var timeObserver: Any?
  private var statusObservation: NSKeyValueObservation?
  private var scrubbing = false

  /// `true` when playback starts, `false` when it pauses or ends.
  var onPlaybackChange: ((Bool) -> Void)?

  init(player: AVPlayer) {
    self.player = player
    super.init(frame: .zero)
    backgroundColor = UIColor.black.withAlphaComponent(0.55)
    configure(playButton, symbol: "play.fill", action: #selector(togglePlay))
    configure(muteButton, symbol: "speaker.wave.2.fill", action: #selector(toggleMute))
    slider.minimumTrackTintColor = .white
    slider.maximumTrackTintColor = UIColor.white.withAlphaComponent(0.3)
    slider.addTarget(self, action: #selector(scrubBegan), for: .touchDown)
    slider.addTarget(self, action: #selector(scrubChanged), for: .valueChanged)
    slider.addTarget(self, action: #selector(scrubEnded), for: [.touchUpInside, .touchUpOutside, .touchCancel])
    timeLabel.font = .monospacedDigitSystemFont(ofSize: 11, weight: .regular)
    timeLabel.textColor = .white
    timeLabel.setContentHuggingPriority(.required, for: .horizontal)
    timeLabel.setContentCompressionResistancePriority(.required, for: .horizontal)
    let row = UIStackView(arrangedSubviews: [playButton, slider, timeLabel, muteButton])
    row.axis = .horizontal
    row.alignment = .center
    row.spacing = 8
    row.isLayoutMarginsRelativeArrangement = true
    row.layoutMargins = UIEdgeInsets(top: 0, left: 8, bottom: 0, right: 8)
    row.translatesAutoresizingMaskIntoConstraints = false
    addSubview(row)
    NSLayoutConstraint.activate([
      row.leadingAnchor.constraint(equalTo: leadingAnchor), row.trailingAnchor.constraint(equalTo: trailingAnchor),
      row.topAnchor.constraint(equalTo: topAnchor), row.bottomAnchor.constraint(equalTo: bottomAnchor),
    ])
    timeObserver = player.addPeriodicTimeObserver(
      forInterval: CMTime(seconds: 0.25, preferredTimescale: 600), queue: .main
    ) { [weak self] _ in self?.refreshTime() }
    statusObservation = player.observe(\.timeControlStatus, options: [.initial, .new]) { [weak self] player, _ in
      DispatchQueue.main.async { self?.playbackChanged(playing: player.timeControlStatus != .paused) }
    }
    refreshTime()
  }

  required init?(coder: NSCoder) { fatalError("not used") }

  deinit { detach() }

  /// Stops observing the player; called before the player is released.
  func detach() {
    if let observer = timeObserver { player.removeTimeObserver(observer) }
    timeObserver = nil
    statusObservation?.invalidate()
    statusObservation = nil
  }

  private func configure(_ button: UIButton, symbol: String, action: Selector) {
    button.setImage(UIImage(systemName: symbol), for: .normal)
    button.tintColor = .white
    button.addTarget(self, action: action, for: .touchUpInside)
    button.widthAnchor.constraint(equalToConstant: 32).isActive = true
    button.heightAnchor.constraint(equalToConstant: 44).isActive = true
  }

  private func playbackChanged(playing: Bool) {
    playButton.setImage(UIImage(systemName: playing ? "pause.fill" : "play.fill"), for: .normal)
    onPlaybackChange?(playing)
  }

  private func refreshTime() {
    let total = player.currentItem?.duration.seconds ?? 0
    let duration = total.isFinite && total > 0 ? total : 0
    let current = max(player.currentTime().seconds, 0)
    if !scrubbing {
      slider.maximumValue = Float(max(duration, 0.01))
      slider.value = Float(min(current, duration))
    }
    timeLabel.text = "\(Self.format(scrubbing ? Double(slider.value) : current)) / \(Self.format(duration))"
  }

  static func format(_ seconds: Double) -> String {
    let whole = Int(seconds.isFinite ? max(seconds, 0) : 0)
    return String(format: "%d:%02d", whole / 60, whole % 60)
  }

  @objc private func togglePlay() {
    if player.timeControlStatus == .paused { player.play() } else { player.pause() }
  }

  @objc private func toggleMute() {
    player.isMuted.toggle()
    muteButton.setImage(UIImage(systemName: player.isMuted ? "speaker.slash.fill" : "speaker.wave.2.fill"), for: .normal)
  }

  @objc private func scrubBegan() { scrubbing = true }

  @objc private func scrubChanged() {
    player.seek(to: CMTime(seconds: Double(slider.value), preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero)
    refreshTime()
  }

  @objc private func scrubEnded() {
    scrubbing = false
    refreshTime()
  }
}
