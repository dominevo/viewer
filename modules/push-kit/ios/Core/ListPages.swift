import Foundation

// The arithmetic of a paged list (planning#1550): how many pages, which rows, where the arrows may go, and the words of the
// pager. Pure, so every surface that turns pages (the notification today, the watch next) turns them the same way. Pages are
// counted from 0; whatever page is asked for is clamped to one that exists.

public struct ListPages: Equatable, Sendable {
  /// The most rows a list is paged over (the hub refuses more).
  public static let maxRows = 200

  public let total: Int
  public let limit: Int

  public init(total: Int, limit: Int) {
    self.total = max(total, 0)
    self.limit = max(limit, 1)
  }

  /// At least one, so an empty list is on its first page.
  public var count: Int { max(1, total / limit + (total % limit == 0 ? 0 : 1)) }

  public func clamped(_ page: Int) -> Int { min(max(page, 0), count - 1) }

  /// The indexes of the rows on `page`; the last page may be short.
  public func rows(on page: Int) -> Range<Int> {
    let first = clamped(page) * limit
    return first..<min(first + limit, total)
  }

  public func canGoBack(from page: Int) -> Bool { clamped(page) > 0 }

  public func canGoForward(from page: Int) -> Bool { clamped(page) < count - 1 }
}

/// The page each paged list of a content is on, by `DrawPages.key`. It outlives the drawing of the content: one read again
/// finds its page, clamped to the rows it has now; `ListPageBook()` is a content opened anew.
public struct ListPageBook: Equatable, Sendable {
  private var pages: [String: Int] = [:]

  public init() {}

  public func page(of key: String, in list: ListPages) -> Int { list.clamped(pages[key] ?? 0) }

  /// Moves one list by `step` pages from the page it shows, never past either end.
  public mutating func turn(_ key: String, by step: Int, in list: ListPages) {
    pages[key] = list.clamped(page(of: key, in: list) + step)
  }
}

/// The pager's own words, in the phone's language.
public struct ListPagerWords: Equatable, Sendable {
  let languages: [String]

  public init(languages: [String] = Locale.preferredLanguages) { self.languages = languages }

  /// "1–4 of 9"; a page of one row is "9 of 9".
  public func range(_ page: Int, in list: ListPages) -> String { text("list.range", page, list) }

  /// The range as a screen reader says it.
  public func spokenRange(_ page: Int, in list: ListPages) -> String { text("list.rangeSpoken", page, list) }

  public var previous: String { NativeText.text("list.previous", preferredLanguages: languages) }
  public var next: String { NativeText.text("list.next", preferredLanguages: languages) }

  private func text(_ key: String, _ page: Int, _ list: ListPages) -> String {
    let rows = list.rows(on: page)
    let first = rows.isEmpty ? 0 : rows.lowerBound + 1
    return NativeText.text(
      rows.count > 1 ? key : "list.single", ["first": "\(first)", "last": "\(rows.upperBound)", "total": "\(list.total)"],
      preferredLanguages: languages)
  }
}
