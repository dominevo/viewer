import Foundation

/// What one row of a Live Activity says, decided once for every surface (planning#1596). The rule:
/// a start and an end: a countdown, the end time and a bar that fills with TIME, never a "%";
/// a measured fraction: "64%" and a bar at that value; only a start: the time gone by, no bar;
/// the end passed, or no news since the stale date: "Waiting", never "Finished".
public struct LiveLook: Equatable {
  public enum Figure: Equatable {
    /// Drawn by the system from its dates, so it moves without a push.
    case countdown(from: Date, to: Date)
    case elapsed(since: Date)
    case text(String)
  }

  public enum Bar: Equatable {
    case none
    /// Filled by the system as time goes by.
    case time(from: Date, to: Date)
    case fraction(Double)
  }

  public enum Emphasis: Equatable {
    case plain, accent, success, warning, danger
  }

  public let icon: String
  public let tone: GlyphTone
  public let title: String
  /// The name alone, where the icon already says it is finished.
  public let shortTitle: String
  /// Under the title on the card.
  public let subtitle: String?
  /// Beside the title in a list row and in the Island, where there is no room for the long form.
  public let shortSubtitle: String?
  public let figure: Figure
  public let figureEmphasis: Emphasis
  /// A big figure (a time, a percentage) or a word beside the title.
  public let figureIsLarge: Bool
  /// Under the figure ("elapsed").
  public let caption: String?
  /// Under the figure of a list row, where the foot line is not drawn ("ends 18:35").
  public let rowCaption: String?
  public let bar: Bar
  public let footStart: String?
  public let footEnd: String?
  public let note: String?
  public let imageId: String?
  /// The end time alone ("18:35"): the Watch, and the compact Island while a countdown would not fit.
  public let endTime: String?

  /// Over this the compact Island shows the end time: "1:42:10" does not fit beside the camera.
  public static let compactCountdown: TimeInterval = 3600

  /// How far an elapsed time may count: far past any run, since the timer needs an end.
  public static let elapsedLimit: TimeInterval = 7 * 24 * 3600

  public static func make(
    _ item: LiveItem, document: LiveDocument, now: Date, isStale: Bool, timeZone: TimeZone = .current,
    preferredLanguages: [String] = Locale.preferredLanguages
  ) -> LiveLook {
    let words = LiveWords(timeZone: timeZone, languages: preferredLanguages)
    let hidden = document.hideNames
    let finished = item.state == .done || item.state == .failed
    let title = hidden ? words.text(hiddenTitleKey(item.state)) : item.title
    let shortTitle = title
    let icon = hidden ? "house" : item.icon
    let subtitle = hidden ? nil : item.subtitle
    let note = hidden ? nil : item.note
    let imageId = hidden ? nil : item.imageId
    let start = item.startedAt
    let end = item.endsAt.flatMap { end in start.map { $0 < end } ?? true ? end : nil }
    let endTime = end.map { words.clock($0) }
    let endWords = endTime.map { (item.endIsEstimate ? "~" : "") + $0 }

    func look(
      icon: String = icon, tone: GlyphTone = item.tone, title: String = title, subtitle: String?, shortSubtitle: String? = nil,
      figure: Figure, emphasis: Emphasis = .plain, large: Bool = true, caption: String? = nil, rowCaption: String? = nil,
      bar: Bar = .none, footStart: String? = nil, footEnd: String? = nil, note: String? = note
    ) -> LiveLook {
      LiveLook(
        icon: icon, tone: tone, title: title, shortTitle: shortTitle, subtitle: subtitle, shortSubtitle: shortSubtitle, figure: figure,
        figureEmphasis: emphasis, figureIsLarge: large, caption: caption, rowCaption: rowCaption, bar: bar, footStart: footStart,
        footEnd: footEnd, note: note, imageId: imageId, endTime: finished ? nil : endWords)
    }

    if item.state == .done {
      // The figure is what the hub wrote beside the result (an energy), nothing invented.
      let duration = start.flatMap { from in end.map { words.duration($0.timeIntervalSince(from)) } }
      let line = duration.flatMap { length in endTime.map { words.text("took", ["time": $0, "duration": length]) } } ?? endTime
      return look(
        icon: "check", tone: .success, title: hidden ? title : words.text("finished", ["name": item.title]), subtitle: line ?? subtitle,
        shortSubtitle: endTime, figure: .text(note ?? ""), emphasis: .success, large: false, note: nil)
    }
    if item.state == .failed {
      return look(
        icon: "triangle-alert", tone: .danger, subtitle: words.text("failed"), figure: .text(endTime ?? ""), emphasis: .danger, large: false)
    }
    // A run that waits for a person, one whose end passed without news, and one the hub stopped talking about.
    let overdue = end.map { $0 <= now } ?? false
    if item.state == .waiting || overdue || isStale {
      let line = overdue ? endTime.map { words.text("due", ["time": $0]) } : endWords.map { words.text("ends", ["time": $0]) }
      let silent = item.state != .waiting || isStale
      return look(
        tone: .muted, subtitle: line ?? start.map { words.text("runningSince", ["time": words.clock($0)]) } ?? subtitle,
        shortSubtitle: overdue ? endTime : nil, figure: .text(words.text("waiting")), emphasis: .warning, large: false,
        note: silent ? words.text("noNews", ["time": words.clock(document.at)]) : note)
    }
    if item.state == .paused || item.state == .queued {
      return look(
        subtitle: subtitle, shortSubtitle: subtitle, figure: .text(words.text(item.state.rawValue)), emphasis: .plain, large: false,
        bar: item.fraction.map { .fraction($0) } ?? .none)
    }
    if let end {
      let from = start ?? document.at
      // A bar needs the real start; without one it would begin at an invented place.
      return look(
        subtitle: subtitle, shortSubtitle: subtitle, figure: .countdown(from: min(from, now), to: end),
        rowCaption: endWords.map { words.text("endsShort", ["time": $0]) }, bar: start.map { .time(from: $0, to: end) } ?? .none,
        footStart: start.map { words.text("started", ["time": words.clock($0)]) },
        footEnd: endWords.map { words.text("ends", ["time": $0]) })
    }
    if let fraction = item.fraction {
      return look(
        subtitle: subtitle, shortSubtitle: subtitle, figure: .text(words.percent(fraction)), caption: words.text("complete"),
        rowCaption: words.text("complete"), bar: .fraction(fraction))
    }
    guard let start else { return look(subtitle: subtitle, shortSubtitle: subtitle, figure: .text(""), large: false) }
    let since = words.clock(start)
    return look(
      subtitle: words.text("runningSince", ["time": since]), shortSubtitle: words.text("since", ["time": since]),
      figure: .elapsed(since: start), caption: words.text("elapsed"), rowCaption: words.text("elapsed"))
  }

