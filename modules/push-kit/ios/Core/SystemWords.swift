import Foundation

/// The words and figures of the system widgets (planning#1667): the reader's language, clock and time zone are handed in, so
/// what a widget says does not depend on the machine that says it.
public struct SystemWords: Sendable {
  public static let dash = "–"
  private let languages: [String]
  private let locale: Locale
  private let timeZone: TimeZone

  public init(
    languages: [String] = Locale.preferredLanguages, locale: Locale = .current, timeZone: TimeZone = .current
  ) {
    self.languages = languages
    self.locale = locale
    self.timeZone = timeZone
  }

  func text(_ key: String, _ values: [String: String] = [:]) -> String {
    NativeText.text("widget.system.\(key)", values, preferredLanguages: languages)
  }

  /// The `One` text for one, the `Many` text with the number for any other count.
  func counted(_ key: String, _ count: Int) -> String {
    count == 1 ? text(key + "One") : text(key + "Many", ["count": String(count)])
  }

  // MARK: Words

  /// nil for a word this build does not know: the row then says what else it has, or the dash.
  func word(_ word: SystemWord?) -> String? {
    switch word {
    case .low: return text("word.low")
    case .critical: return text("word.critical")
    case .empty: return text("word.empty")
    case .full: return text("word.full")
    case .replace: return text("word.replace")
    case .offline: return text("word.offline")
    case .waiting: return text("word.waiting")
    case .failed: return text("word.failed")
    case .unknown, nil: return nil
    }
  }

  /// The word beside the name of a storage. It speaks of the space left there, and a name can be of any gender and number, so
  /// the text never agrees with it.
  func storageWord(_ word: SystemWord?) -> String? {
    switch word {
    case .low: return text("storageWord.low")
    case .critical: return text("storageWord.critical")
    case .full: return text("storageWord.full")
    default: return self.word(word)
    }
  }

  // MARK: Numbers

  func number(_ value: Double, digits: Int = 0) -> String {
    let formatter = NumberFormatter()
    formatter.locale = locale
    formatter.numberStyle = .decimal
    formatter.maximumFractionDigits = digits
    return formatter.string(from: NSNumber(value: value)) ?? Self.dash
  }

  func percent(_ value: Double?) -> String { value.map { number($0) + "%" } ?? Self.dash }

  func level(_ level: SystemLevel) -> String {
    level.unit == "%" || level.unit.hasPrefix("°") ? number(level.value) + level.unit : [number(level.value), level.unit].filter { !$0.isEmpty }.joined(separator: " ")
  }

  private static let sizes = ["B", "KB", "MB", "GB", "TB", "PB"]

  private static func scale(_ bytes: Double) -> Int {
    var step = 0
    var rest = bytes
    while rest >= 1000, step < sizes.count - 1 {
      rest /= 1024
      step += 1
    }
    return step
  }

  private func size(_ bytes: Double, step: Int) -> String {
    let value = bytes / pow(1024, Double(step))
    return number(value, digits: value < 10 ? 1 : 0)
  }

  func bytes(_ bytes: Double) -> String {
    let step = Self.scale(bytes)
    return "\(size(bytes, step: step)) \(Self.sizes[step])"
  }

  /// "1.6 of 1.8 TB"; the used part carries its own unit when it is not the total's.
  func used(_ used: Double?, of total: Double?) -> String {
    guard let used, let total else { return Self.dash }
    let step = Self.scale(total)
    let own = Self.scale(used)
    return text("usedOf", ["used": own == step ? size(used, step: step) : bytes(used), "total": bytes(total)])
  }

  // MARK: Time

  /// "40 min", "5 h", "3 d": whole units, counted down, never less than a minute.
  func duration(from start: Date, to end: Date) -> String {
    let minutes = max(1, Int(end.timeIntervalSince(start) / 60))
    if minutes < 60 { return text("minutes", ["count": String(minutes)]) }
    let hours = minutes / 60
    if hours < 24 { return text("hours", ["count": String(hours)]) }
    return text("days", ["count": String(hours / 24)])
  }

  /// "14 d" in a narrow row, "14 days" where there is room.
  func kept(_ days: Double?, long: Bool) -> String {
    guard let days, days >= 0, days < 100_000 else { return Self.dash }
    let whole = Int(days)
    if long { return whole == 1 ? text("dayLong") : text("daysLong", ["count": String(whole)]) }
    return text("days", ["count": String(whole)])
  }

  /// The time of day, with the day in front when it is not today's.
  func clock(_ date: Date, now: Date) -> (text: String, today: Bool) {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = timeZone
    let today = calendar.isDate(date, inSameDayAs: now)
    let formatter = DateFormatter()
    formatter.locale = locale
    formatter.timeZone = timeZone
    formatter.setLocalizedDateFormatFromTemplate(today ? "jmm" : "dMMMjmm")
    return (formatter.string(from: date), today)
  }

  func checked(_ date: Date, now: Date) -> String {
    let clock = clock(date, now: now)
    return text(clock.today ? "checked" : "checkedOn", ["time": clock.text])
  }

  /// What an old answer says of itself beside its numbers.
  func old(_ date: Date, now: Date) -> String {
    let clock = clock(date, now: now)
    return text(clock.today ? "old" : "oldOn", ["time": clock.text])
  }
}
