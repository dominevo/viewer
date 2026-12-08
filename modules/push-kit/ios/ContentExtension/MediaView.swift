import AVFoundation
import ImageIO
import UIKit

/// The picture, GIF, video or audio the service extension saved with the
/// notification. Same look as the original: a black stage, the media fitted
/// inside it, system play/pause overlay supplied by the extension context.
final class MediaView: UIView {
  /// Frames kept of an animated GIF and the longest side they are decoded at.
  private static let maxGifFrames = 90
  private static let maxPixels = 1024

  private let imageView = UIImageView()
  private var player: AVPlayer?
  private var playerLayer: AVPlayerLayer?
  private var endObserver: NSObjectProtocol?
  private(set) var kind: AttachmentPolicy.MediaKind?

  /// Called with `true` when playback starts and `false` when it ends or pauses.
  var onPlaybackChange: ((Bool) -> Void)?

  var isPlayable: Bool { kind == .video || kind == .audio }

  override init(frame: CGRect) {
    super.init(frame: frame)
    backgroundColor = .black
    clipsToBounds = true
    imageView.contentMode = .scaleAspectFit
    imageView.frame = bounds
    imageView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    addSubview(imageView)
  }

  required init?(coder: NSCoder) { fatalError("not used") }

  deinit { reset() }

  /// Height for the media at the given width: the picture's own ratio, never
  /// taller than the content a notification can reasonably show.
  func preferredHeight(forWidth width: CGFloat) -> CGFloat {
    switch kind {
    case .image, .gif:
      guard let size = imageView.image?.size, size.width > 0 else { return 200 }
      return min(max(width * size.height / size.width, 120), 360)
    case .video: return min(width * 9 / 16, 360)
    case .audio: return 96
    case nil: return 0
    }
  }

  func show(fileURL: URL, kind: AttachmentPolicy.MediaKind) {
    reset()
    self.kind = kind
    switch kind {
    case .image:
      imageView.image = MediaView.downsampled(fileURL)
    case .gif:
      imageView.image = MediaView.animated(fileURL)
    case .video:
      attachPlayer(fileURL)
      let layer = AVPlayerLayer(player: player)
      layer.videoGravity = .resizeAspect
      layer.frame = bounds
      self.layer.addSublayer(layer)
      playerLayer = layer
    case .audio:
      attachPlayer(fileURL)
      imageView.image = UIImage(systemName: "waveform")?.withTintColor(.white, renderingMode: .alwaysOriginal)
      imageView.contentMode = .center
    }
  }

  func play() {
    player?.play()
    onPlaybackChange?(true)
  }

  func pause() {
    player?.pause()
    onPlaybackChange?(false)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    playerLayer?.frame = bounds
  }

  private func attachPlayer(_ url: URL) {
    let item = AVPlayerItem(url: url)
    let player = AVPlayer(playerItem: item)
    self.player = player
    endObserver = NotificationCenter.default.addObserver(
      forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main
    ) { [weak self] _ in
      self?.player?.seek(to: .zero)
      self?.onPlaybackChange?(false)
    }
  }

  private func reset() {
    player?.pause()
    player = nil
    playerLayer?.removeFromSuperlayer()
    playerLayer = nil
    if let observer = endObserver { NotificationCenter.default.removeObserver(observer) }
    endObserver = nil
    imageView.image = nil
    imageView.contentMode = .scaleAspectFit
    kind = nil
  }

  // MARK: decoding — thumbnails, never the full bitmap (the extension has little memory)

  private static func downsampled(_ url: URL) -> UIImage? {
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
    return thumbnail(source, index: 0).map { UIImage(cgImage: $0) }
  }

  private static func animated(_ url: URL) -> UIImage? {
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
    let count = min(CGImageSourceGetCount(source), maxGifFrames)
    guard count > 1 else { return downsampled(url) }
    var frames: [UIImage] = []
    var duration: TimeInterval = 0
    for index in 0..<count {
      guard let frame = thumbnail(source, index: index) else { continue }
      frames.append(UIImage(cgImage: frame))
      let properties = CGImageSourceCopyPropertiesAtIndex(source, index, nil) as? [CFString: Any]
      let gif = properties?[kCGImagePropertyGIFDictionary] as? [CFString: Any]
      let delay = (gif?[kCGImagePropertyGIFUnclampedDelayTime] as? Double) ?? (gif?[kCGImagePropertyGIFDelayTime] as? Double)
      duration += max(delay ?? 0.1, 0.02)
    }
    return UIImage.animatedImage(with: frames, duration: duration)
  }

  private static func thumbnail(_ source: CGImageSource, index: Int) -> CGImage? {
    CGImageSourceCreateThumbnailAtIndex(
      source, index,
      [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: maxPixels,
      ] as CFDictionary)
  }
}
