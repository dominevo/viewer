import Foundation

public struct PushAttachment: Equatable {
  public let mediaType: String
  /// `artifact:<id>` for a media kind, a relative hub path (`live/<dlv>`) for a grant, a web page
  /// URL for `LIVE`.
  public let value: String
}

/// One entry of the sealed `media` list: the kind the hub declared and the size of the ORIGINAL bytes, nil when the
/// hub does not know it (never 0). The list follows `att` order with the live entries left out.
public struct PushMediaHint: Equatable {
  public let kind: String
  public let bytes: Int?

  public init(kind: String, bytes: Int?) {
    self.kind = kind
    self.bytes = bytes
  }
}

public enum PushPayloadError: Error, Equatable {
  case decryptionFailed
  case malformedEncryptedBlob
}

/// The notification content the extensions work from, whether the payload
/// arrived sealed or in the clear. Field names on the wire are short
/// (`tit`, `bdy`, ...); both the short and the long spelling are read.
public struct PushPayload: Equatable {
  public let notificationId: String?
  /// The bucket the sealed part names; a clear-root `bid` is never read.
  public let bucket: SealedBucket?
  public var bucketId: String? { bucket?.id }
  public let messageId: String?
  public let deliveryType: Int?
  public let skipSendMessageIntent: Bool
  public let selfDownload: Bool
  public let wasEncrypted: Bool
  /// `aps.thread-id`; the conversation key when no bucket id travels.
  public let threadId: String?

  public let title: String?
  public let body: String?
  public let subtitle: String?
  public let attachments: [PushAttachment]
  public let tapAction: ActionModel?
  /// Sealed actions first, then the ones that travel in the clear.
  public let actions: [ActionModel]
  public let tags: [String]
  /// Actions on the wire that did not parse (an unknown type); the extension
  /// logs the count so a button that never appears is not a silent loss.
  public let droppedActionCount: Int
  /// Absolute https base of the hub, no trailing slash: where a typed action is sent.
  public let hub: String?
  /// The per-notification capability (base64url) a typed action presents.
  public let capability: String?
  /// Present when the push was trimmed: the hub path (`push/delivery/<dlv>`) of the full payload.
  public let more: String?
  /// What the hub says about each media attachment (`media`), in `att` order, live left out. Empty when absent, which
  /// is also what a trimmed push or an older hub sends.
  public let mediaHints: [PushMediaHint]
  /// When the hub sent it (epoch ms) and for how long it stays worth acting on (seconds); nil when not sent.
  public let sentAtMs: Double?
  public let ttlSeconds: Double?
  /// The event kind the hub named, when it did.
  public let eventKind: String?
  /// Whether the camera was asleep; nil when the hub did not know (absent, never false).
  public let asleep: Bool?
  /// The device the notification is about, a positive integer; nil when absent, shed or malformed. It can be a lock or
  /// a sensor: only the device list says whether it is a camera.
  public let deviceId: Int?
  /// The catalog icon the sealed `open` object names for the header's open-in-app button (`OpenAppButton`); nil when
  /// `open` is absent or malformed, or names no icon.
  public let openIcon: String?
  /// Where the sealed `open` object sends a tap; nil when it is absent or malformed (the `tap` then decides).
  public let openDestination: OpenDestination?
  /// The sealed `review` value as sent (`review/<dlv>`), unchecked: `reviewPath` is the validated reading, and a value
  /// that is present but fails it is logged by the service extension.
  public let reviewValue: String?
  /// The sealed `content` value as sent (`content/<dlv>`), unchecked: `contentPath` is the validated reading.
  public let contentValue: String?
  /// The hub made the text out of the content it names (`rep: 1`): the opened notification draws the content and leaves the
  /// text out (`ContentHandOver`). False for the sender's own words, and for a hub that does not say.
  public let bodyRepeatsContent: Bool
  /// The names of the `live` list: entry i belongs to the i-th LIVE_GRANT of `attachments` (`liveCameras`). An entry with no
  /// usable name keeps its place as nil.
  public let liveNames: [String?]
  /// What the opened notification shows first (planning#1715); nil when nothing was chosen or the value is not known.
  public let opensOn: OpensOn?

