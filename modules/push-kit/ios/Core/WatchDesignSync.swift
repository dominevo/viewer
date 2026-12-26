import Foundation

/// The phone-to-watch half of the Watch complication designs (planning#1410). It lives in `Core` because the iPhone app's
/// pod compiles `Core`, `Walkie` and `Module` only (no `WatchCore`), and the phone is the side that queues the list; the
/// watch app compiles `Core` too, so it decodes with the same type. The watch-only half (fitting, resolving, the tap) is
/// `WatchDesignList` in `WatchCore`.
public enum WatchDesignSync {
  /// The `transferUserInfo` kind that carries the list to the watch.
  public static let watchKind = "watch-designs"

  /// The size classes a watch face draws.
  public static let families: Set<WidgetSizeClass> = [.accessoryCircular, .accessoryRectangular, .accessoryInline, .accessoryCorner]

  /// A design made for the watch (`place`) that offers at least one family a face draws. The place decides, never the
  /// families: a Lock Screen design offers the same accessory families and is not a complication.
  public static func drawable(_ design: WidgetDesign) -> Bool {
    design.place == .watch && design.families.contains { families.contains($0) }
  }

  /// What the phone sends: only the designs placed on the watch (a Home Screen or Lock Screen design means nothing there), in the
  /// list's own order. The slot is not sent: the watch reads the hub with its own credential.
  public static func forWatch(_ list: WidgetDesignList) -> [WidgetDesign] { list.designs.filter(drawable) }

  /// The queued message; nil when the list cannot be encoded.
  public static func body(_ designs: [WidgetDesign], sentAt: Double) -> [String: Any]? {
    guard let data = WidgetDesignList(designs: designs).encode(), let json = String(data: data, encoding: .utf8) else { return nil }
    return ["kind": watchKind, "designs": json, "sentAt": sentAt]
  }

  /// The list a watch received; nil when the body is not one or the list cannot be read.
  public static func decode(_ body: [String: Any]) -> WidgetDesignList? {
    guard body["kind"] as? String == watchKind, let json = body["designs"] as? String else { return nil }
    return WidgetDesignList.decode(Data(json.utf8))
  }

  /// When the phone sent the list a body carries: which of two is the newer one, whatever order they arrive in.
  public static func sentAt(_ body: [String: Any]) -> Double? { body["sentAt"] as? Double }

  /// Whether the watch takes a list that arrived: the same one comes twice (directly and through the queue), and an older
  /// one can arrive after a newer. A list that does not say when it was sent is taken.
  public static func isNewer(_ body: [String: Any], than last: Double?) -> Bool {
    guard let sent = sentAt(body), let last else { return true }
    return sent > last
  }

  /// Whether the list to send differs from the last one queued by this process (nil: nothing sent yet, so the first
  /// call always sends, an empty list included: it clears what a previous list left on the watch).
  public static func changed(_ next: [WidgetDesign], since last: [WidgetDesign]?) -> Bool { last != next }
}

/// How the list travels (planning#1617). A direct message arrives at once but only while the watch app is open; a queued
/// transfer always arrives, when the system decides; a complication transfer is a queued one it hurries, a few times a day
/// and only for a watch whose face carries one of our complications.
public enum WatchDesignRoute: String, Codable, Equatable, Sendable {
  case direct, priority, queued
}

/// What the phone knows of the watch when it sends.
public struct WatchLink: Equatable, Sendable {
  public let activated: Bool
  public let paired: Bool
  public let installed: Bool
  public let reachable: Bool
  public let priorityLeft: Int

  public init(activated: Bool, paired: Bool, installed: Bool, reachable: Bool, priorityLeft: Int) {
    self.activated = activated
    self.paired = paired
    self.installed = installed
    self.reachable = reachable
    self.priorityLeft = priorityLeft
  }
}

public enum WatchDesignPlan: Equatable, Sendable {
  case send(WatchDesignRoute)
  case blocked(WatchDesignSendState.Status)

  /// `direct` is sent AND queued: the message is lost when the watch app closes under it, the queue is not.
  public static func make(_ link: WatchLink) -> WatchDesignPlan {
    guard link.activated else { return .blocked(.notReady) }
    guard link.paired, link.installed else { return .blocked(.noWatch) }
    if link.reachable { return .send(.direct) }
    return .send(link.priorityLeft > 0 ? .priority : .queued)
  }
}

/// The last send of the list, for the widgets page: kept across launches, because a queued transfer can finish in a later one.
public struct WatchDesignSendState: Codable, Equatable, Sendable {
  public enum Status: String, Codable, Sendable {
    /// Handed to the system, not yet on the watch.
    case waiting
    case delivered
    case noWatch
    /// The link to the watch has not come up yet; the list is sent when it does.
    case notReady
    case failed
  }

  public let status: Status
  /// Epoch milliseconds the list was handed over; it also names the list on the wire (`sentAt`).
  public let sentAt: Double
  public let count: Int

  public init(status: Status, sentAt: Double, count: Int) {
    self.status = status
    self.sentAt = sentAt
    self.count = count
  }

  /// The transfer of the list sent at `sentAt` finished. An older list's (cancelled by a newer one) says nothing about this one.
  public func finished(sentAt finished: Double?, failed: Bool) -> WatchDesignSendState {
    guard finished == sentAt, status == .waiting else { return self }
    return WatchDesignSendState(status: failed ? .failed : .delivered, sentAt: sentAt, count: count)
  }

  public var body: [String: Any] {
    ["kind": "watch-designs-state", "status": status.rawValue, "sentAt": sentAt, "count": count]
  }
}
