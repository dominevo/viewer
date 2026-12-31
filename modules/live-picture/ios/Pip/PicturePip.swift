#if os(iOS)
  import AVFoundation
  import AVKit

  public enum PipNews: Equatable {
    case started
    case stopped
    /// The system refused, or the device has none.
    case failed
    /// The person asked for the app back: show the page of this camera, then call `restored`.
    case restore
  }

  /// The system's picture in picture window on the display layer itself: the window shows the picture and nothing
  /// drawn over it. A live view has no length and cannot be paused, which is what the system is told.
  /// Made and called on the main thread.
  public final class PicturePip: NSObject, AVPictureInPictureControllerDelegate, AVPictureInPictureSampleBufferPlaybackDelegate {
    private var controller: AVPictureInPictureController?
    private let news: (PipNews) -> Void
    private var restored: ((Bool) -> Void)?

    public init(layer: AVSampleBufferDisplayLayer, news: @escaping (PipNews) -> Void) {
      self.news = news
      super.init()
      guard AVPictureInPictureController.isPictureInPictureSupported() else { return }
      let controller = AVPictureInPictureController(contentSource: .init(sampleBufferDisplayLayer: layer, playbackDelegate: self))
      controller.delegate = self
      // Leaving the app with a picture on keeps it, as the page's own video did.
      controller.canStartPictureInPictureAutomaticallyFromInline = true
      self.controller = controller
    }

    public var isActive: Bool { controller?.isPictureInPictureActive ?? false }

    public func start() {
      guard let controller, controller.isPictureInPicturePossible else { return news(.failed) }
      controller.startPictureInPicture()
    }

    public func stop() { controller?.stopPictureInPicture() }

    /// The page of the camera is on the screen again, or could not be shown.
    public func restored(_ isShown: Bool) {
      restored?(isShown)
      restored = nil
    }

    public func pictureInPictureControllerDidStartPictureInPicture(_ controller: AVPictureInPictureController) { news(.started) }

    public func pictureInPictureControllerDidStopPictureInPicture(_ controller: AVPictureInPictureController) { news(.stopped) }

    public func pictureInPictureController(_ controller: AVPictureInPictureController, failedToStartPictureInPictureWithError error: Error) {
      news(.failed)
    }

    public func pictureInPictureController(
      _ controller: AVPictureInPictureController, restoreUserInterfaceForPictureInPictureStopWithCompletionHandler completionHandler: @escaping (Bool) -> Void
    ) {
      restored?(false)
      restored = completionHandler
      news(.restore)
    }

    public func pictureInPictureController(_ controller: AVPictureInPictureController, setPlaying playing: Bool) {}

    public func pictureInPictureControllerTimeRangeForPlayback(_ controller: AVPictureInPictureController) -> CMTimeRange {
      CMTimeRange(start: .negativeInfinity, duration: .positiveInfinity)
    }

    public func pictureInPictureControllerIsPlaybackPaused(_ controller: AVPictureInPictureController) -> Bool { false }

    public func pictureInPictureController(_ controller: AVPictureInPictureController, didTransitionToRenderSize newRenderSize: CMVideoDimensions) {}

    public func pictureInPictureController(_ controller: AVPictureInPictureController, skipByInterval skipInterval: CMTime, completion completionHandler: @escaping () -> Void) {
      completionHandler()
    }
  }
#endif