  /// `decrypt` receives the sealed string and returns the plaintext JSON bytes.
  /// A payload with a sealed part that cannot be opened throws: the caller
  /// decides what to show, this never hands back a half-filled payload.
  public static func parse(
    userInfo: [AnyHashable: Any], language: String = ActionTitles.currentLanguage, decrypt: (String) throws -> Data
  ) throws -> PushPayload {
    let root = userInfo.reduce(into: [String: Any]()) { result, pair in
      if let key = pair.key as? String { result[key] = pair.value }
    }

    let notificationId = normalizeUUID(string(root, "nid", "n"))
    var sensitive = root
    var wasEncrypted = false
    var publicActions: [[String: Any]] = []

    if let sealed = string(root, "enc", "e") {
      let plaintext: Data
      do { plaintext = try decrypt(sealed) } catch { throw PushPayloadError.decryptionFailed }
      guard let blob = try? JSONSerialization.jsonObject(with: plaintext) as? [String: Any] else {
        throw PushPayloadError.malformedEncryptedBlob
      }
      sensitive = blob
      wasEncrypted = true
      publicActions = actionList(root)
    }

    var actionDictionaries = actionList(sensitive)
    if wasEncrypted { actionDictionaries += publicActions }

    let parsedActions = actionDictionaries.compactMap { ActionModel(raw: $0, notificationId: notificationId, language: language) }
    let tap = (sensitive["tap"] as? [String: Any]) ?? (sensitive["tp"] as? [String: Any])
    return PushPayload(
      notificationId: notificationId,
      bucket: bucket(sensitive),
      messageId: normalizeUUID(string(root, "mid", "m")),
      deliveryType: ((root["dty"] ?? root["y"]) as? NSNumber)?.intValue,
      skipSendMessageIntent: (root["skipSendMessageIntent"] as? Bool) ?? false,
      selfDownload: (root["selfDownload"] as? Bool) ?? false,
      wasEncrypted: wasEncrypted,
      threadId: ((root["aps"] as? [String: Any])?["thread-id"] as? String).flatMap { $0.isEmpty ? nil : $0 },
      title: string(sensitive, "tit"),
      body: string(sensitive, "bdy"),
      subtitle: string(sensitive, "stl"),
      attachments: attachments(sensitive["att"]),
      tapAction: tap.flatMap { ActionModel(raw: $0, notificationId: notificationId, language: language) },
      actions: parsedActions,
      tags: (sensitive["tg"] as? [String]) ?? [],
      droppedActionCount: actionDictionaries.count - parsedActions.count,
      hub: string(sensitive, "h"), capability: string(sensitive, "k"), more: string(sensitive, "more"),
      mediaHints: mediaHints(sensitive["media"]), sentAtMs: positive(sensitive["sentAt"]),
      ttlSeconds: positive(sensitive["ttl"]), eventKind: string(sensitive, "kind"), asleep: sensitive["asleep"] as? Bool,
      deviceId: deviceId(sensitive["deviceId"]), openIcon: OpenAppButton.icon(inPayload: sensitive["open"]),
      openDestination: OpenAppButton.destination(inPayload: sensitive["open"]), reviewValue: string(sensitive, "review") ?? string(sensitive, "reviewCount"),
      contentValue: string(sensitive, "content"), bodyRepeatsContent: (sensitive["rep"] as? NSNumber) == 1,
      liveNames: LiveCameras.names(sensitive["live"]), opensOn: OpensOn.of(sensitive["opensOn"]))
  }

