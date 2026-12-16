import Foundation

/// What the extension is willing to download and how it names the file. The
/// caps are well below Apple's attachment limits: an extension lives in a few
/// tens of MB and about 30 seconds.
public enum AttachmentPolicy {
  public static let imageCap = 8 * 1024 * 1024
  public static let videoCap = 20 * 1024 * 1024
  public static let audioCap = 4 * 1024 * 1024
  public static let avatarCap = 512 * 1024

  /// The media type of a live view: the attachment is a web page URL, never bytes.
  public static let liveMediaType = "LIVE"

  /// nil: not a downloadable attachment kind (an ICON is a sender avatar, not a
  /// picture; a LIVE attachment is a URL the content extension loads, so it has
  /// no byte cap and is never downloaded).
  public static func byteCap(mediaType: String) -> Int? {
    switch mediaType.uppercased() {
    case "IMAGE", "GIF": return imageCap
    case "VIDEO": return videoCap
    case "AUDIO": return audioCap
    default: return nil
    }
  }

  /// Only web URLs; anything else (file://, data:) is refused before a request.
  public static func isDownloadable(_ url: URL) -> Bool {
    guard let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https" else { return false }
    return url.host?.isEmpty == false
  }

  /// The page a LIVE attachment points at. https only: the page carries a live
  /// camera feed, so a cleartext or non-web scheme is refused.
  public static func liveURL(_ raw: String) -> URL? {
    guard let url = URL(string: raw), url.scheme?.lowercased() == "https", url.host?.isEmpty == false else {
      return nil
    }
    return url
  }

  /// Same scheme, host and port: the only navigations the live web view follows.
  public static func isSameOrigin(_ candidate: URL, as origin: URL) -> Bool {
    func key(_ url: URL) -> [String?] {
      let scheme = url.scheme?.lowercased()
      return [scheme, url.host?.lowercased(), String(url.port ?? (scheme == "https" ? 443 : 80))]
    }
    return key(candidate) == key(origin)
  }

  private static let allowedExtensions: [String: Set<String>] = [
    "IMAGE": ["jpg", "jpeg", "png", "gif", "heic"],
    "GIF": ["gif"],
    "VIDEO": ["mp4", "mov", "m4v"],
    "AUDIO": ["mp3", "m4a", "wav", "aac", "caf"],
  ]
  private static let mimeExtensions: [String: String] = [
    "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "image/heic": "heic",
    "video/mp4": "mp4", "video/quicktime": "mov", "audio/mpeg": "mp3", "audio/mp4": "m4a",
    "audio/x-m4a": "m4a", "audio/wav": "wav", "audio/aac": "aac",
  ]
  private static let defaultExtension: [String: String] = [
    "IMAGE": "jpg", "GIF": "gif", "VIDEO": "mp4", "AUDIO": "m4a",
  ]

  /// The type decides what iOS can render, so the extension comes from a short
  /// allow-list: the URL path first, then the response MIME type, then the
  /// kind's default. Never a string taken from the URL as-is.
  public static func fileExtension(mediaType: String, urlPath: String, mimeType: String?) -> String? {
    let kind = mediaType.uppercased()
    guard let allowed = allowedExtensions[kind] else { return nil }
    let fromPath = (urlPath as NSString).pathExtension.lowercased()
    if allowed.contains(fromPath) { return fromPath }
    if let mime = mimeType?.split(separator: ";").first.map({ $0.trimmingCharacters(in: .whitespaces).lowercased() }),
      let fromMime = mimeExtensions[mime], allowed.contains(fromMime)
    {
      return fromMime
    }
    return defaultExtension[kind]
  }

  public enum MediaKind: Equatable {
    case image, gif, video, audio, live
  }

  /// What the content extension shows for the file the service extension saved.
  public static func mediaKind(fileExtension: String) -> MediaKind? {
    switch fileExtension.lowercased() {
    case "jpg", "jpeg", "png", "heic": return .image
    case "gif": return .gif
    case "mp4", "mov", "m4v": return .video
    case "mp3", "m4a", "wav", "aac", "caf": return .audio
    default: return nil
    }
  }
}

extension AttachmentPolicy {
  /// What the content extension shows for an attachment type that is not a file.
  public static func mediaKind(mediaType: String) -> MediaKind? {
    mediaType.uppercased() == liveMediaType ? .live : nil
  }
}

extension PushPayload {
  /// The first valid LIVE attachment URL, nil when there is none or none is acceptable.
  public var liveURL: URL? {
    attachments.lazy
      .filter { $0.mediaType == AttachmentPolicy.liveMediaType }
      .compactMap { AttachmentPolicy.liveURL($0.value) }
      .first
  }
}

/// The hand-over of a LIVE attachment between the two extensions. The payload
/// is sealed, so the service extension decides what goes into the clear
/// `userInfo` and the content extension reads it back through the same checks.
public enum LiveHandOver {
  /// The `userInfo` value to set, nil when the payload has no acceptable LIVE URL.
  public static func userInfoValue(for payload: PushPayload) -> String? {
    payload.liveURL?.absoluteString
  }

  /// The URL the content extension loads; anything not https is ignored again here.
  public static func url(fromUserInfo userInfo: [AnyHashable: Any]) -> URL? {
    (userInfo[PushKitUserInfo.liveURL] as? String).flatMap(AttachmentPolicy.liveURL)
  }
}
