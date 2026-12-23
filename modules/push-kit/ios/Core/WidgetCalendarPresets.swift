import Foundation

// The calendar as PRESETS of the widget engine (planning#1399): one tree per size class for each view, written in the
// same JSON a hub preset is, so the widget and the hub's presets cannot drift apart. A view only decides which fields
// the calendar source fills and how a tree lays them out; there is no calendar renderer. The size class a view does not
// fit (`CalendarSize.allowedViews`) gets the view the old widget fell back to (`effective`), so the tree always matches
// the snapshot it is drawn from.

public enum WidgetCalendarPresets {
  /// The design of a calendar widget: the view the operator picked, laid out for every size class.
  public static func design(id: String, name: String = "Calendar", options: WidgetCalendarOptions) -> WidgetDesign {
    // The preset is data this file wrote: a failure here is a bug the specs catch, never a runtime state.
    guard let design = try? JSONDecoder.widget().decode(WidgetDesign.self, from: Data(document(id: id, name: name, options: options).utf8))
    else { return WidgetDesign(id: id, name: name, families: [.small], sources: [], sizes: [:]) }
    return design
  }

  /// The preset as the JSON document the hub stores.
  public static func document(id: String, name: String = "Calendar", options: WidgetCalendarOptions) -> String {
    """
      {"version":2,"place":"home","id":"\(id)","name":"\(name)",
       "families":["small","medium","large","accessoryRectangular","accessoryCircular","accessoryInline"],
       "sources":[{"key":"cal","kind":"calendar","calendar":\(encode(options))}],
       "style":{"icon":"calendar"},"tap":"open-app",
       "sizes":{
        "small":\(tree(options.view, .small, weekNumbers: options.weekNumbers, accent: options.accent)),
        "medium":\(tree(options.view, .medium, weekNumbers: options.weekNumbers, accent: options.accent)),
        "large":\(tree(options.view, .large, weekNumbers: options.weekNumbers, accent: options.accent)),
        "accessoryRectangular":\(rectangular),
        "accessoryCircular":\(circular),
        "accessoryInline":\(inline)}}
      """
  }

  private static func encode(_ options: WidgetCalendarOptions) -> String {
    guard let data = try? JSONEncoder().encode(options), let text = String(data: data, encoding: .utf8) else { return "{}" }
    return text
  }

  /// The inks the accent changes. The primary accent is the look the widget always had (muted chevrons, a foreground
  /// title, a primary today circle), so it keeps those words; any other accent paints all three in its own role.
  private struct Look {
    let accent: CalendarTint

    var circle: String { accent.rawValue }
    var chevron: String { accent == .primary ? "muted" : accent.rawValue }
    var title: String { accent == .primary ? "foreground" : accent.rawValue }
  }

  private static func tree(_ view: CalendarViewKind, _ size: CalendarSize, weekNumbers: Bool = true, accent: CalendarTint = .primary) -> String {
    let compact = size == .small
    let look = Look(accent: accent)
    switch size.effective(view) {
    case .agenda: return agenda(limit: size == .small ? 4 : (size == .medium ? 5 : 12), compact: compact, look)
    case .week: return week(events: size == .medium ? 3 : 8, compact: compact, look)
    case .day: return day(allDay: size == .small ? 1 : 2, compact: compact, look)
    case .month: return month(weekNumbers: weekNumbers, look)
    }
  }

  // MARK: Pieces

  private static func text(_ bind: String, size: String = "s", weight: String = "regular", ink: String = "foreground", extra: String = "") -> String {
    #"{"kind":"text","bind":"\#(bind)","size":"\#(size)","weight":"\#(weight)","ink":"\#(ink)"\#(extra)}"#
  }

  /// A text with no data behind it: it reserves its `extra` (a width) and draws nothing.
  private static func blank(size: String, extra: String) -> String {
    #"{"kind":"text","text":"","size":"\#(size)"\#(extra)}"#
  }

  /// A previous / next arrow: an icon a size up from the title's pill text, in a box that pads it to a comfortable tap
  /// target (the icon size plus the padding on each side).
  private static func chevron(_ action: String, _ key: String, _ look: Look, size: String = "m", pad: String = "s") -> String {
    """
    {"kind":"button","action":"\(action)","child":{"kind":"row","pad":"\(pad)","children":[
     {"kind":"icon","key":"\(key)","size":"\(size)","ink":"\(look.chevron)"}]}}
    """
  }

