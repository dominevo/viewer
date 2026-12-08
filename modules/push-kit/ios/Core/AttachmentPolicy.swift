import Foundation

/// What the extension is willing to download and how it names the file. The
/// caps are well below Apple's attachment limits: an extension lives in a few
/// tens of MB and about 30 seconds.
public enum AttachmentPolicy {
  public static let imageCap = 8 * 1024 * 1024
  public static let videoCap = 20 * 1024 * 1024
  public static let audioCap = 4 * 1024 * 1024
  public static let avatarCap = 512 * 1024

  /// nil: not an attachment kind (an ICON is a sender avatar, not a picture).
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
    case image, gif, video, audio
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
