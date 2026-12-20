import Foundation

/// The design list in the App Group container: the app writes what the hub holds, the widget extension reads it to
/// offer the designs and to draw one. Same placement as `WatchComplicationStore`.
public struct WidgetDesignStore {
  public static let fileName = "widget-designs.json"
  private let url: URL

  public init(directory: URL) { url = directory.appendingPathComponent(Self.fileName) }

  /// The store in the App Group container the Info.plist names, nil when the bundle has none.
  public static func appGroup(bundle: Bundle = .main) -> WidgetDesignStore? {
    guard let group = bundle.object(forInfoDictionaryKey: PushKitConfig.Key.appGroup) as? String, !group.isEmpty,
      let directory = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
    else { return nil }
    return WidgetDesignStore(directory: directory)
  }

  /// An absent or unreadable file is an empty list: a widget then asks to pick a design, it never fails.
  public func load() -> WidgetDesignList { read().list ?? WidgetDesignList(designs: []) }

  /// What the file holds, with the reason when it holds nothing: the widget logs it (a reason, never a name).
  public func read() -> WidgetDesignRead {
    guard let data = try? Data(contentsOf: url) else { return .noFile }
    guard let list = WidgetDesignList.decode(data) else { return .unreadable }
    return list.designs.isEmpty ? .empty(list) : .designs(list)
  }

  @discardableResult
  public func save(_ list: WidgetDesignList) -> Bool {
    guard let data = list.encode() else { return false }
    return (try? data.write(to: url, options: .atomic)) != nil
  }

  public func design(id: String) -> WidgetDesign? { load().designs.first { $0.id == id } }
}