  /// A whole number above zero, else nil: a string, a boolean, a fraction or 0 and below is "no device".
  private static func deviceId(_ raw: Any?) -> Int? {
    guard let number = raw as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
    let value = number.doubleValue
    guard value.isFinite, value == value.rounded(), value > 0 else { return nil }
    return Int(exactly: value)
  }

  /// A finite number above zero, else nil: a timestamp, a lifetime or a size of 0 or less is "not known".
  private static func positive(_ raw: Any?) -> Double? {
    guard let number = raw as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
    let value = number.doubleValue
    return value.isFinite && value > 0 ? value : nil
  }

  /// Entries that are not objects keep their slot (an empty kind, no size) so the index still lines up with `att`.
  private static func mediaHints(_ raw: Any?) -> [PushMediaHint] {
    guard let entries = raw as? [Any] else { return [] }
    return entries.map { entry in
      let object = entry as? [String: Any]
      return PushMediaHint(
        kind: ((object?["t"] as? String) ?? "").uppercased(), bytes: positive(object?["bytes"]).flatMap { Int(exactly: $0) })
    }
  }

  private static func bucket(_ sealed: [String: Any]) -> SealedBucket? {
    guard let id = normalizeUUID(string(sealed, "bid")) else { return nil }
    return SealedBucket(id: id, name: string(sealed, "bn"), icon: string(sealed, "bi"), color: string(sealed, "bc"))
  }

  private static func string(_ dictionary: [String: Any], _ keys: String...) -> String? {
    for key in keys {
      if let value = dictionary[key] as? String, !value.isEmpty { return value }
    }
    return nil
  }

  private static func actionList(_ dictionary: [String: Any]) -> [[String: Any]] {
    (dictionary["act"] as? [[String: Any]]) ?? (dictionary["a"] as? [[String: Any]]) ?? []
  }

  /// `"IMAGE:artifact:<id>"`: split at the FIRST colon only; a LIVE page URL has more.
  private static func attachments(_ raw: Any?) -> [PushAttachment] {
    guard let items = raw as? [String] else { return [] }
    return items.compactMap { item in
      guard let colon = item.firstIndex(of: ":") else { return nil }
      let mediaType = String(item[item.startIndex..<colon]).uppercased()
      let value = String(item[item.index(after: colon)...])
      guard !mediaType.isEmpty, !value.isEmpty else { return nil }
      return PushAttachment(mediaType: mediaType, value: value)
    }
  }

  /// A 32-hex id gets its hyphens back; anything else is left alone.
  static func normalizeUUID(_ value: String?) -> String? {
    guard let value = value else { return nil }
    guard value.count == 32, value.allSatisfy({ $0.isHexDigit }) else { return value }
    let chars = Array(value)
    func slice(_ from: Int, _ to: Int) -> String { String(chars[from..<to]) }
    return [slice(0, 8), slice(8, 12), slice(12, 16), slice(16, 20), slice(20, 32)].joined(separator: "-")
  }
}

/// Who a communication-style notification appears to come from. Pure data: the
/// Intents objects are built from it by the service extension.
public struct SenderDescriptor: Equatable {
  public let senderId: String
  public let displayName: String
  /// The bucket the notification is shown as; the extension draws its avatar. Nil: no avatar.
  public let bucket: BucketIdentity?
  /// One conversation per sender, so notifications of a bucket stack together.
  public let conversationId: String
  /// Subtitle and body, as the message text of the intent (the title is the sender's name).
  public let messageText: String
}

extension PushPayload {
  /// The banner's body once the push was opened. A notification without a body shows none: the neutral line the hub
  /// sends for a phone that cannot decrypt must not stay under the real title. It stays only when the push was trimmed
  /// and its full payload (`more`) was not fetched: then the missing body is unknown, not empty.
  public func bannerBody(neutral: String) -> String {
    if let body = body { return body }
    return more == nil ? "" : neutral
  }

