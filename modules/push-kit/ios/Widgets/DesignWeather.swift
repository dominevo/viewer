import Foundation

/// The forecast a widget draws: read with the credential of the hub the calendar belongs to, or the last one it gave.
enum DesignWeather {
  /// `cachedOnly`: an arrow was just tapped, so nobody waits for the hub.
  static func read(placeId: String = WeatherPlaceInfo.homeId, cachedOnly: Bool = false, now: Date) async -> WeatherReading {
    let reading = await reader().read(placeId: placeId, cachedOnly: cachedOnly, now: now)
    if case .problem(let why) = reading {
      DesignHub.log.info("widget has no forecast", ["reason": why.rawValue])
      DesignHub.log.flush()
    }
    return reading
  }

  /// The places the person may pick; nil when the hub never gave a list.
  static func places() async -> [WeatherPlaceInfo]? { await reader().places() }

  /// The places a widget's settings name; the home needs no list.
  static func places(naming ids: [String]) async -> [WeatherPlaceInfo]? {
    let others = ids.filter { $0 != WeatherPlaceInfo.homeId }
    return others.isEmpty ? nil : await reader().places(naming: others)
  }

  private static func reader() -> WeatherReader {
    let slot = CalendarStore.appGroup()?.load().slot
    let access = DesignHub.access(preferredSlot: slot)
    return WeatherReader(
      credentials: access?.credentials, slot: access?.slot ?? slot, cache: WeatherCache.appGroup(), onCredentialRefused: access?.onRefused,
      log: DesignHub.log)
  }
}
