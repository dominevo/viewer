import Foundation

/// The address of the hub a notification came from, for the watch (planning#1550). The hub writes its own address in a push
/// only beside a typed action, and a rule's buttons, the alarm's too, are none: they carry a code and nothing else. The phone
/// knows it all the same. The key that opened the push belongs to one registration, and that registration holds the `publicEndpoint` its hub
/// gave it, the same one the hub gives a watch when it pairs. So the phone's service extension writes it, and no hub changes.
public enum NotificationHub {
  /// The `userInfo` value to set. `openedBy` is the slot whose key opened the push: nothing else says whose hub it is, and an
  /// unsealed push only suggests one.
  public static func userInfoValue(for payload: PushPayload, openedBy: PushSlot?, endpoint: (PushSlot) -> String?) -> String? {
    guard payload.actions.contains(where: { $0.type == .rule }), let openedBy, let address = endpoint(openedBy),
      let url = URL(string: address), url.scheme == "https", url.host != nil
    else { return nil }
    return address
  }

  /// What the push names itself, else what the phone wrote.
  public static func address(in userInfo: [AnyHashable: Any]) -> String? {
    userInfo[PushKitUserInfo.hub] as? String ?? userInfo[PushKitUserInfo.slotHub] as? String
  }
}
