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
  private var categoryId: String?
  private let contentLock = NSLock()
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
    if let best = bestAttempt {
      dropCategoryIfEmpty(best)
      deliver(best)
    }
    log.flush()
  }

  private func deliver(_ content: UNNotificationContent) {
    guard delivery.claim(), let handler = contentHandler else { return }
    // What iOS will bind a content extension to: the category as delivered, not as intended.
    let kinds = (content.userInfo[PushKitUserInfo.media] as? [[String: Any]])?.compactMap { $0["kind"] as? String }
    log.info(
      "delivering",
      [
        "category": content.categoryIdentifier.isEmpty ? "none" : content.categoryIdentifier,
        "attachments": content.attachments.count, "mediaKinds": (kinds ?? []).joined(separator: ","),
      ])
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
    let failureFlag = DecryptionFailureFlag(config: config)

    // `f` names the key the hub sealed for; a hub that predates it sends none, and every slot is tried.
    let fingerprint = request.content.userInfo["f"] as? String
    let candidates = loadCandidates(config: config, fingerprint: fingerprint)
    let hasSealedPart = Self.hasSealedPart(request.content.userInfo)
    var openedBy: PushSlot?
    var openedPlaintext: Data?

    if hasSealedPart && candidates.isEmpty {
      return fallback(content, reason: .missingKey, flag: failureFlag)
    }

    var payload: PushPayload
    do {
      payload = try PushPayload.parse(userInfo: request.content.userInfo) { sealed in
        let opened = try PushKeyResolver.decrypt(sealed, candidates: candidates)
        openedBy = opened.slot
        openedPlaintext = opened.data
        return opened.data
      }
    } catch {
      log.error("payload could not be opened", ["error": "\(error)"])
      return fallback(content, reason: .decryptFailed, flag: failureFlag)
    }
    // The slot that opened the push serves its attachments and buttons; an unsealed push belongs to the one `f` names.
    let slot = openedBy ?? candidates.first?.slot ?? .legacy
    content.userInfo[PushKitUserInfo.slot] = slot.id
    let registration = RegistrationStore(config: config, slot: slot)
    let token = (try? registration.accessToken()) ?? nil
    if let ticket = openedPlaintext.flatMap(FetchTicket.parse(sealedPlaintext:)) {
      payload = await expandSlim(
        payload, ticket: ticket, token: token, request: request, candidates: candidates, content: content)
    }
    log.info(LogRedaction.summary(of: payload))
    if payload.droppedActionCount > 0 {
      log.warning("actions with an unknown type were dropped", ["count": payload.droppedActionCount])
    }

    apply(payload, to: content)
    await registerButtons(payload, config: config, token: token, content: content)
    handOverLive(payload, to: content)
    handOverMedia(payload, to: content)
    await attachFirstMedia(payload, to: content)
    dropCategoryIfEmpty(content)

    let bucket = payload.bucketIdentity(cache: BucketCache(config: config))
    if payload.bucketId != nil, bucket == nil {
      log.info("bucket not resolved: no name in the push and none cached")
    }
    if let bucket = bucket { content.userInfo[PushKitUserInfo.bucket] = bucket.userInfoValue }
    guard let sender = payload.senderDescriptor(bucket: bucket) else { return content }
    let avatar = sender.bucket.flatMap { BucketAvatar.pngData(for: $0, store: BucketImageStore(config: config)) }
    return await CommunicationNotification.apply(to: content, sender: sender, avatar: avatar, log: log)
  }

  /// A slim push stands for a notification too big for the relay: the full one is fetched from the hub with the
  /// ticket. Any failure leaves the slim content on screen and says why; the app can still open the full one.
  private func expandSlim(
    _ slim: PushPayload, ticket: FetchTicket, token: String?, request: UNNotificationRequest,
    candidates: [PushKeyCandidate], content: UNMutableNotificationContent
  ) async -> PushPayload {
    switch await FullNotificationFetcher.live().fetch(ticket, token: token) {
    case .failure(let failure):
      log.warning("full notification not fetched; showing the slim one", ["reason": failure.reason])
      content.userInfo[PushKitUserInfo.slim] = true
      return slim
    case .success(let sealed):
      var info = request.content.userInfo
      info["enc"] = sealed
      info.removeValue(forKey: "e")
      do {
        let full = try PushPayload.parse(userInfo: info) { try PushKeyResolver.decrypt($0, candidates: candidates).data }
        log.info("full notification fetched", ["hosts": ticket.urls.count])
        return full
      } catch {
        log.warning("full notification could not be opened; showing the slim one", ["error": "\(error)"])
        content.userInfo[PushKitUserInfo.slim] = true
        return slim
      }
    }
  }

  private static func hasSealedPart(_ userInfo: [AnyHashable: Any]) -> Bool {
    ["enc", "e"].contains { (userInfo[$0] as? String)?.isEmpty == false }
  }

  /// The slot `f` names first, then the legacy slot, then every other slot: its current key, then the one a rotation
  /// replaced (a push sealed before the hub switched). A slot without a key is skipped.
  private func loadCandidates(config: PushKitConfig, fingerprint: String?) -> [PushKeyCandidate] {
    var candidates: [PushKeyCandidate] = []
    do {
      candidates = try PushKeyResolver(config: config).candidates(fingerprint: fingerprint)
    } catch {
      log.error("keychain read failed", ["error": "\(error)"])
    }
    #if DEBUG && targetEnvironment(simulator)
      if candidates.isEmpty, let fixture = DebugFixtureKey.read(appGroup: config.appGroup, log: log) {
        candidates.append(PushKeyCandidate(slot: .legacy, pems: [fixture]))
      }
    #endif
    return candidates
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
    let hasButtons = built.category != nil
    let center = UNUserNotificationCenter.current()
    let existing = await center.notificationCategories()
    let plan = CategoryRegistration.plan(
      built: built.category,
      neededWithoutButtons: ExtensionCategory.neededByPayload(payload, hasButtons: false),
      mediaCategoryId: config.mediaCategoryId, existingIds: Set(existing.map(\.identifier)))
    let chosen: String
    switch plan {
    case .skip: return
    case .reuseExisting(let id):
      chosen = id
      log.info("category reused", ["chosen": id, "registered": existing.map(\.identifier).sorted().joined(separator: ",")])
    case .register(let category):
      center.setNotificationCategories(CategoryMerge.merge(existing: existing, adding: category))
      chosen = category.identifier
      let registered = await center.notificationCategories().map(\.identifier).sorted()
      log.info("categories registered", ["chosen": chosen, "registered": registered.joined(separator: ",")])
    }
    categoryId = chosen
    content.categoryIdentifier = chosen
    if hasButtons { content.userInfo[PushKitUserInfo.buttons] = ActionCategoryBuilder.userInfoValue(for: built.buttons) }
  }

  private func commit(_ attachment: UNNotificationAttachment, to content: UNMutableNotificationContent) {
    contentLock.lock()
    defer { contentLock.unlock() }
    content.attachments = [attachment]
  }

  /// Takes the category back when nothing is left for the extension to show
  /// (the image did not download, time ran out before it did).
  private func dropCategoryIfEmpty(_ content: UNMutableNotificationContent) {
    // Under the lock the attachment is either committed or not yet: expiry cannot read it half-way.
    contentLock.lock()
    defer { contentLock.unlock() }
    guard let id = categoryId, content.categoryIdentifier == id else { return }
    let info = content.userInfo
    let keep = ExtensionCategory.needed(
      hasButtons: info[PushKitUserInfo.buttons] != nil, hasImage: !content.attachments.isEmpty,
      hasLive: info[PushKitUserInfo.liveURL] != nil, hasGrant: info[PushKitUserInfo.liveGrantURL] != nil,
      hasMedia: info[PushKitUserInfo.media] != nil)
    if !keep {
      content.categoryIdentifier = ""
      log.info("category dropped: nothing for the extension to show")
    }
  }

  // MARK: media

  /// A LIVE attachment is a page, not bytes: nothing is downloaded. The URL
  /// travels to the content extension in `userInfo`; any image stays the attachment.
  private func handOverLive(_ payload: PushPayload, to content: UNMutableNotificationContent) {
    // The grant is only handed over here, never exchanged: it is single-use.
    if let grant = LiveHandOver.grantUserInfoValue(for: payload) {
      content.userInfo[PushKitUserInfo.liveGrantURL] = grant
      log.info("live grant handed over, not exchanged", ["host": URL(string: grant)?.host ?? ""])
    } else if payload.attachments.contains(where: { $0.mediaType == LiveGrant.mediaType }) {
      log.warning("live grant refused: not an https URL")
    }
    let live = payload.attachments.filter { $0.mediaType == AttachmentPolicy.liveMediaType }
    guard !live.isEmpty else { return }
    guard let value = LiveHandOver.userInfoValue(for: payload) else {
      log.warning("live attachment refused: not an https URL", ["count": live.count])
      return
    }
    content.userInfo[PushKitUserInfo.liveURL] = value
    log.info("live attachment handed over, not downloaded", ["host": URL(string: value)?.host ?? ""])
  }

  /// The whole ordered media list goes to the content extension in the clear `userInfo` (the payload is sealed);
  /// it fetches the other items when the view opens. Only the first still is downloaded here, so the collapsed
  /// push stays fast.
  private func handOverMedia(_ payload: PushPayload, to content: UNMutableNotificationContent) {
    let parsed = MediaHandOver.parse(for: payload)
    MediaHandOver.log(parsed.drops, to: log)
    guard let value = MediaHandOver.userInfoValue(for: payload) else {
      if !parsed.drops.isEmpty { log.warning("media refused: no acceptable entry", ["dropped": parsed.drops.count]) }
      return
    }
    content.userInfo[PushKitUserInfo.media] = value
    log.info("media list handed over", ["count": value.count, "kinds": value.compactMap { $0["kind"] }.joined(separator: ",")])
  }

  /// The collapsed picture: the images first, then a GIF, then another capped item (never audio), each tried
  /// in turn until one attaches, within `AttachmentPlan.budget`.
  private func attachFirstMedia(_ payload: PushPayload, to content: UNMutableNotificationContent) async {
    let candidates = AttachmentPlan.candidates(from: payload.attachments)
    guard !candidates.isEmpty else { return }
    let outcome = await AttachmentPlan.firstAttachment(
      of: candidates,
      attempt: { candidate, timeout in try await self.fetchAttachment(candidate, timeout: timeout) },
      onFailure: { attempt, candidate, failure in
        log.warning(
          "attachment was not added",
          ["attempt": attempt, "of": candidates.count, "type": candidate.mediaType, "reason": failure.reason])
      })
    guard let outcome = outcome else { return }
    commit(outcome.value.attachment, to: content)
    log.info(
      "attachment added",
      ["attempt": outcome.attempt, "of": candidates.count, "type": outcome.candidate.mediaType,
        "ext": outcome.value.fileExtension])
  }

  private func fetchAttachment(_ candidate: AttachmentCandidate, timeout: TimeInterval) async throws
    -> FetchedAttachment
  {
    guard let url = URL(string: candidate.url) else { throw AttachmentFailure.invalidURL }
    let downloaded: Downloaded
    do {
      downloaded = try await Downloader(byteCap: candidate.byteCap, timeout: timeout).download(url)
    } catch let error as DownloadError {
      throw AttachmentFailure.download(error)
    }
    guard
      let fileExtension = AttachmentPolicy.fileExtension(
        mediaType: candidate.mediaType, urlPath: url.path, mimeType: downloaded.mimeType)
    else { throw AttachmentFailure.unsupportedType }
    let named = downloaded.fileURL.deletingLastPathComponent().appendingPathComponent("media.\(fileExtension)")
    do { try FileManager.default.moveItem(at: downloaded.fileURL, to: named) } catch {
      throw AttachmentFailure.fileMove("\(error)")
    }
    do {
      return FetchedAttachment(
        attachment: try UNNotificationAttachment(identifier: "media", url: named, options: nil),
        fileExtension: fileExtension)
    } catch { throw AttachmentFailure.attachmentInit("\(error)") }
  }
}

private struct FetchedAttachment {
  let attachment: UNNotificationAttachment
  let fileExtension: String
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
