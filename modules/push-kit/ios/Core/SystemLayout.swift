import Foundation

// How many rows of a system widget fit, in how many columns, and what a page holds (planning#1667). Every row is shown: a list
// that does not fit turns pages. Pure numbers; `SystemWidgetView` gives each row its share of the height.

public struct SystemPlan: Equatable, Sendable {
  public let columns: Int
  /// Rows of a column the height is divided by: a page that is not full keeps the row height of a full one.
  public let slots: Int
  /// Rows of one page.
  public let perPage: Int
  /// The room (or how long, in full words) fits beside the name.
  public let roomy: Bool
  /// The value follows the name instead of standing at the far edge: few rows of a small widget.
  public let beside: Bool

  public init(columns: Int, slots: Int, perPage: Int, roomy: Bool, beside: Bool = false) {
    self.columns = columns
    self.slots = slots
    self.perPage = perPage
    self.roomy = roomy
    self.beside = beside
  }

  public func pages(_ rows: Int) -> Int { max(1, (rows + perPage - 1) / perPage) }

  /// Batteries, consumables and offline devices: small up to 7, medium 7 with the room or 14 in two columns, large 15.
  /// `told`: a small widget that also has a line to say (rows not read, an old answer) keeps the rows legible above it and the arrow.
  public static func devices(_ rows: Int, _ size: WidgetSizeClass, told: Bool = false) -> SystemPlan {
    switch size {
    case .medium, .m:
      if rows <= 7 { return SystemPlan(columns: 1, slots: max(rows, 3), perPage: 7, roomy: true) }
      if rows <= 14 { return SystemPlan(columns: 2, slots: 7, perPage: 14, roomy: false) }
      return SystemPlan(columns: 2, slots: 6, perPage: 12, roomy: false)
    case .large, .l:
      return SystemPlan(columns: 1, slots: rows <= 15 ? max(rows, 8) : 15, perPage: 15, roomy: true)
    default:
      if rows <= 7 { return SystemPlan(columns: 1, slots: max(rows, 3), perPage: 7, roomy: false, beside: rows <= 4) }
      let perPage = told ? 5 : 6
      return SystemPlan(columns: 1, slots: perPage, perPage: perPage, roomy: false)
    }
  }

  /// Cameras: medium 10 with the space bar, else 8 a page; large 10 with every storage, else 24 a page.
  public static func cameras(_ rows: Int, _ size: WidgetSizeClass) -> SystemPlan {
    if size == .large || size == .l {
      if rows <= 10 { return SystemPlan(columns: 1, slots: max(rows, 6), perPage: 10, roomy: true) }
      return SystemPlan(columns: 2, slots: 12, perPage: 24, roomy: false)
    }
    if rows <= 5 { return SystemPlan(columns: 1, slots: max(rows, 3), perPage: 5, roomy: true) }
    if rows <= 10 { return SystemPlan(columns: 2, slots: 5, perPage: 10, roomy: false) }
    return SystemPlan(columns: 2, slots: 4, perPage: 8, roomy: false)
  }

  /// Nodes, each with its two bars: medium 6, large 8 above the analysis figures.
  public static func nodes(_ rows: Int, _ size: WidgetSizeClass) -> SystemPlan {
    let fits = size == .large || size == .l ? 8 : 6
    if rows <= fits { return SystemPlan(columns: 1, slots: max(rows, 4), perPage: fits, roomy: true) }
    return SystemPlan(columns: 1, slots: fits - 1, perPage: fits - 1, roomy: true)
  }
}

/// The page a widget is on: the arrow only counts, so any number (and one kept while the list got shorter) falls on a page.
public enum SystemPaging {
  public static func page(_ offset: Int, of count: Int) -> Int {
    guard count > 1 else { return 0 }
    let rest = offset % count
    return rest < 0 ? rest + count : rest
  }

  /// The key the arrow's position is kept under, in the store the calendar's arrows use.
  public static func key(_ designId: String) -> String { "system:" + designId }
}

/// The three families of "everything together", cut into pages of a large widget. A family's title costs two lines, its rows
/// stand two to a line; a family that does not fit goes on under its own title on the next page.
public enum SystemSections {
  public struct Slice: Equatable, Sendable {
    public let family: Int
    public let rows: Range<Int>

    public init(family: Int, rows: Range<Int>) {
      self.family = family
      self.rows = rows
    }
  }

  static let titleCost = 2
  /// The lines of a page: a page with an arrow has two fewer.
  static let whole = 18
  static let paged = 16

  public static func pages(_ counts: [Int]) -> [[Slice]] {
    let one = cut(counts, room: whole)
    return one.count == 1 ? one : cut(counts, room: paged)
  }

  private static func cut(_ counts: [Int], room: Int) -> [[Slice]] {
    var pages: [[Slice]] = [[]]
    var left = room
    for (family, count) in counts.enumerated() {
      var next = 0
      repeat {
        let least = titleCost + (count > next ? 1 : 0)
        if left < least {
          pages.append([])
          left = room
        }
        let lines = min((count - next + 1) / 2, left - titleCost)
        let end = min(count, next + lines * 2)
        pages[pages.count - 1].append(Slice(family: family, rows: next..<end))
        left -= titleCost + lines
        next = end
      } while next < count
    }
    return pages
  }

  /// The lines a slice takes on its page.
  public static func cost(_ slice: Slice) -> Int { titleCost + (slice.rows.count + 1) / 2 }
}
