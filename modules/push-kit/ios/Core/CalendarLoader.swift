import Foundation

/// What a widget read for a set of periods: the hub's answer per range (or its absence) and the cache it left behind.
public struct CalendarLoad: Equatable, Sendable {
  public let calendars: [CalendarInfo]
  /// By `CalendarPeriod.rangeKey`.
  public let reads: [String: CalendarHubRead]
  public let cached: [String: CalendarCachedRange]
  public let paired: Bool
}

/// The refetch policy. A range the cache answered less than `freshFor` ago is not asked again (a tap on an arrow draws
/// from what the last timeline prefetched, without a wait); every other range is read from the hub, in parallel. A
/// read that gets no answer leaves the cache as it was: the widget keeps showing the last events and says when they
/// were read. Not paired reads nothing and shows nothing of a hub the device no longer belongs to.
public enum CalendarLoader {
  public static let freshFor: TimeInterval = 10 * 60

  public static func load(
    periods: [CalendarPeriod], hub: HubCalendarSource?, store: CalendarStore?, now: Date, freshFor: TimeInterval = freshFor
  ) async -> CalendarLoad {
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
    let answers = await withTaskGroup(of: (String, CalendarHubRead).self) { group -> [String: CalendarHubRead] in
      for period in stale {
        group.addTask { (period.rangeKey, await hub.events(range: period.range, calendars: known, now: now)) }
      }
      var out: [String: CalendarHubRead] = [:]
      for await (key, read) in group { out[key] = read }
      return out
    }
    reads.merge(answers) { _, new in new }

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
    return CalendarLoad(calendars: calendars, reads: reads, cached: after.ranges, paired: true)
  }
}
