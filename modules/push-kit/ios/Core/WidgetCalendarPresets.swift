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
      {"version":2,"id":"\(id)","name":"\(name)",
       "families":["small","medium","large","accessoryRectangular","accessoryCircular","accessoryInline"],
       "sources":[{"key":"cal","kind":"calendar","calendar":\(encode(options))}],
       "style":{"icon":"calendar"},"tap":"open-app",
       "sizes":{
        "small":\(tree(options.view, .small)),
        "medium":\(tree(options.view, .medium)),
        "large":\(tree(options.view, .large)),
        "accessoryRectangular":\(rectangular),
        "accessoryCircular":\(circular),
        "accessoryInline":\(inline)}}
      """
  }

  private static func encode(_ options: WidgetCalendarOptions) -> String {
    guard let data = try? JSONEncoder().encode(options), let text = String(data: data, encoding: .utf8) else { return "{}" }
    return text
  }

  private static func tree(_ view: CalendarViewKind, _ size: CalendarSize) -> String {
    switch size.effective(view) {
    case .agenda: return agenda(limit: size == .small ? 4 : (size == .medium ? 5 : 12))
    case .week: return week(events: size == .medium ? 3 : 8)
    case .day: return day(allDay: size == .small ? 1 : 2)
    case .month: return month
    }
  }

  // MARK: Pieces

  private static func text(_ bind: String, size: String = "s", weight: String = "regular", ink: String = "foreground", extra: String = "") -> String {
    #"{"kind":"text","bind":"\#(bind)","size":"\#(size)","weight":"\#(weight)","ink":"\#(ink)"\#(extra)}"#
  }

  private static func chevron(_ action: String, _ key: String) -> String {
    #"{"kind":"button","action":"\#(action)","child":{"kind":"icon","key":"\#(key)","size":"s","ink":"muted"}}"#
  }

  /// The title row: previous, the period, Today, next.
  private static let header = """
    {"kind":"row","space":"s","align":"center","children":[
     \(chevron("calendar.previous", "chevron-left")),
     \(text("cal.title", size: "m", weight: "semibold", extra: #","shrink":true"#)),
     {"kind":"spacer"},
     {"kind":"button","action":"calendar.today","child":\(text("cal.todayLabel", size: "s", ink: "primary"))},
     \(chevron("calendar.next", "chevron-right"))]}
    """

  private static let banner = text("cal.banner", size: "xs", ink: "warning")

  private static func column(_ children: [String], pad: String = "m") -> String {
    #"{"kind":"column","pad":"\#(pad)","space":"xs","children":[\#(children.joined(separator: ","))]}"#
  }

  private static func agenda(limit: Int) -> String {
    column([
      header, banner,
      """
      {"kind":"list","of":"cal.rows","axis":"column","space":"xs","limit":\(limit),
       "item":{"kind":"row","space":"s","align":"center","children":[
         {"kind":"swatch","ink":"data","size":"s"},
         \(text("$.when", ink: "muted")),
         \(text("$.title", extra: #","shrink":true"#))]},
       "overflow":\(text("$.moreText", size: "xs", ink: "muted")),
       "empty":\(text("cal.emptyText", ink: "muted"))}
      """,
    ])
  }

  /// A column per day: the weekday and the date (today in the primary ink), then the day's events as coloured lines.
  private static func week(events: Int) -> String {
    column([
      header, banner,
      """
      {"kind":"list","of":"cal.days","axis":"row","space":"xs","limit":7,
       "item":{"kind":"column","space":"xs","grow":true,"children":[
         \(text("$.weekday", size: "xs", ink: "muted")),
         \(text("$.label", size: "xs", weight: "semibold", extra: #","inkBind":"$.todayInk""#)),
         {"kind":"list","of":"$.events","axis":"column","space":"none","limit":\(events),
          "item":\(text("$.title", size: "xs", ink: "data", extra: #","shrink":true"#)),
          "overflow":\(text("$.moreText", size: "xs", ink: "muted"))}]}}
      """,
    ])
  }

  /// The day on a time axis: the all-day events on top, the timed ones in columns where they overlap.
  private static func day(allDay: Int) -> String {
    column([
      header, banner,
      """
      {"kind":"list","of":"cal.allDay","axis":"column","space":"none","limit":\(allDay),
       "item":{"kind":"row","space":"s","align":"center","children":[
         {"kind":"swatch","ink":"data","size":"s"},
         \(text("$.title", extra: #","shrink":true"#))]},
       "overflow":\(text("$.moreText", size: "xs", ink: "muted"))}
      """,
      #"{"kind":"timeline","of":"cal.timeline","ticks":"cal.ticks","from":"cal.axisFrom","to":"cal.axisTo","now":"cal.axisNow","size":"xs"}"#,
    ], pad: "s")
  }

  private static let month = """
    {"kind":"column","pad":"s","space":"xs","children":[
     \(text("cal.title", size: "m", weight: "semibold")),
     {"kind":"list","of":"cal.weekdays","axis":"row","space":"xs","limit":7,
      "item":\(text("$.label", size: "xs", ink: "muted", extra: #","grow":true"#))},
     {"kind":"list","of":"cal.weeks","axis":"column","space":"xs","limit":6,
      "item":{"kind":"row","space":"xs","children":[
        \(text("$.weekNumber", size: "xs", ink: "subtle")),
        {"kind":"list","of":"$.days","axis":"row","space":"xs","limit":7,
         "item":{"kind":"column","space":"none","dimUnless":"$.inPeriod","grow":true,"children":[
           \(text("$.label", size: "xs", weight: "semibold", extra: #","inkBind":"$.todayInk""#)),
           {"kind":"list","of":"$.events","axis":"column","space":"none","limit":2,
            "item":\(text("$.title", size: "xs", ink: "data", extra: #","shrink":true"#)),
            "overflow":\(text("$.moreText", size: "xs", ink: "muted"))}]}}]}}]}
    """

  // MARK: The lock screen

  /// The next event, and the one after it.
  private static let rectangular = """
    {"kind":"list","of":"cal.upcoming","axis":"column","space":"none","limit":2,
     "item":{"kind":"column","space":"none","children":[
       \(text("$.title", size: "s", weight: "semibold", extra: #","shrink":true"#)),
       \(text("$.when", size: "xs", ink: "muted"))]},
     "empty":\(text("cal.emptyText", size: "xs", ink: "muted"))}
    """

  /// The day of the month under its weekday.
  private static let circular = """
    {"kind":"column","space":"none","align":"center","children":[
     \(text("cal.weekdayName", size: "xs", ink: "muted")),
     \(text("cal.dayNumber", size: "xl", weight: "semibold"))]}
    """

  private static let inline = """
    {"kind":"list","of":"cal.upcoming","axis":"row","space":"s","limit":1,
     "item":{"kind":"row","space":"s","children":[\(text("$.when")),\(text("$.title", extra: #","shrink":true"#))]},
     "empty":\(text("cal.emptyText"))}
    """
}
