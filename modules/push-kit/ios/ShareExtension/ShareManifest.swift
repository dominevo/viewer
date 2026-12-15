import Foundation

/// One shared file as the app reads it back (`src/share/share-manifest.ts` parses the same shape).
struct ShareManifestEntry: Codable, Equatable {
  /// Name of the copy inside the inbox folder.
  let file: String
  /// The name the sender gave it.
  let name: String
  let size: Int64?
  let mimeType: String?
}

struct ShareManifest: Codable, Equatable {
  let files: [ShareManifestEntry]

  func encoded() throws -> Data {
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.sortedKeys]
    return try encoder.encode(self)
  }
}

enum ShareInbox {
  static let folder = "shared-inbox"
  static let manifestFile = "manifest.json"

  /// `<container>/shared-inbox/<id>/`.
  static func directory(container: URL, id: String) -> URL {
    container.appendingPathComponent(folder, isDirectory: true).appendingPathComponent(id, isDirectory: true)
  }

  /// The name a copy gets inside the inbox: its position plus the original extension, so two files named alike
  /// never collide and no sender-chosen name becomes a path.
  static func storedName(index: Int, original: String) -> String {
    let ext = (original as NSString).pathExtension.filter { $0.isLetter || $0.isNumber }
    return ext.isEmpty ? String(index) : "\(index).\(ext)"
  }

  /// The link that opens the app on the share sheet.
  static func openURL(scheme: String, inboxId: String) -> URL? {
    var components = URLComponents()
    components.scheme = scheme
    components.host = "share"
    components.queryItems = [URLQueryItem(name: "inbox", value: inboxId)]
    return components.url
  }
}