  /// The link the default action opens: the sealed `open` when it can be built, else the `tap` navigation. Both the plain
  /// tap and the round button follow it, and so does every reader of `PushKitUserInfo.tapURL`.
  public func tapDestination(scheme: String) -> String? {
    if let openDestination, let link = OpenAppButton.link(for: openDestination, hub: hub, scheme: scheme) { return link }
    if let tap = tapAction, case .navigate(let destination) = tap.resolve(hasToken: false) { return destination }
    return nil
  }

  /// This payload with whatever it lacks filled from `other`: the hub base and capability, and the delivery facts
  /// (`media` hints, `sentAt`, `ttl`, `kind`, `asleep`). What this payload carries wins.
  func inheritingHubAccess(from other: PushPayload) -> PushPayload {
    let hubAccess = hub == nil && capability == nil && (other.hub != nil || other.capability != nil)
    return PushPayload(
      notificationId: notificationId, bucket: bucket, messageId: messageId, deliveryType: deliveryType,
      skipSendMessageIntent: skipSendMessageIntent, selfDownload: selfDownload, wasEncrypted: wasEncrypted,
      threadId: threadId, title: title, body: body, subtitle: subtitle, attachments: attachments,
      tapAction: tapAction, actions: actions, tags: tags, droppedActionCount: droppedActionCount,
      hub: hubAccess ? other.hub : hub, capability: hubAccess ? other.capability : capability, more: more,
      mediaHints: mediaHints.isEmpty ? other.mediaHints : mediaHints, sentAtMs: sentAtMs ?? other.sentAtMs,
      ttlSeconds: ttlSeconds ?? other.ttlSeconds, eventKind: eventKind ?? other.eventKind, asleep: asleep ?? other.asleep,
      deviceId: deviceId ?? other.deviceId, openIcon: openIcon ?? other.openIcon,
      openDestination: openDestination ?? other.openDestination, reviewValue: reviewValue ?? other.reviewValue,
      contentValue: contentValue ?? other.contentValue,
      bodyRepeatsContent: contentValue == nil ? other.bodyRepeatsContent : bodyRepeatsContent,
      // A name belongs to a place in the attachments of its own payload, so it is never taken from the other one.
      liveNames: liveNames, opensOn: opensOn ?? other.opensOn)
  }

  /// nil means "deliver as a plain notification": the sender asked to skip the
  /// style, the content is a self-download stub, or there is no sender
  /// identity (no bucket id) or no name to show. The notification's title is
  /// the bold name; the bucket only lends its icon as the avatar and names the
  /// sender when the push has no title.
  public func senderDescriptor(bucket resolved: BucketIdentity? = nil) -> SenderDescriptor? {
    guard !skipSendMessageIntent, !selfDownload else { return nil }
    // Only a bucket makes a sender: a push with no bucket id (a per-phone push) stays a plain notification.
    guard let senderId = bucketId else { return nil }
    let titled = title.flatMap { $0.isEmpty ? nil : $0 }
    guard let name = titled ?? resolved?.name, !name.isEmpty else { return nil }
    var lines: [String] = []
    for part in [subtitle, body] { if let part = part, !part.isEmpty { lines.append(part) } }
    return SenderDescriptor(
      senderId: senderId, displayName: name, bucket: resolved, conversationId: senderId,
      messageText: lines.joined(separator: "\n"))
  }

  /// The sender of the communication style, or nil for a plain notification (app icon, plain title). The style needs
  /// a bucket that RESOLVED to a face: with none (a group with no face sends no `bid`/`bn`/`bi`/`bc`, or a shrunk push
  /// whose full payload was not fetched) donating an intent would give the system a nameless avatar to fill with its own glyph.
  public func communicationSender(bucket resolved: BucketIdentity?) -> SenderDescriptor? {
    guard resolved != nil else { return nil }
    return senderDescriptor(bucket: resolved)
  }

  /// The bucket as it would be shown: the sealed fields, nothing else.
  public func bucketIdentity() -> BucketIdentity? { bucket?.resolve() }
}
