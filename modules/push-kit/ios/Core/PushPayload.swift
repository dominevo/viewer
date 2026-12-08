import Foundation

public struct PushAttachment: Equatable {
  public let mediaType: String
  public let url: String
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
  public let bucketId: String?
  public let messageId: String?
  public let deliveryType: Int?
  public let bucketIconURL: String?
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

  /// `decrypt` receives the sealed string and returns the plaintext JSON bytes.
  /// A payload with a sealed part that cannot be opened throws: the caller
  /// decides what to show, this never hands back a half-filled payload.
  public static func parse(
    userInfo: [AnyHashable: Any], decrypt: (String) throws -> Data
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

    let parsedActions = actionDictionaries.compactMap { ActionModel(raw: $0, notificationId: notificationId) }
    let tap = (sensitive["tap"] as? [String: Any]) ?? (sensitive["tp"] as? [String: Any])
    return PushPayload(
      notificationId: notificationId,
      bucketId: normalizeUUID(string(root, "bid", "b")),
      messageId: normalizeUUID(string(root, "mid", "m")),
      deliveryType: ((root["dty"] ?? root["y"]) as? NSNumber)?.intValue,
      bucketIconURL: string(root, "bi"),
      skipSendMessageIntent: (root["skipSendMessageIntent"] as? Bool) ?? false,
      selfDownload: (root["selfDownload"] as? Bool) ?? false,
      wasEncrypted: wasEncrypted,
      threadId: ((root["aps"] as? [String: Any])?["thread-id"] as? String).flatMap { $0.isEmpty ? nil : $0 },
      title: string(sensitive, "tit"),
      body: string(sensitive, "bdy"),
      subtitle: string(sensitive, "stl"),
      attachments: attachments(sensitive["att"]),
      tapAction: tap.flatMap { ActionModel(raw: $0, notificationId: notificationId) },
      actions: parsedActions,
      tags: (sensitive["tg"] as? [String]) ?? [],
      droppedActionCount: actionDictionaries.count - parsedActions.count)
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

  /// `"IMAGE:https://..."`: split at the FIRST colon only; the URL has more.
  private static func attachments(_ raw: Any?) -> [PushAttachment] {
    guard let items = raw as? [String] else { return [] }
    return items.compactMap { item in
      guard let colon = item.firstIndex(of: ":") else { return nil }
      let mediaType = String(item[item.startIndex..<colon]).uppercased()
      let url = String(item[item.index(after: colon)...])
      guard !mediaType.isEmpty, !url.isEmpty else { return nil }
      return PushAttachment(mediaType: mediaType, url: url)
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
  /// Remote icon to cache as the avatar; http(s) only.
  public let avatarURL: URL?
  /// One conversation per sender, so notifications of a bucket stack together.
  public let conversationId: String
  /// Subtitle (when any) above the body, as the message text of the intent.
  public let messageText: String
}

extension PushPayload {
  /// nil means "deliver as a plain notification": the sender asked to skip the
  /// style, the content is a self-download stub, or there is no sender
  /// identity (no bucket id, no thread id) or no name to show.
  public func senderDescriptor() -> SenderDescriptor? {
    guard !skipSendMessageIntent, !selfDownload else { return nil }
    guard let senderId = bucketId ?? threadId, let name = title, !name.isEmpty else { return nil }
    var text = body ?? ""
    if let subtitle = subtitle, !subtitle.isEmpty { text = text.isEmpty ? subtitle : "\(subtitle)\n\(text)" }
    var avatar: URL?
    if let raw = bucketIconURL, let url = URL(string: raw), ["http", "https"].contains(url.scheme?.lowercased() ?? ""),
      url.host?.isEmpty == false
    {
      avatar = url
    }
    return SenderDescriptor(
      senderId: senderId, displayName: name, avatarURL: avatar, conversationId: senderId, messageText: text)
  }
}
