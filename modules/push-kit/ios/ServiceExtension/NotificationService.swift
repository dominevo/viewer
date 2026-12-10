import Foundation
import UserNotifications

/// The notification service extension: opens the sealed payload, rewrites the
/// visible content, fetches the first attachment, registers the buttons and,
/// when the sender allows it, gives the notification the communication style.
/// Every decision it takes is logged by shape (counts, reasons), never by content.
final class NotificationService: UNNotificationServiceExtension {
  private var contentHandler: ((UNNotificationContent) -> Void)?
  private var bestAttempt: UNMutableNotificationContent?
  private var work: Task<Void, Never>?
  private let delivery = SingleDelivery()
  private let log = PushKitLog(subsystem: Bundle.main.bundleIdentifier ?? "push-kit", source: "nse")

  override func didReceive(
    _ request: UNNotificationRequest, withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
  ) {
    self.contentHandler = contentHandler
    let content = (request.content.mutableCopy() as? UNMutableNotificationContent) ?? UNMutableNotificationContent()
    bestAttempt = content
    work = Task { [self] in
      let final = await process(request: request, content: content)
      deliver(final)
      // Lines logged after a late delivery (the extension already expired) still reach the disk.
      log.flush()
    }
  }

  override func serviceExtensionTimeWillExpire() {
    log.warning("extension time expired; delivering what is ready")
    work?.cancel()
    if let best = bestAttempt { deliver(best) }
    log.flush()
  }

  private func deliver(_ content: UNNotificationContent) {
    guard delivery.claim(), let handler = contentHandler else { return }
    // The process may be suspended the moment the handler runs: write the log first.
    log.flush()
    handler(content)
  }

  // MARK: pipeline

  private func process(request: UNNotificationRequest, content: UNMutableNotificationContent) async
    -> UNNotificationContent
  {
    let config: PushKitConfig
    do { config = try PushKitConfig.load() } catch {
      log.error("configuration is incomplete; delivering the payload as it came", ["error": "\(error)"])
      return content
    }
    let registration = RegistrationStore(config: config)
    let failureFlag = DecryptionFailureFlag(config: config)

    let privateKeyPems = loadPrivateKeys(registration: registration)
    let hasSealedPart = Self.hasSealedPart(request.content.userInfo)
    let decryptor = FallbackEnvelopeDecryptor(privateKeyPEMs: privateKeyPems)

    if hasSealedPart && decryptor.isEmpty {
      let reason: DecryptionFailureFlag.Reason = privateKeyPems.isEmpty ? .missingKey : .decryptFailed
      return fallback(content, reason: reason, flag: failureFlag)
    }

    let payload: PushPayload
    do {
      payload = try PushPayload.parse(userInfo: request.content.userInfo) { sealed in
        try decryptor.decrypt(sealed)
      }
    } catch {
      log.error("payload could not be opened", ["error": "\(error)"])
      return fallback(content, reason: .decryptFailed, flag: failureFlag)
    }
    log.info(LogRedaction.summary(of: payload))
    if payload.droppedActionCount > 0 {
      log.warning("actions with an unknown type were dropped", ["count": payload.droppedActionCount])
    }

    apply(payload, to: content)
    let token = (try? registration.accessToken()) ?? nil
    await registerButtons(payload, config: config, token: token, content: content)
    handOverLive(payload, to: content)
    await attachFirstMedia(payload, to: content)

    guard let sender = payload.senderDescriptor() else { return content }
    let avatar = await fetchAvatar(sender)
    return await CommunicationNotification.apply(to: content, sender: sender, avatar: avatar, log: log)
  }

  private static func hasSealedPart(_ userInfo: [AnyHashable: Any]) -> Bool {
    ["enc", "e"].contains { (userInfo[$0] as? String)?.isEmpty == false }
  }

  /// The current key first, then the one a rotation replaced (a push sealed
  /// before the hub switched). An absent key is skipped.
  private func loadPrivateKeys(registration: RegistrationStore) -> [String] {
    var pems: [String] = []
    do {
      if let pem = try registration.privateKeyPem() { pems.append(pem) }
      if let previous = try registration.previousPrivateKeyPem() { pems.append(previous) }
    } catch {
      log.error("keychain read failed", ["error": "\(error)"])
    }
    #if DEBUG && targetEnvironment(simulator)
      if pems.isEmpty, let fixture = DebugFixtureKey.read(appGroup: (try? PushKitConfig.load())?.appGroup, log: log) {
        pems.append(fixture)
      }
    #endif
    return pems
  }

  private func fallback(
    _ content: UNMutableNotificationContent, reason: DecryptionFailureFlag.Reason, flag: DecryptionFailureFlag?
  ) -> UNNotificationContent {
    log.error("showing the neutral text", ["reason": reason.rawValue])
    flag?.set(reason)
    let text = FallbackText.make()
    content.title = text.title
    content.body = text.body
    content.subtitle = ""
    return content
  }

