import Foundation

/// Reads `NativeStrings` (generated from the `native` namespace of the app's locale files). The first preferred
/// language the table ships wins, English otherwise; a key no table holds answers the key itself, so a typo is
/// visible rather than empty. `{{name}}` placeholders take `values`.
public enum NativeText {
  public static func text(
    _ key: String, _ values: [String: String] = [:], preferredLanguages: [String] = Locale.preferredLanguages,
    tables: [String: [String: String]] = NativeStrings.tables
  ) -> String {
    var text = table(for: preferredLanguages, in: tables)[key] ?? tables["en"]?[key] ?? key
    for (name, value) in values { text = text.replacingOccurrences(of: "{{\(name)}}", with: value) }
    return text
  }

  static func table(for preferredLanguages: [String], in tables: [String: [String: String]]) -> [String: String] {
    guard let first = preferredLanguages.first?.lowercased() else { return tables["en"] ?? [:] }
    let code = first.split(whereSeparator: { $0 == "-" || $0 == "_" }).first.map(String.init) ?? first
    return tables[code] ?? tables["en"] ?? [:]
  }
}
