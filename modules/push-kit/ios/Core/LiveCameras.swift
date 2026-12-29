import Foundation

/// One live camera of a push: its grant path and, when the push has two, the name its tile shows (planning#1249).
public struct LiveCamera: Equatable {
  public let path: String
  public let name: String?

  public init(path: String, name: String?) {
    self.path = path
    self.name = name
  }
}

/// How a camera's live view ended without a picture. It belongs to that camera's tile and to no other.
public enum LiveEnd: Equatable {
  /// 404 or 410: the delivery, or this camera in it, is gone.
  case gone
  /// The hub refused this person (403) or this phone (401).
  case denied
  /// Anything else: the network, a hub that could not mint, a page that did not load.
  case failed

  public var mayRetry: Bool { self == .failed }

  /// nil for an answer that has a live view.
  public init?(_ outcome: LiveGrant.Outcome) {
    guard let failure = outcome.failure else { return nil }
    switch outcome.refusal {
    case .credential?, .failed(403, _)?: self = .denied
    default: self = failure == .gone ? .gone : .failed
    }
  }
}

/// The live cameras of the notification on screen, the primary first, and what each tile knows on its own: its pass, its
/// camera, what it decided about its player, how it ended.
public struct LiveCameras {
  /// A push has at most two; anything past the second is ignored.
  public static let maximum = 2
  public static let maxNameLength = 60
  /// The tile of each camera, in the order of the push.
  public static let tileIDs = [MediaTileModel.liveTileID, MediaTileModel.secondLiveTileID]

  public let all: [LiveCamera]
  private var devices: [String: Int] = [:]
  private var uses: [String: LiveHlsUse] = [:]
  private var ends: [String: LiveEnd] = [:]

  /// `device`: the camera the hub said the notification is about, which is the primary.
  public init(_ all: [LiveCamera] = [], device: Int? = nil) {
    self.all = Array(all.prefix(Self.maximum))
    devices[MediaTileModel.liveTileID] = device
  }

  public var isPair: Bool { all.count == Self.maximum }

  public func path(of tile: String) -> String? {
    zip(Self.tileIDs, all).first { $0.0 == tile }?.1.path
  }

  /// The key a camera's pass is asked, kept and given up under. The primary's is the notification's own, as with one camera.
  public static func passID(notification: String, tile: String) -> String {
    tile == MediaTileModel.liveTileID ? notification : "\(notification).\(tile)"
  }

  /// The camera behind a tile, for the log; nil until the hub's answer named it.
  public func device(of tile: String) -> Int? { devices[tile] }

  public mutating func learned(device: Int?, of tile: String) {
    if let device { devices[tile] = device }
  }

  public func use(of tile: String) -> LiveHlsUse { uses[tile] ?? LiveHlsUse() }

  public mutating func withUse<Result>(of tile: String, _ change: (inout LiveHlsUse) -> Result) -> Result {
    change(&uses[tile, default: LiveHlsUse()])
  }

  public func end(of tile: String) -> LiveEnd? { ends[tile] }
  public mutating func ended(_ end: LiveEnd, of tile: String) { ends[tile] = end }
  public mutating func retried(_ tile: String) { ends[tile] = nil }

  /// The names of the sealed `live` list. An entry that is not usable keeps its place, so the others stay with their grant.
  static func names(_ raw: Any?) -> [String?] {
    guard let entries = raw as? [Any] else { return [] }
    return entries.map { entry in name((entry as? [String: Any])?["name"]) }
  }

  /// One line, without the blanks around it, cut at `maxNameLength`; nil when nothing is left.
  static func name(_ raw: Any?) -> String? {
    guard let text = raw as? String else { return nil }
    let line = text.components(separatedBy: .whitespacesAndNewlines).filter { !$0.isEmpty }.joined(separator: " ")
    return line.isEmpty ? nil : String(line.prefix(maxNameLength))
  }
}

extension PushPayload {
  /// The live cameras of the push, the primary first, at most two. Entry i of `liveNames` is the i-th LIVE_GRANT's, also when
  /// a grant before it is refused. With one camera there is no name: its tile is the one of a push that has no list.
  public var liveCameras: [LiveCamera] {
    var found: [LiveCamera] = []
    for (index, grant) in attachments.filter({ $0.mediaType == LiveGrant.mediaType }).enumerated() {
      guard found.count < LiveCameras.maximum else { break }
      guard LiveGrant.segments(of: grant.value) != nil, !found.contains(where: { $0.path == grant.value }) else { continue }
      found.append(LiveCamera(path: grant.value, name: index < liveNames.count ? liveNames[index] : nil))
    }
    return found.count == LiveCameras.maximum ? found : found.map { LiveCamera(path: $0.path, name: nil) }
  }
}

extension LiveHandOver {
  /// The `userInfo` value to set beside the primary's path, only for two cameras.
  public static func camerasUserInfoValue(for payload: PushPayload) -> [[String: String]]? {
    let cameras = payload.liveCameras
    guard cameras.count == LiveCameras.maximum else { return nil }
    return cameras.map { camera in
      var entry = ["path": camera.path]
      if let name = camera.name { entry["name"] = name }
      return entry
    }
  }

  /// The live cameras of the notification: the pair when it reads as one whose first is the primary, else the primary alone.
  public static func cameras(fromUserInfo userInfo: [AnyHashable: Any]) -> [LiveCamera] {
    guard let primary = grantPath(fromUserInfo: userInfo) else { return [] }
    let alone = [LiveCamera(path: primary, name: nil)]
    guard let raw = userInfo[PushKitUserInfo.liveCameras] as? [[String: Any]], raw.count == LiveCameras.maximum else { return alone }
    let pair = raw.compactMap { entry -> LiveCamera? in
      guard let path = entry["path"] as? String, LiveGrant.segments(of: path) != nil else { return nil }
      return LiveCamera(path: path, name: LiveCameras.name(entry["name"]))
    }
    guard pair.count == raw.count, pair[0].path == primary, pair[1].path != primary else { return alone }
    return pair
  }
}
