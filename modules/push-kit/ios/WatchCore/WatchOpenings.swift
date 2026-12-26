import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// What the system asked the watch app to open and the home has not opened yet (planning#1654): the tap of a widget (a link) or a
/// notification. It is held outside the views, because the home is rebuilt when the pairing is read at a cold start, at the first
/// pairing and at a hub switch, and a rebuilt view starts with nothing.

/// The hub the home is drawn for; the root's identity, so every change of it rebuilds the home.
public enum WatchShownHub: Hashable, Sendable {
  /// The pairing has not been read yet. This home is about to be replaced: it opens nothing.
  case unknown
  /// The active hub, nil when the watch is not paired.
  case known(String?)
}

/// One tap of a widget. `serial` tells two taps of the same widget apart.
public struct WatchHeldLink: Equatable {
  public let target: WatchDeepLink.Target
  let serial: Int
}

/// The one opening that waits, the latest action of the person: a tap replaces a notification that waits, and the other way
/// round.
public enum WatchWaitingOpening: Equatable {
  case notification(WatchNotificationLink)
  case link(WatchHeldLink)
}

public struct WatchOpenings<Content> {
  /// How long a link not opened yet can be taken by a home; older than this it is dropped, never opened late. A home that
  /// already shows the waiting page keeps its own copy (`WatchLinkFlow`) for as long as the person stays on it.
  public static var linkLifetime: Double { 120 }

  private var notifications = WatchNotificationShelf<Content>()
  private var held: (link: WatchHeldLink, hub: String?, at: Double)?
  private var serial = 0

  public init() {}

  // MARK: Offered

  /// The tap of a widget. `hub` is the hub whose devices the widget drew, nil when the watch never had one. The id in the link means
  /// something on that hub alone.
  public mutating func offer(_ target: WatchDeepLink.Target, hub: String?, now: Double) {
    notifications.drop()
    serial += 1
    held = (WatchHeldLink(target: target, serial: serial), hub, now)
  }

  public mutating func offer(_ link: WatchNotificationLink, content: Content?, now: Double) {
    held = nil
    notifications.offer(link, content: content, now: now)
  }

  // MARK: Taken

  /// What the home of `hub` has to open. Reading does not consume: a home rebuilt meanwhile reads it again. A link of another hub is
  /// dropped for good, so switching back does not open it either; one tapped before the watch had any hub belongs to the first one.
  public mutating func waiting(on hub: WatchShownHub, now: Double) -> WatchWaitingOpening? {
    guard case .known(let shown) = hub else { return nil }
    if let link = notifications.pending(now: now) { return .notification(link) }
    guard let held else { return nil }
    if now - held.at > Self.linkLifetime {
      self.held = nil
      return nil
    }
    if let shown {
      guard held.hub == nil || held.hub == shown else {
        self.held = nil
        return nil
      }
      self.held?.hub = shown
    }
    return .link(held.link)
  }

  /// What waits, whoever may take it: what the home watches for a new one.
  public func latest(now: Double) -> WatchWaitingOpening? {
    if let held { return .link(held.link) }
    var notifications = notifications
    return notifications.pending(now: now).map(WatchWaitingOpening.notification)
  }

  // MARK: Done

  /// True once for the notification that waits now.
  public mutating func claim(_ link: WatchNotificationLink) -> Bool { notifications.claim(link) }

  /// The link was opened, or the person left the page it waited on. A newer tap stays.
  public mutating func settle(_ link: WatchHeldLink) {
    if held?.link == link { held = nil }
  }

  public func content(for id: String) -> Content? { notifications.content(for: id) }
}

/// The home's half of a link: which one it is opening, and which page a link opened. Views only paint what it answers.
public struct WatchLinkFlow: Equatable {
  /// The link whose waiting page is up.
  public private(set) var waiting: WatchHeldLink?
  /// The page the last link opened, while it is on the path.
  private(set) var linked: WatchRoute?

  public init() {}

  public struct Step: Equatable {
    public let path: [WatchRoute]
    /// The live view is a sheet over the pages: it would hide the one the tap asked for.
    public let endsLive: Bool
    /// The link is opened: nothing waits any more.
    public let opened: WatchHeldLink?
  }

  public mutating func take(_ link: WatchHeldLink) { waiting = link }

  /// A notification came after the link: the link opens nothing any more.
  public mutating func giveUp() { waiting = nil }

  /// The path the link asks for now; nil when none waits. Until the hub listed its devices it is the waiting page.
  public mutating func resolve(containers: [WatchContainer]?, load: WatchHomeLoad, path: [WatchRoute]) -> Step? {
    guard let link = waiting else { return nil }
    let resolution = WatchDeepLink.resolve(link.target, containers: containers, load: load)
    let next = WatchLinkPath.landing(resolution, path: path, linked: linked)
    var endsLive = false
    var opened: WatchHeldLink? = link
    switch resolution {
    case .wait: (endsLive, opened) = (true, nil)
    case .open: endsLive = true
    case .talk, .home: break
    }
    if resolution == .home {
      linked = nil
    } else if next != path {
      // A page that was already up keeps whoever opened it.
      linked = next.last
    }
    if opened != nil { waiting = nil }
    return Step(path: next, endsLive: endsLive, opened: opened)
  }

  /// The path changed, by a link or by the person. A linked page that left it is forgotten: opened again by hand, it is the person's.
  /// Answers the link the person gave up by leaving its waiting page: a list that arrives later must not pull them to the device.
  public mutating func pathChanged(_ path: [WatchRoute]) -> WatchHeldLink? {
    if let linked, !path.contains(linked) { self.linked = nil }
    guard let link = waiting, case .device(let id) = link.target, !WatchLinkPath.waits(for: id, path: path) else { return nil }
    waiting = nil
    return link
  }
}
