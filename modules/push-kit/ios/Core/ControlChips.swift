import Foundation

/// The second tap a dangerous chip needs (lock, cover, siren): the first arms it, the second within
/// `window` runs it. Arming another chip, or letting the window pass, disarms the first. The clock is passed
/// in, so there is no timer here; the view only repaints when the window ends.
public struct ConfirmArm: Equatable {
  public static let window: TimeInterval = 3

  public enum Tap: Equatable {
    case armed
    case run
  }

  private var armedKey: String?
  private var armedAt = Date.distantPast

  public init() {}

  public mutating func tap(key: String, needsConfirm: Bool, now: Date) -> Tap {
    guard needsConfirm else {
      armedKey = nil
      return .run
    }
    if isArmed(key: key, now: now) {
      armedKey = nil
      return .run
    }
    armedKey = key
    armedAt = now
    return .armed
  }

  public func isArmed(key: String, now: Date) -> Bool {
    armedKey == key && now.timeIntervalSince(armedAt) <= ConfirmArm.window
  }

  public mutating func reset() { armedKey = nil }
}

/// One chip of the row, ready to draw.
public struct ControlChip: Equatable {
  public let key: String
  public let title: String
  /// "On", "Locked": what the device is now; nil for an action.
  public let state: String?
  /// What a tap does ("Unlock"); nil for a state-only chip.
  public let verb: String?
  public let needsConfirm: Bool
  /// The hub says a locked phone may not drive this device (`guarded` on the entry): a padlock badge, and no run while locked.
  public let guarded: Bool
  public let target: CameraControls.Target?
  /// The device family ("lock", "light"…), "action" for an action: the guard rule reads it, never the glyph.
  public let family: String
  /// The device the chip stands for; nil for an action.
  public let deviceID: Int?
  /// The hub's icon-catalog key for the glyph (`ik`); nil when the hub sent none.
  public let iconKey: String?
  /// The raw state value ("on", "locked"…); nil when unknown or for an action.
  public let rawState: String?
  /// The temperatures of a climate or water heater; nil for everything else.
  public let thermal: CameraControls.Thermal?

  public init(
    key: String, title: String, state: String?, verb: String?, needsConfirm: Bool, guarded: Bool,
    target: CameraControls.Target?, family: String, deviceID: Int?, iconKey: String?, rawState: String?,
    thermal: CameraControls.Thermal? = nil
  ) {
    self.key = key
    self.title = title
    self.state = state
    self.verb = verb
    self.needsConfirm = needsConfirm
    self.guarded = guarded
    self.target = target
    self.family = family
    self.deviceID = deviceID
    self.iconKey = iconKey
    self.rawState = rawState
    self.thermal = thermal
  }

  public var isEnabled: Bool { target != nil }
  public var isActive: Bool { ControlGlyph.isActive(state: rawState) }
  public var isGuarded: Bool { needsConfirm || guarded }
  /// What the cell's second line says at rest: the verb, else the state.
  public var actionLine: String? { verb ?? state }

  /// The temperature line between the name and the action line (planning#1524); nil when there is nothing to print.
  public func temperatureLine(
    locale: Locale = .current, preferredLanguages: [String] = Locale.preferredLanguages
  ) -> ThermalLine.Text? {
    ThermalLine.line(thermal, state: rawState, locale: locale, preferredLanguages: preferredLanguages)
  }
}

/// Entries to chips, and the texts the row shows. Two languages, like `FallbackText`: the extension has no catalog.
public enum ControlChips {
  public enum Label { case confirm, openApp, refreshing, unlockToUse, protected, controlsUnavailable }

  /// Actions that ask for input are the app's; a device with no control is shown as state only.
  public static func chips(from entries: [CameraControls.Entry], preferredLanguages: [String] = Locale.preferredLanguages)
    -> [ControlChip]
  {
    entries.compactMap { entry in
      switch entry {
      case .action(let action):
        guard !action.needsInput else { return nil }
        return ControlChip(
          key: "action:\(action.actionID)", title: action.name, state: nil, verb: nil, needsConfirm: false, guarded: false,
          target: .action(id: action.actionID), family: "action", deviceID: nil, iconKey: ControlIcon.actionKey,
          rawState: nil)
      case .device(let device):
        return ControlChip(
          key: "device:\(device.deviceID)", title: device.name,
          state: device.state.map { stateText($0, preferredLanguages) },
          verb: device.control.map { verbText($0, preferredLanguages) },
          needsConfirm: device.confirm, guarded: device.guarded,
          target: device.control.map { .device(id: device.deviceID, control: $0.actionID) },
          family: device.family, deviceID: device.deviceID, iconKey: device.iconKey, rawState: device.state,
          thermal: device.thermal)
      }
    }
  }

  private static func italian(_ languages: [String]) -> Bool {
    languages.first.map { $0.lowercased().hasPrefix("it") } ?? false
  }

  static func stateText(_ value: String, _ languages: [String]) -> String {
    let it = italian(languages)
    switch value {
    case "on": return it ? "Acceso" : "On"
    case "off": return it ? "Spento" : "Off"
    case "locked": return it ? "Bloccata" : "Locked"
    case "unlocked": return it ? "Sbloccata" : "Unlocked"
    case "open": return it ? "Aperto" : "Open"
    case "closed": return it ? "Chiuso" : "Closed"
    case "active": return it ? "Attiva" : "Active"
    case "idle": return it ? "Inattiva" : "Idle"
    default: return value
    }
  }

  /// By vocabulary action id (stable); the hub's English label when this build does not know the id.
  static func verbText(_ control: CameraControls.Control, _ languages: [String]) -> String {
    let it = italian(languages)
    switch control.actionID {
    case "lock.lock": return it ? "Blocca" : "Lock"
    case "lock.unlock": return it ? "Sblocca" : "Unlock"
    case "cover.open": return it ? "Apri" : "Open"
    case "cover.close": return it ? "Chiudi" : "Close"
    case "siren.trigger": return it ? "Attiva" : "Trigger"
    case "siren.stop": return it ? "Ferma" : "Stop"
    case "switch.toggle": return it ? "Commuta" : "Toggle"
    case "button.press": return it ? "Premi" : "Press"
    // A climate or water heater toggles between off and its last running mode: the hub picks that mode, the id is all.
    case "climate.off", "waterHeater.off": return it ? "Spegni" : "Turn off"
    case "climate.mode", "waterHeater.mode": return it ? "Accendi" : "Turn on"
    default: return control.label
    }
  }

  public static func text(_ label: Label, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    let it = italian(preferredLanguages)
    switch label {
    case .confirm: return it ? "Tocca ancora per confermare" : "Tap again to confirm"
    case .openApp: return it ? "Apri nell'app" : "Open in app"
    case .refreshing: return it ? "Aggiornamento…" : "Updating…"
    case .protected: return it ? "Protetto" : "Protected"
    case .unlockToUse: return it ? "Sblocca per usare" : "Unlock to use"
    case .controlsUnavailable: return it ? "Comandi non disponibili" : "Controls unavailable"
    }
  }

  public static func text(for refusal: CameraControls.Refusal, preferredLanguages: [String] = Locale.preferredLanguages)
    -> String
  {
    let it = italian(preferredLanguages)
    switch refusal {
    case .notLinked: return it ? "Non più collegato a questa camera" : "No longer linked to this camera"
    case .noAccess: return it ? "Non hai accesso" : "You do not have access"
    case .phoneLocked: return text(.unlockToUse, preferredLanguages: preferredLanguages)
    case .unavailable: return it ? "Non disponibile ora" : "Not available now"
    }
  }
}
