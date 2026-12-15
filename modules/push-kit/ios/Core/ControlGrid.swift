import Foundation

/// The wrapping grid of the control cells under the tile strip: how many columns fit, how tall it gets.
/// Pure arithmetic, so the extension's height can be computed before any layout pass runs.
public enum ControlGrid {
  public static let minCellWidth: Double = 104
  public static let columnGap: Double = 10
  public static let rowGap: Double = 6
  /// The row height at the default text size; the view scales it with Dynamic Type and passes the result in.
  public static let rowHeight: Double = 52
  /// A scaled row never grows past this many times the default, so the grid stays inside the notification.
  public static let maxRowScale: Double = 1.6

  /// `scaled` is the row height after Dynamic Type; never below the default, never above the cap.
  public static func clampedRowHeight(scaled: Double) -> Double {
    min(max(scaled, rowHeight), rowHeight * maxRowScale)
  }
  public static let horizontalPadding: Double = 14
  public static let verticalPadding: Double = 4

  /// As many columns as fit at `width` (3 on a phone, 2 when they do not), never fewer than one.
  public static func columns(width: Double) -> Int {
    let usable = width - 2 * horizontalPadding
    guard usable > 0 else { return 1 }
    return max(1, Int(((usable + columnGap) / (minCellWidth + columnGap)).rounded(.down)))
  }

  /// Width of one cell: the columns share the usable width after the gaps.
  public static func cellWidth(width: Double, columns: Int) -> Double {
    let usable = width - 2 * horizontalPadding - columnGap * Double(columns - 1)
    return max(0, usable / Double(columns))
  }

  /// Height of the grid for `count` cells; 0 when there are none (the grid is hidden then).
  public static func height(count: Int, width: Double, rowHeight: Double = ControlGrid.rowHeight) -> Double {
    guard count > 0 else { return 0 }
    let rows = (count + columns(width: width) - 1) / columns(width: width)
    return Double(rows) * rowHeight + Double(rows - 1) * rowGap + 2 * verticalPadding
  }
}

/// What a cell draws as its glyph, and whether the control is security-sensitive.
public enum ControlGlyph {
  /// Device states that read as "engaged": the glyph is filled for these, outlined for the rest.
  public static let activeStates: Set<String> = ["on", "open", "unlocked", "active"]

  public static func isActive(state: String?) -> Bool { state.map(activeStates.contains) ?? false }

  /// Families that ask for care whatever the hub's `confirm` flag says: a padlock badge, and no run while locked.
  /// A plain cover (blind, shutter) is not among them; the wire entry has no field that tells a gate or a garage
  /// door from a generic cover except `family` itself, so only those family values are guarded.
  public static let guardedFamilies: Set<String> = ["lock", "gate", "garage", "alarm"]

  public static func isGuarded(family: String, needsConfirm: Bool) -> Bool {
    needsConfirm || guardedFamilies.contains(family)
  }

  /// Family to (idle symbol, active symbol). Stopgap table: it is replaced by the vocabulary's codegen data.
  private static let symbols: [String: (idle: String, active: String)] = [
    "lock": ("lock", "lock.open"),
    "cover": ("door.garage.closed", "door.garage.open"),
    "garage": ("door.garage.closed", "door.garage.open"),
    "gate": ("door.left.hand.closed", "door.left.hand.open"),
    "siren": ("light.beacon.max", "light.beacon.max.fill"),
    "alarm": ("light.beacon.max", "light.beacon.max.fill"),
    "switch": ("power", "power"),
    "light": ("lightbulb", "lightbulb.fill"),
    "button": ("hand.tap", "hand.tap"),
    "action": ("play", "play"),
  ]

  public static func symbol(family: String, active: Bool) -> String {
    let pair = symbols[family] ?? symbols["action"]!
    return active ? pair.active : pair.idle
  }
}

/// Whether the device is locked, from what the keychain answered for an item that is readable only while it is
/// unlocked. An extension has no `UIApplication.isProtectedDataAvailable`; this is the probe that is left.
public enum DeviceLock {
  /// `errSecSuccess` (0) and `errSecDuplicateItem` (-25299): readable, so unlocked. `errSecInteractionNotAllowed`
  /// (-25308): locked. Anything else says nothing, and is read as unlocked: the double tap still guards the run.
  public static func isLocked(keychainStatus: Int32) -> Bool { keychainStatus == -25308 }
}

/// What a tap on a cell does before the arm / run path.
public enum ControlTap {
  public enum Decision: Equatable {
    case openApp
    case proceed
  }

  /// A guarded control on a locked phone is the app's to run (its unlock is the check); the rest goes on to arm / run.
  public static func decide(guarded: Bool, locked: Bool) -> Decision { guarded && locked ? .openApp : .proceed }
}
