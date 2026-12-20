import Foundation

/// The calendar complications' read of the hub (planning#1386): the credential the watch app holds (read only, through
/// `WatchWidgetHub`), the same `HubCalendarSource` the phone widget reads with, and the same cache file. The phone's own
/// calendars are not read here.
enum WatchCalendarHub {
  /// A source for the first hub address that answers; with none answering, the paired address still gets a source so
  /// the loader draws the cache (an unanswered read keeps the last events). nil only when the watch is not paired.
  static func source(calendar: Calendar) async -> HubCalendarSource? {
    guard let record = WatchWidgetHub.record() else { return nil }
    let expires = Date(timeIntervalSince1970: record.credential.expiresAt / 1000)
    let sources = record.liveBases.compactMap { base -> HubCalendarSource? in
      guard let url = WatchHubWire.hubURL(base) else { return nil }
      return HubCalendarSource(
        credentials: ApiCredentials(endpoint: url, token: record.credential.token, expiresAt: expires), calendar: calendar)
    }
    for source in sources where await source.calendars() != nil { return source }
    return sources.first
  }
}
