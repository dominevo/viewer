import Foundation

/// One server a widget can be bound to (planning#1391): the slot it is registered under and the name the picker shows.
public struct WidgetServerOption: Equatable, Sendable {
  public let slot: String
  public let name: String
  public init(slot: String, name: String) {
    self.slot = slot
    self.name = name
  }
}

/// Which server each widget reads (planning#1391). A widget carries its own server; one that names none reads the server
/// the app is on (the slot the design list is stamped with), which is what every widget did before the parameter existed.
public enum WidgetServer {
  /// The slot a widget reads with: its own pick, else the one the app stamped. nil: unstamped, the first usable slot.
  /// A picked slot is NEVER replaced by the active one: when it has no credential the widget shows nothing.
  public static func preferredSlot(picked: String?, active: String?) -> String? {
    guard let picked, !picked.isEmpty else { return active }
    return picked
  }

  /// The credential a widget reads with: its own server's, else (no server picked) the active one's. A picked server whose
  /// slot has no usable credential yields nil, never the active server's: that would show another hub's devices.
  public static func pick(
    picked: String?, active: String?, slots: [PushSlot], read: (PushSlot) -> ApiCredentials?, now: Date
  ) -> (slot: PushSlot, credentials: ApiCredentials)? {
    let preferred = preferredSlot(picked: picked, active: active).map { PushSlot(id: $0) }
    return WidgetCredentialPick.pick(preferred: preferred, slots: slots, read: read, now: now)
  }

  /// The servers that have a usable credential, the same test the widgets read with (`WidgetCredentialPick`), the active one
  /// first. Named by the endpoint's host (the app group keeps no server name); two servers on one host get a number.
  public static func options(
    slots: [PushSlot], active: String?, read: (PushSlot) -> ApiCredentials?, now: Date
  ) -> [WidgetServerOption] {
    var usable: [(slot: PushSlot, host: String)] = []
    for slot in slots {
      guard let credentials = read(slot), !credentials.isExpired(at: now) else { continue }
      usable.append((slot, credentials.endpoint.host ?? ""))
    }
    usable.sort { ($0.slot.id == active ? 0 : 1) < ($1.slot.id == active ? 0 : 1) }
    var seen: [String: Int] = [:]
    let total = Dictionary(usable.map { ($0.host, 1) }, uniquingKeysWith: +)
    return usable.map { entry in
      let base = entry.host.isEmpty ? "Server" : entry.host
      seen[entry.host, default: 0] += 1
      let name = (total[entry.host] ?? 1) > 1 ? "\(base) (\(seen[entry.host] ?? 1))" : base
      return WidgetServerOption(slot: entry.slot.id, name: name)
    }
  }
}
