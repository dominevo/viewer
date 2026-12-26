import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The address of a whole Devices widget (planning#1422).
public enum LevelWidgetPage {
  /// A small widget ignores a `Link` and takes one address for everything that is not an intent: with none, a button that opens the
  /// device's page opens the app instead. The address is the page of the one device it draws (the container's, for a stand-in),
  /// without a prompt: it cannot tell Open from Close. nil for a larger widget, whose buttons have a link each.
  public static func url(size: LevelWidgetSize, devices: [LevelDevice], scheme: String) -> URL? {
    guard size == .small, let tile = devices.first?.tile, case .device(let id) = tile.ref else { return nil }
    return WidgetDeepLink.url(for: WidgetCommand(ref: .device(id), action: LevelData.openAction, choiceFrom: tile.choiceFrom), scheme: scheme)
  }
}