  /// The title row. The sizes the room has: the title with Today and both chevrons on its right (previous, Today, next),
  /// or, in a small box, the title between the two chevrons with Today on the title itself.
  private static func header(compact: Bool, _ look: Look) -> String {
    if compact {
      return """
        {"kind":"row","space":"s","align":"center","children":[
         \(chevron("calendar.previous", "chevron-left", look, size: "s", pad: "xs")),
         {"kind":"spacer"},
         {"kind":"button","action":"calendar.today","child":\(text("cal.title", size: "s", weight: "semibold", ink: look.title, extra: #","shrink":true"#))},
         {"kind":"spacer"},
         \(chevron("calendar.next", "chevron-right", look, size: "s", pad: "xs"))]}
        """
    }
    return """
      {"kind":"row","space":"s","align":"center","children":[
       \(text("cal.title", size: "m", weight: "semibold", ink: look.title, extra: #","shrink":true"#)),
       {"kind":"spacer"},
       \(chevron("calendar.previous", "chevron-left", look)),
       {"kind":"button","action":"calendar.today","child":
        {"kind":"row","pad":"xs","shape":"capsule","soft":true,"fillBind":"cal.todayPillInk","children":[
         \(text("cal.todayLabel", size: "xs", weight: "semibold", extra: #","inkBind":"cal.todayPillInk""#))]}},
       \(chevron("calendar.next", "chevron-right", look))]}
      """
  }

  /// The note under the content ("showing the saved copy"): small, at the bottom edge.
  private static let banner = text("cal.banner", size: "xxs", ink: "warning")

  private static let push = #"{"kind":"spacer"}"#

  /// The root of a calendar tree: it takes the whole widget, from the top-left, so nothing is centred in empty bands.
  private static func column(_ children: [String], pad: String = "none") -> String {
    #"{"kind":"column","pad":"\#(pad)","space":"xs","grow":true,"stretch":true,"children":[\#(children.joined(separator: ","))]}"#
  }

  /// One event as a chip: the calendar's colour as a soft fill, the title cut with an ellipsis at one size. In the week it
  /// opens its event; in the month the whole day cell is the link, and a link never nests in another.
  private static func chip(linked: Bool) -> String {
    """
    {"kind":"row","grow":true,"fillBind":"$.color","soft":true,"shape":"rect"\(linked ? #","linkBind":"$.link""# : ""),"children":[
     \(text("$.title", size: "xxs", weight: "medium", extra: #","grow":true"#))]}
    """
  }

  /// A day number; today is a filled circle in the accent.
  private static func dayHead(_ look: Look) -> String {
    """
    {"kind":"row","align":"center","pad":"xs","fill":"\(look.circle)","fillIf":"$.today","shape":"circle","children":[
     \(text("$.label", size: "xs", weight: "medium", extra: #","inkBind":"$.todayInk","width":2,"align":"center""#))]}
    """
  }

  private static func more(_ bind: String = "$.moreText") -> String { text(bind, size: "xxs", weight: "semibold", ink: "muted") }

  private static func agenda(limit: Int, compact: Bool, _ look: Look) -> String {
    column([
      header(compact: compact, look),
      """
      {"kind":"list","of":"cal.rows","axis":"column","space":"xs","limit":\(limit),"dimWhileBusy":true,
       "item":{"kind":"row","space":"xs","align":"center","linkBind":"$.link","children":[
         {"kind":"swatch","ink":"data","size":"xs"},
         \(text("$.when", size: "xs", ink: "muted")),
         \(text("$.title", size: "xs", weight: "medium"))]},
       "overflow":\(more()),
       "empty":\(text("cal.emptyText", ink: "muted"))}
      """,
      push, banner,
    ])
  }

  /// A column per day: the weekday and the date (today a filled circle), then the day's events as chips.
  private static func week(events: Int, compact: Bool, _ look: Look) -> String {
    column([
      header(compact: compact, look),
      """
      {"kind":"list","of":"cal.days","axis":"row","space":"xs","limit":7,"grow":true,"stretch":true,"dimWhileBusy":true,
       "item":{"kind":"column","space":"xs","align":"center","grow":true,"stretch":true,"children":[
         {"kind":"column","space":"xs","align":"center","linkBind":"$.link","children":[
          \(text("$.weekday", size: "xxs", weight: "semibold", ink: "muted")),
          \(dayHead(look))]},
         {"kind":"list","of":"$.events","axis":"column","space":"xs","limit":\(events),"grow":true,
          "item":\(chip(linked: true)),"overflow":\(more())}]}}
      """,
      banner,
    ])
  }

