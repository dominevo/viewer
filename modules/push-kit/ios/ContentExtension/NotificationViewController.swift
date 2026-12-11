import UIKit
import UserNotifications
import UserNotificationsUI

/// The expanded notification: title, subtitle and text above the media the
/// service extension saved, and the buttons of THIS notification. The default
/// content is hidden (Info.plist), so everything shown is drawn here. System
/// colours and the black media stage are the original's.
final class NotificationViewController: UIViewController, UNNotificationContentExtension {
  private let log = PushKitLog(subsystem: Bundle.main.bundleIdentifier ?? "push-kit", source: "nce")
  private lazy var executor: ActionExecutor? = {
    do { return ActionExecutor.live(config: try PushKitConfig.load(), log: log) } catch {
      log.error("configuration is incomplete; buttons do nothing", ["error": "\(error)"])
      return nil
    }
  }()

  private let stack = UIStackView()
  private let titleLabel = UILabel()
  private let subtitleLabel = UILabel()
  private let bodyLabel = UILabel()
  private let mediaView = MediaView()
  private var mediaHeight: NSLayoutConstraint?
  private var scopedURL: URL?
  private var pin = NotificationPin()
  private var grantGate = LiveGrantGate()

  override func viewDidDisappear(_ animated: Bool) {
    super.viewDidDisappear(animated)
    // After the dismiss animation (tearing down earlier collapses the layout mid-animation);
    // the live page keeps decoding video until then.
    mediaView.tearDown()
    log.flush()
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    titleLabel.font = .systemFont(ofSize: 16, weight: .semibold)
    titleLabel.textColor = .label
    for label in [subtitleLabel, bodyLabel] {
      label.font = .systemFont(ofSize: 12)
      label.textColor = .secondaryLabel
    }
    for label in [titleLabel, subtitleLabel, bodyLabel] { label.numberOfLines = 0 }

    let texts = UIStackView(arrangedSubviews: [titleLabel, subtitleLabel, bodyLabel])
    texts.axis = .vertical
    texts.spacing = 2
    texts.isLayoutMarginsRelativeArrangement = true
    texts.layoutMargins = UIEdgeInsets(top: 8, left: 12, bottom: 8, right: 12)
    texts.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(openApp)))

    mediaView.translatesAutoresizingMaskIntoConstraints = false
    mediaView.onStageCollapsed = { [weak self] in self?.view.setNeedsLayout() }
    mediaView.onPlaybackChange = { [weak self] playing in
      if playing { self?.extensionContext?.mediaPlayingStarted() } else { self?.extensionContext?.mediaPlayingPaused() }
    }
    mediaHeight = mediaView.heightAnchor.constraint(equalToConstant: 0)
    mediaHeight?.isActive = true

    stack.axis = .vertical
    stack.spacing = 8
    stack.addArrangedSubview(texts)
    stack.addArrangedSubview(mediaView)
    stack.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(stack)
    NSLayoutConstraint.activate([
      stack.topAnchor.constraint(equalTo: view.topAnchor),
      stack.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      stack.trailingAnchor.constraint(equalTo: view.trailingAnchor),
    ])
  }

  deinit {
    scopedURL?.stopAccessingSecurityScopedResource()
    mediaView.tearDown()
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    let width = view.bounds.width
    mediaHeight?.constant = mediaView.kind == nil ? 0 : mediaView.preferredHeight(forWidth: width)
    mediaView.isHidden = mediaView.kind == nil
    let fitted = stack.systemLayoutSizeFitting(
      CGSize(width: width, height: UIView.layoutFittingCompressedSize.height),
      withHorizontalFittingPriority: .required, verticalFittingPriority: .fittingSizeLevel)
    preferredContentSize = CGSize(width: width, height: fitted.height + 8)
  }

  // MARK: UNNotificationContentExtension

  func didReceive(_ notification: UNNotification) {
    // The extension may be torn down without a disappear callback: the log is written on the way out.
    defer { log.flush() }
    // iOS calls this again for every newer notification of the same thread while this one is
    // shown. The first stays: its buttons must act on it, not on whatever arrived since.
    guard pin.offer(identifier: notification.request.identifier, userInfo: notification.request.content.userInfo)
      != .ignoreNewer
    else {
      log.info("a newer notification of the thread was ignored", ["id": notification.request.identifier])
      return
    }
    let content = notification.request.content
    titleLabel.text = content.title
    subtitleLabel.text = content.subtitle
    subtitleLabel.isHidden = content.subtitle.isEmpty
    bodyLabel.text = content.body
    bodyLabel.isHidden = content.body.isEmpty
    ActionBar.apply(userInfo: content.userInfo, to: extensionContext)
    showMedia(of: content, id: notification.request.identifier)
    view.setNeedsLayout()
  }

  func didReceive(
    _ response: UNNotificationResponse,
    completionHandler completion: @escaping (UNNotificationContentExtensionResponseOption) -> Void
  ) {
    guard let executor = executor else { return completion(.dismiss) }
    // The system closes this extension the moment `completion` runs, so it
    // runs when the work is finished, never before.
    let source = pin.actionSource(
      responseIdentifier: response.notification.request.identifier,
      responseUserInfo: response.notification.request.content.userInfo)
    executor.respond(
      actionIdentifier: response.actionIdentifier, userInfo: source.userInfo,
      // What iOS delivers to the app for this response, so the app finds the action already handled.
      requestIdentifier: response.notification.request.identifier
    ) {
      outcome in
      DispatchQueue.main.async {
        completion(outcome.forwardsToApp ? .dismissAndForwardAction : .dismiss)
      }
    }
  }

  // MARK: media

  private func showMedia(of content: UNNotificationContent, id: String) {
    scopedURL?.stopAccessingSecurityScopedResource()
    scopedURL = nil
    var still: URL?
    var stillKind: AttachmentPolicy.MediaKind?
    if let attachment = content.attachments.first, attachment.url.startAccessingSecurityScopedResource() {
      scopedURL = attachment.url
      still = attachment.url
      stillKind = AttachmentPolicy.mediaKind(fileExtension: attachment.url.pathExtension)
      if stillKind == nil { log.warning("attachment type is not shown", ["ext": attachment.url.pathExtension]) }
    }
    let liveURL = LiveHandOver.url(fromUserInfo: content.userInfo)
    let grant = LiveHandOver.grantURL(fromUserInfo: content.userInfo)
    let stillImage = (stillKind == .image || stillKind == .gif) ? still : nil
    let exchange = grantGate.show(id: id, hasLiveURL: liveURL != nil, hasGrant: grant != nil)
    if let live = liveURL {
      // The still image underneath is only a picture; a video attachment is not used as one.
      mediaView.showLive(url: live, stillFileURL: stillImage) { [log] message in log.warning(message) }
      return
    }
    if let url = still, let kind = stillKind { mediaView.show(fileURL: url, kind: kind) }
    if exchange, let grant = grant { openLiveGrant(grant, id: id, stillFileURL: stillImage) }
  }

  /// The grant is single-use: one exchange per notification shown, started here
  /// (the user expanded it) and never in the service extension.
  private func openLiveGrant(_ grant: URL, id: String, stillFileURL: URL?) {
    LiveGrant.exchange(grant, transport: URLSessionLiveGrantTransport()) { [weak self] outcome in
      DispatchQueue.main.async {
        guard let self = self else { return }
        self.log.info(outcome.logLine)
        self.log.flush()
        // The user moved on to another notification: its view is not this one's.
        guard self.grantGate.isCurrent(id) else { return }
        if let live = outcome.liveURL {
          self.mediaView.showLive(url: live, stillFileURL: stillFileURL) { [log = self.log] in log.warning($0) }
          self.view.setNeedsLayout()
        } else if let failure = outcome.failure {
          let text = LiveGrant.message(for: failure)
          if self.mediaView.kind == nil {
            self.bodyLabel.text = [self.bodyLabel.text, text].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: "\n")
            self.bodyLabel.isHidden = false
          } else {
            self.mediaView.showNotice(text)
          }
          self.view.setNeedsLayout()
        }
      }
    }
  }

  @objc private func openApp() {
    extensionContext?.performNotificationDefaultAction()
  }

  // MARK: system play / pause overlay

  var mediaPlayPauseButtonType: UNNotificationContentExtensionMediaPlayPauseButtonType {
    mediaView.isPlayable ? .overlay : .none
  }

  var mediaPlayPauseButtonFrame: CGRect {
    mediaView.convert(mediaView.bounds, to: view)
  }

  var mediaPlayPauseButtonTintColor: UIColor { .white }

  func mediaPlay() { mediaView.play() }
  func mediaPause() { mediaView.pause() }
}