  private static func hiddenTitleKey(_ state: LiveState) -> String {
    switch state {
    case .done: return "hiddenDone"
    case .failed: return "hiddenFailed"
    default: return "hiddenRunning"
    }
  }

  /// A card that cannot be opened, where there is room for one row: something runs, open the app.
  public static func unreadable(preferredLanguages: [String] = Locale.preferredLanguages) -> LiveLook {
    let words = LiveWords(languages: preferredLanguages)
    return LiveLook(
      icon: "house", tone: .muted, title: words.text("hiddenRunning"), shortTitle: words.text("hiddenRunning"),
      subtitle: words.text("openApp"), shortSubtitle: nil,
      figure: .text(""), figureEmphasis: .plain, figureIsLarge: false, caption: nil, rowCaption: nil, bar: .none, footStart: nil,
      footEnd: nil, note: nil, imageId: nil, endTime: nil)
  }

  /// The compact Island has room for "42:10", not for "1:42:10": over an hour it says when it ends.
  public func compactFigure(now: Date) -> Figure {
    if case .countdown(_, let to) = figure, to.timeIntervalSince(now) > Self.compactCountdown, let endTime { return .text(endTime) }
    return figure
  }
}

/// The words, times and numbers of a card in the reader's language.
public struct LiveWords {
  let timeZone: TimeZone
  let languages: [String]

  public init(timeZone: TimeZone = .current, languages: [String] = Locale.preferredLanguages) {
    self.timeZone = timeZone
    self.languages = languages
  }

  private var locale: Locale { Locale(identifier: languages.first ?? "en") }

  public func text(_ key: String, _ values: [String: String] = [:]) -> String {
    NativeText.text("live.\(key)", values, preferredLanguages: languages)
  }

  func clock(_ date: Date) -> String {
    let formatter = DateFormatter()
    formatter.locale = locale
    formatter.timeZone = timeZone
    formatter.dateStyle = .none
    formatter.timeStyle = .short
    return formatter.string(from: date)
  }

  func percent(_ fraction: Double) -> String {
    let formatter = NumberFormatter()
    formatter.locale = locale
    formatter.numberStyle = .percent
    formatter.maximumFractionDigits = 0
    return formatter.string(from: NSNumber(value: fraction)) ?? "\(Int(fraction * 100))%"
  }

  /// "1 h 30 min".
  func duration(_ seconds: TimeInterval) -> String {
    var calendar = Calendar(identifier: .gregorian)
    calendar.locale = locale
    let formatter = DateComponentsFormatter()
    formatter.calendar = calendar
    formatter.unitsStyle = .short
    // Each unit on its own: together some languages put a comma or an "and" between them.
    let minutes = Int((max(60, seconds) / 60).rounded())
    let parts: [(NSCalendar.Unit, Int)] = [(.hour, minutes / 60 * 3600), (.minute, minutes % 60 * 60)]
    return parts.filter { $0.1 > 0 }.compactMap { unit, length in
      formatter.allowedUnits = unit
      return formatter.string(from: TimeInterval(length))
    }.joined(separator: " ")
  }
}
