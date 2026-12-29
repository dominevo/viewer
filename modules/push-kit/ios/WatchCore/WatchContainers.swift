import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// Containers on the watch (planning#1361): a device that groups other devices (an air conditioner with a climate and a
/// switch child) is ONE row in the lists; a tap opens a page with its primary child on top (its hero and its whole detail,
/// planning#1735), then the other children. The
/// hub lists the container id in place of its children; the rules below also keep a child out of a list defensively.

/// One container as `deviceTiles.listSections` sends it.
public struct WatchContainer: Equatable, Identifiable {
  public let id: Int
  /// The child the container's own tile projects; nil when the hub picked none.
  public let primaryChildId: Int?
  public let childIds: [Int]

  public init(id: Int, primaryChildId: Int?, childIds: [Int]) {
    self.id = id
    self.primaryChildId = primaryChildId
    self.childIds = childIds
  }
}

/// What a container's page draws: the primary child's tile on top, then the other children.
public struct WatchContainerPage: Equatable {
  public let primary: WatchTile?
  public let others: [WatchTile]

  public var isEmpty: Bool { primary == nil && others.isEmpty }
}

/// The device whose detail a container's page reads, and the container's choice handed back with every read and run.
public struct WatchDetailTarget: Hashable {
  public let deviceId: Int
  public let choiceFrom: Int?

  public init(deviceId: Int, choiceFrom: Int?) {
    self.deviceId = deviceId
    self.choiceFrom = choiceFrom
  }
}

public enum WatchContainers {
  /// Every id that is a child of a listed container.
  public static func childIds(_ containers: [WatchContainer]) -> Set<Int> {
    Set(containers.flatMap(\.childIds))
  }

  /// A list of ids without the children of a listed container (a container id stays: it is the row). Order is kept.
  public static func withoutChildren(_ ids: [Int], containers: [WatchContainer]) -> [Int] {
    guard !containers.isEmpty else { return ids }
    let children = childIds(containers)
    let containerIds = Set(containers.map(\.id))
    return ids.filter { containerIds.contains($0) || !children.contains($0) }
  }

  public static func container(_ id: Int, in containers: [WatchContainer]) -> WatchContainer? {
    containers.first { $0.id == id }
  }

  /// The id whose tile tops the page: the primary child the hub named, else the parent itself (a camera with its
  /// accessories, a host with its ports: the parent stands in for itself).
  public static func topId(_ container: WatchContainer) -> Int {
    container.primaryChildId ?? container.id
  }

  /// The device the page's top tile is: the container itself, its primary child, or the child a tile stands in for the
  /// container with. nil for a tile that is no device.
  public static func detailTarget(of top: WatchTile) -> WatchDetailTarget? {
    guard case .device(let id) = top.ref else { return nil }
    return WatchDetailTarget(deviceId: id, choiceFrom: top.choiceFrom)
  }

  /// The page's composition: the top tile first (see `topId`; absent while its tile is not in the pool), then every
  /// other child whose tile is in the pool, in the hub's order; a repeated child, or the one the top already is, is
  /// drawn once.
  public static func page(_ container: WatchContainer, pool: WatchTilePool) -> WatchContainerPage {
    let primary = pool.tile(topId(container))
    var seen = Set([primary.flatMap(detailTarget)?.deviceId].compactMap { $0 })
    let others = container.childIds.compactMap { id -> WatchTile? in
      guard id != container.primaryChildId, seen.insert(id).inserted else { return nil }
      return pool.tile(id)
    }
    return WatchContainerPage(primary: primary, others: others)
  }

  /// Every id of the page was answered (a tile or nothing), the top tile included.
  public static func answered(_ container: WatchContainer, pool: WatchTilePool) -> Bool {
    let ids = container.childIds + [topId(container)]
    return ids.allSatisfy(pool.isKnown)
  }
}

/// One pushed page of the watch's single navigation path: Back pops exactly one of these.
public enum WatchRoute: Hashable {
  case section(WatchHomeSection)
  case room(String)
  case container(Int)
  case device(Int)
  /// The device's page scrolled to its control of the `focus` kind (a secondary's swipe button).
  case deviceFocused(Int, focus: WatchSecondaryKind)
  /// The page of a tile that stands in for a container (planning#1420): `from` is the tile's `choiceFrom`, handed back on the
  /// page's own reads and runs. `focus` is as for `deviceFocused`.
  case deviceChosen(Int, from: Int, focus: WatchSecondaryKind?)
  /// The page a widget's tap waits on until the hub listed its devices, and where it is said why it did not (planning#1654).
  case linkWait(Int)
  case diagnostics
  case walkie
  /// One walkie target's talk page, opened by a walkie complication.
  case talk(WalkieTarget)
  /// A notification's page (planning#1467), by the notification's identifier.
  case notification(String)
  /// The detection review of a notification (planning#1499), by the notification's identifier.
  case notificationReview(String)
  /// A device opened from a notification: its page on the notification's own hub.
  case notifiedDevice(Int, hub: WatchHubTarget)

  /// Where a tap on a row's body goes: a container's page when the id is a listed container, else the device's page.
  /// A `focus` (a secondary's swipe button) lands on the device's page, scrolled to that control; a container opens its
  /// own page. That page draws the container's whole detail, so nothing on it opens a second one (planning#1735).
  public static func opening(
    _ deviceId: Int, containers: [WatchContainer], focus: WatchSecondaryKind? = nil, choiceFrom: Int? = nil
  ) -> WatchRoute {
    if WatchContainers.container(deviceId, in: containers) != nil {
      return .container(deviceId)
    }
    if let choiceFrom { return .deviceChosen(deviceId, from: choiceFrom, focus: focus) }
    return focus.map { .deviceFocused(deviceId, focus: $0) } ?? .device(deviceId)
  }
}