  /// The day on a time axis: the all-day events on top, the timed ones in columns where they overlap.
  private static func day(allDay: Int, compact: Bool, _ look: Look) -> String {
    column([
      header(compact: compact, look),
      """
      {"kind":"list","of":"cal.allDay","axis":"column","space":"none","limit":\(allDay),"dimWhileBusy":true,
       "item":{"kind":"row","space":"xs","align":"center","linkBind":"$.link","children":[
         {"kind":"swatch","ink":"data","size":"xs"},
         \(text("$.title", size: "xs", weight: "medium"))]},
       "overflow":\(more())}
      """,
      #"{"kind":"column","space":"none","dimWhileBusy":true,"children":[{"kind":"timeline","of":"cal.timeline","ticks":"cal.ticks","from":"cal.axisFrom","to":"cal.axisTo","now":"cal.axisNow","size":"xxs"}]}"#,
      banner,
    ])
  }

  /// The month: the header, one weekday letter per column, then the weeks, which share the height that is left. The ISO
  /// week number leads each week; its column is reserved in the header too, so the letters stay over the days.
  private static func month(weekNumbers: Bool, _ look: Look) -> String {
    let weekdays = """
      {"kind":"list","of":"cal.weekdays","axis":"row","space":"xs","limit":7,"grow":true,
       "item":\(text("$.label", size: "xxs", weight: "semibold", ink: "muted", extra: #","grow":true,"align":"center""#))}
      """
    let days = """
      {"kind":"list","of":"$.days","axis":"row","space":"xs","limit":7,"grow":true,"stretch":true,
       "item":{"kind":"column","space":"none","align":"center","dimUnless":"$.inPeriod","linkBind":"$.link","grow":true,"stretch":true,"children":[
         \(dayHead(look)),
         {"kind":"list","of":"$.events","axis":"column","space":"none","limit":3,"grow":true,
          "item":\(chip(linked: false)),"overflow":\(more())}]}}
      """
    // The number is centred vertically in its week: its box stretches to the row's height and centres what it holds. The
    // header's blank cell has the same padding and width, so the letters stay over the days.
    func padded(_ cell: String, centred: Bool = false) -> String {
      #"{"kind":"row","pad":"xs"\#(centred ? #","stretch":true,"align":"center""# : ""),"children":[\#(cell)]}"#
    }
    let headerCells = (weekNumbers ? [padded(blank(size: "xxs", extra: #","width":3"#))] : []) + [weekdays]
    let weekCells =
      (weekNumbers
        ? [padded(text("$.weekNumber", size: "xxs", weight: "medium", ink: "subtle", extra: #","width":3,"align":"end""#), centred: true)]
        : []) + [days]
    return column([
      header(compact: false, look),
      #"{"kind":"row","space":"xs","children":[\#(headerCells.joined(separator: ","))]}"#,
      """
      {"kind":"list","of":"cal.weeks","axis":"column","space":"xs","limit":6,"grow":true,"stretch":true,"dimWhileBusy":true,
       "item":{"kind":"row","space":"xs","stretch":true,"children":[\(weekCells.joined(separator: ","))]}}
      """,
      banner,
    ])
  }

  // MARK: The lock screen

  /// The next event big (its title, then its span and when it starts), the one after it on a single line, and how many of
  /// today's events are left out. `cal.first` and `cal.second` hold one item each so the two can be styled apart.
  private static let rectangular = """
    {"kind":"column","space":"none","grow":true,"stretch":true,"children":[
     {"kind":"list","of":"cal.first","axis":"column","space":"none","limit":1,
      "item":{"kind":"column","space":"none","children":[
        \(text("$.title", size: "m", weight: "semibold", extra: #","shrink":true"#)),
        \(text("$.detail", size: "s", ink: "muted", extra: #","shrink":true"#))]},
      "empty":\(text("cal.emptyText", size: "xs", ink: "muted"))},
     {"kind":"list","of":"cal.second","axis":"column","space":"none","limit":1,
      "item":\(text("$.compact", size: "s", extra: #","shrink":true"#))},
     {"kind":"column","space":"none","showIf":"cal.moreToday","children":[\(text("cal.moreTodayText", size: "xs", ink: "muted"))]}]}
    """

  /// The day of the month under its weekday.
  private static let circular = """
    {"kind":"column","space":"none","align":"center","children":[
     \(text("cal.weekdayName", size: "xs", ink: "muted")),
     \(text("cal.dayNumber", size: "xl", weight: "semibold"))]}
    """

  private static let inline = """
    {"kind":"list","of":"cal.upcoming","axis":"row","space":"s","limit":1,
     "item":{"kind":"row","space":"s","children":[\(text("$.whenNext")),\(text("$.title", extra: #","shrink":true"#))]},
     "empty":\(text("cal.emptyText"))}
    """
}