  private func apply(_ payload: PushPayload, to content: UNMutableNotificationContent) {
    if let title = payload.title { content.title = title }
    if let body = payload.body { content.body = body }
    if let subtitle = payload.subtitle { content.subtitle = subtitle }
  }

  // MARK: buttons

  private func registerButtons(
    _ payload: PushPayload, config: PushKitConfig, token: String?, content: UNMutableNotificationContent
  ) async {
    let built = ActionCategoryBuilder.build(
      categoryId: config.categoryId, actions: payload.actions, hasToken: token != nil)
    for dropped in built.dropped {
      log.warning("an action was not shown", ["type": dropped.type.rawValue, "reason": dropped.reason])
    }
    if let tap = payload.tapAction, case .navigate(let destination) = tap.resolve(hasToken: false) {
      content.userInfo[PushKitUserInfo.tapURL] = destination
    }
    guard let category = built.category else { return }
    let center = UNUserNotificationCenter.current()
    let existing = await center.notificationCategories()
    center.setNotificationCategories(CategoryMerge.merge(existing: existing, adding: category))
    content.categoryIdentifier = category.identifier
    content.userInfo[PushKitUserInfo.buttons] = ActionCategoryBuilder.userInfoValue(for: built.buttons)
  }

  // MARK: media

  /// A LIVE attachment is a page, not bytes: nothing is downloaded. The URL
  /// travels to the content extension in `userInfo`; any image stays the attachment.
  private func handOverLive(_ payload: PushPayload, to content: UNMutableNotificationContent) {
    let live = payload.attachments.filter { $0.mediaType == AttachmentPolicy.liveMediaType }
    guard !live.isEmpty else { return }
    guard let value = LiveHandOver.userInfoValue(for: payload) else {
      log.warning("live attachment refused: not an https URL", ["count": live.count])
      return
    }
    content.userInfo[PushKitUserInfo.liveURL] = value
    log.info("live attachment handed over, not downloaded", ["host": URL(string: value)?.host ?? ""])
  }

  private func attachFirstMedia(_ payload: PushPayload, to content: UNMutableNotificationContent) async {
    guard
      let first = payload.attachments.first(where: { AttachmentPolicy.byteCap(mediaType: $0.mediaType) != nil })
    else { return }
    guard let url = URL(string: first.url), let cap = AttachmentPolicy.byteCap(mediaType: first.mediaType) else {
      log.warning("attachment URL is not valid", ["type": first.mediaType])
      return
    }
    do {
      let downloaded = try await Downloader(byteCap: cap).download(url)
      guard
        let fileExtension = AttachmentPolicy.fileExtension(
          mediaType: first.mediaType, urlPath: url.path, mimeType: downloaded.mimeType)
      else { return }
      let named = downloaded.fileURL.deletingLastPathComponent().appendingPathComponent("media.\(fileExtension)")
      try FileManager.default.moveItem(at: downloaded.fileURL, to: named)
      let attachment = try UNNotificationAttachment(identifier: "media", url: named, options: nil)
      content.attachments = [attachment]
    } catch {
      log.warning(
        "attachment was not added",
        ["type": first.mediaType, "host": url.host ?? "", "reason": "\(error)"])
    }
  }

  private func fetchAvatar(_ sender: SenderDescriptor) async -> Data? {
    guard let url = sender.avatarURL else { return nil }
    do {
      let downloaded = try await Downloader(byteCap: AttachmentPolicy.avatarCap).download(url)
      defer { try? FileManager.default.removeItem(at: downloaded.fileURL.deletingLastPathComponent()) }
      return try Data(contentsOf: downloaded.fileURL)
    } catch {
      log.warning("avatar was not loaded", ["host": url.host ?? "", "reason": "\(error)"])
      return nil
    }
  }
}

/// The handler may be called once. Expiry and completion race; the first wins.
final class SingleDelivery {
  private let lock = NSLock()
  private var used = false
  func claim() -> Bool {
    lock.lock()
    defer { lock.unlock() }
    if used { return false }
    used = true
    return true
  }
}

#if DEBUG && targetEnvironment(simulator)
  /// Simulator debug builds only: lets `simctl push` be tested without the app
  /// having registered. The file is written by the script in
  /// `modules/push-kit/scripts/`; this code is not compiled into a device or
  /// Release build.
  enum DebugFixtureKey {
    static func read(appGroup: String?, log: PushKitLog) -> String? {
      guard let appGroup = appGroup,
        let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup)
      else { return nil }
      let file = container.appendingPathComponent("pushkit-debug-private-key.json")
      guard let text = try? String(contentsOf: file, encoding: .utf8) else { return nil }
      log.warning("using the debug fixture key")
      return text
    }
  }
#endif
