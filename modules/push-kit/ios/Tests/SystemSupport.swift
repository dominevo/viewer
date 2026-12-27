import Foundation
import XCTest

@testable import PushKitCore

/// The hub's answers as its own document spells them, and what the specs change in them.
enum SystemFixture {
  static func raw(_ name: String) throws -> [String: Any] {
    let url = try XCTUnwrap(Bundle.module.url(forResource: name, withExtension: "json", subdirectory: "Fixtures/system"))
    return try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
  }

  static func body(_ json: [String: Any]) throws -> Data {
    try JSONSerialization.data(withJSONObject: ["result": ["data": ["json": json]]])
  }

  /// `raw` with the value at `path` replaced (`NSNull()` for null).
  static func with(_ raw: [String: Any], _ path: String..., value: Any?) -> [String: Any] {
    set(raw, path[...], value)
  }

  private static func set(_ raw: [String: Any], _ path: ArraySlice<String>, _ value: Any?) -> [String: Any] {
    guard let head = path.first else { return raw }
    var next = raw
    if path.count == 1 { next[head] = value } else { next[head] = set(raw[head] as? [String: Any] ?? [:], path.dropFirst(), value) }
    return next
  }

  static let checked = Date(timeIntervalSince1970: 1_766_869_200)
  static let utc = TimeZone(identifier: "UTC") ?? .current

  static func faces(_ now: Date = checked.addingTimeInterval(60), _ language: String = "it") -> SystemFaces {
    SystemFaces(words: SystemWords(languages: [language], locale: Locale(identifier: language == "it" ? "it_IT" : "en_GB"), timeZone: utc), now: now)
  }

  /// `count` batteries, the first the lowest.
  static func batteries(_ count: Int, total: Int? = nil, unread: Int = 0) throws -> [String: Any] {
    let rows: [[String: Any]] = (0..<count).map {
      ["deviceId": 100 + $0, "name": "Device \($0)", "place": "Room", "item": NSNull(), "level": ["value": 4 + $0 % 16, "unit": "%"], "word": "low", "since": NSNull()]
    }
    return with(
      try raw("attention"), "families", "batteries",
      value: ["state": "read", "threshold": 20, "total": total ?? count, "unread": unread, "rows": rows] as [String: Any])
  }

  static func cameras(_ count: Int, stopped: Int = 1, waiting: Int = 0, unread: Int = 0) throws -> [String: Any] {
    let rows: [[String: Any]] = (0..<count).map { index in
      let state = index < stopped ? "stopped" : index < stopped + waiting ? "waiting" : index < stopped + waiting + unread ? "unread" : "recording"
      return ["deviceId": 200 + index, "name": "Camera \(index)", "state": state, "stoppedSince": state == "stopped" ? 1_766_862_000_000 : NSNull(), "daysKept": 14]
    }
    return with(
      try raw("recordings"), "cameras",
      value: [
        "state": "read", "total": count, "recording": count - stopped - waiting - unread, "stopped": stopped, "waiting": waiting, "unread": unread, "rows": rows,
      ] as [String: Any])
  }

  static func answer(_ method: SystemQuery.Method, _ raw: [String: Any]) throws -> SystemAnswer {
    try XCTUnwrap(SystemWire.answer(method, raw: raw))
  }
}
