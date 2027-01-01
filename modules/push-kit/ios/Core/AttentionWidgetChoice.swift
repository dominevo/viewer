import Foundation

/// The settings of the gallery widget "To fix" (planning#1667), as the widget stores them. A stored word is never renamed or
/// reused: a placed widget keeps it for as long as it is on the Home Screen.
public enum AttentionWidgetChoice {
  /// The word of "Show" that means the three families together.
  public static let all = "all"

  /// The summary a stored word of "Show" names; nil for a word a newer app wrote.
  public static func view(stored: String) -> SystemView? {
    stored == all ? .attention : SystemView(rawValue: stored).flatMap { $0 == .attention ? nil : $0 }
  }

  /// The word of the threshold that leaves it to the hub: the one its notifications use.
  public static let automatic = "automatic"
  /// The thresholds offered, in percent.
  public static let percents = [10, 15, 20, 25, 30, 40, 50]

  public static func stored(percent: Int) -> String { "p\(percent)" }

  /// The percent a stored word names; nil for the hub's own, and for a word the hub would refuse.
  public static func batteryPercent(stored: String) -> Int? {
    guard stored.hasPrefix("p"), let percent = Int(stored.dropFirst()), SystemQuery.batteryPercents.contains(percent) else { return nil }
    return percent
  }

  static let pagingPrefix = "attention:"

  /// Whether a page key is one of this widget's, and not a system design's (`SystemPaging.key`).
  public static func owns(pagingKey: String) -> Bool { pagingKey.hasPrefix(pagingPrefix) }

  /// The key the page of one configured widget is kept under: two widgets that show different things turn their own pages.
  public static func pagingKey(server: String?, view: SystemView, batteryPercent: Int?) -> String {
    pagingPrefix + "\(server ?? ""):\(view.rawValue):\(batteryPercent.map(String.init) ?? automatic)"
  }
}
