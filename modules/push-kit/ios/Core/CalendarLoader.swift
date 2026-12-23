import Foundation

/// What a widget read for a set of periods: the hub's answer per range (or its absence) and the cache it left behind.
public struct CalendarLoad: Equatable, Sendable {
  public let calendars: [CalendarInfo]
  /// By `CalendarPeriod.rangeKey`.
  public let reads: [String: CalendarHubRead]
  public let cached: [String: CalendarCachedRange]
  public let paired: Bool
  /// Where the periods came from and how long the read took (counts and milliseconds only: this is what gets logged).
  public var stats = CalendarReadStats()
  /// A period was drawn from an old cache, or a neighbour was left unread: the next timeline should read again soon.
  public var refreshPending = false
}

public struct CalendarReadStats: Equatable, Sendable {
  /// Periods answered by the cache, by the hub, and not answered at all.
  public var cache = 0
  public var hub = 0
  public var missing = 0
  public var milliseconds = 0
}

/// Who is waiting for the read. `afterTap`: the arrow's own reload, a person looking at the widget, so only what the
/// drawing cannot do without is awaited. `regular`: the scheduled refresh, which reads everything that is not fresh.
public enum CalendarReadMode: Sendable { case regular, afterTap }

/// The refetch policy. A range the cache answered less than `freshFor` ago is not asked again (a tap on an arrow draws
/// from what the last timeline prefetched, without a wait); every other range is read from the hub, in parallel. A
/// read that gets no answer leaves the cache as it was: the widget keeps showing the last events and says when they
/// were read. Not paired reads nothing and shows nothing of a hub the device no longer belongs to.
public enum CalendarLoader {
  public static let freshFor: TimeInterval = 10 * 60

  public static func load(
    periods: [CalendarPeriod], hub: HubCalendarSource?, store: CalendarStore?, now: Date, freshFor: TimeInterval = freshFor
  ) async -> CalendarLoad {
    let started = Date()
    guard let hub, hub.isPaired else { return CalendarLoad(calendars: [], reads: [:], cached: [:], paired: false) }
    let file = store?.load() ?? CalendarCacheFile()
    let listAge = file.calendarsUpdatedAt.map { now.timeIntervalSince($0) } ?? .infinity
    var calendars = file.calendars
    var listAnswered = file.calendarsUpdatedAt != nil
    var listRefreshed = false
    if listAge >= freshFor, let fresh = await hub.calendars(now: now) {
      calendars = fresh
      listAnswered = true
      listRefreshed = true
    }

    var reads: [String: CalendarHubRead] = [:]
    var stale: [CalendarPeriod] = []
    for period in periods {
      if let cached = file.ranges[period.rangeKey], now.timeIntervalSince(cached.updatedAt) < freshFor {
        reads[period.rangeKey] = .answered(cached.events, truncated: cached.truncated)
      } else if reads[period.rangeKey] == nil {
        stale.append(period)
      }
    }
    let known = listAnswered ? calendars : nil
    let answers = await Self.read(stale, hub: hub, calendars: known, now: now)
    reads.merge(answers) { _, new in new }
    return finish(reads: reads, answers: answers, calendars: calendars, listRefreshed: listRefreshed, file: file, store: store, now: now, started: started)
  }

  /// The read of a timeline that has a SHOWN period. After a tap the shown period is drawn from the cache whatever its age
  /// (no hub call at all, not even the calendar list) and, when it is not cached, it alone is waited for; the neighbours in
  /// `others` are taken from the cache when there. `refreshPending` then says the rest is still to be read: the caller
  /// asks for a timeline reload past the tap window, and that regular read gets everything fresh (WidgetKit gives no
  /// work after the timeline is returned, so this reload is the only refresh a stale shown period gets).
  public static func load(
    shown: CalendarPeriod, others: [CalendarPeriod], mode: CalendarReadMode, hub: HubCalendarSource?, store: CalendarStore?,
    now: Date, freshFor: TimeInterval = freshFor
  ) async -> CalendarLoad {
    guard mode == .afterTap else {
      return await load(periods: [shown] + others, hub: hub, store: store, now: now, freshFor: freshFor)
    }
    let started = Date()
    guard let hub, hub.isPaired else { return CalendarLoad(calendars: [], reads: [:], cached: [:], paired: false) }
    let file = store?.load() ?? CalendarCacheFile()
    var reads: [String: CalendarHubRead] = [:]
    var pending = false
    for period in [shown] + others {
      if let cached = file.ranges[period.rangeKey] {
        reads[period.rangeKey] = .answered(cached.events, truncated: cached.truncated)
        if now.timeIntervalSince(cached.updatedAt) >= freshFor { pending = true }
      } else {
        pending = true
      }
    }
    var calendars = file.calendars
    var answers: [String: CalendarHubRead] = [:]
    var listRefreshed = false
    if reads[shown.rangeKey] == nil {
      let listAge = file.calendarsUpdatedAt.map { now.timeIntervalSince($0) } ?? .infinity
      var known: [CalendarInfo]? = file.calendarsUpdatedAt != nil ? calendars : nil
      if listAge >= freshFor, let fresh = await hub.calendars(now: now) {
        calendars = fresh
        known = fresh
        listRefreshed = true
      }
      answers = await read([shown], hub: hub, calendars: known, now: now)
      reads.merge(answers) { _, new in new }
    }
    var out = finish(reads: reads, answers: answers, calendars: calendars, listRefreshed: listRefreshed, file: file, store: store, now: now, started: started)
    out.refreshPending = pending
    return out
  }

  private static func read(_ periods: [CalendarPeriod], hub: HubCalendarSource, calendars: [CalendarInfo]?, now: Date) async
    -> [String: CalendarHubRead]
  {
    await withTaskGroup(of: (String, CalendarHubRead).self) { group -> [String: CalendarHubRead] in
      for period in periods {
        group.addTask { (period.rangeKey, await hub.events(range: period.range, calendars: calendars, now: now)) }
      }
      var out: [String: CalendarHubRead] = [:]
      for await (key, read) in group { out[key] = read }
      return out
    }
  }

  private static func finish(
    reads: [String: CalendarHubRead], answers: [String: CalendarHubRead], calendars: [CalendarInfo], listRefreshed: Bool,
    file: CalendarCacheFile, store: CalendarStore?, now: Date, started: Date
  ) -> CalendarLoad {
    store?.update { latest in
      var next = latest
      if listRefreshed {
        next.calendars = calendars
        next.calendarsUpdatedAt = now
      }
      for (key, read) in answers {
        if case .answered(let events, let truncated) = read {
          next = next.setting(CalendarCachedRange(events: events, updatedAt: now, truncated: truncated), for: key)
        }
      }
      return next
    }
    let after = store?.load() ?? file
    var out = CalendarLoad(calendars: calendars, reads: reads, cached: after.ranges, paired: true)
    let fromHub = answers.values.filter { if case .answered = $0 { return true } else { return false } }.count
    out.stats = CalendarReadStats(
      cache: reads.count - answers.count, hub: fromHub, missing: answers.count - fromHub,
      milliseconds: Int(Date().timeIntervalSince(started) * 1000))
    return out
  }
}
