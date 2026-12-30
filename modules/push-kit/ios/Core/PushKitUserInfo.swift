import Foundation

/// Keys the service extension writes into `userInfo` for whoever handles the
/// notification later: the content extension and the app-side delegate.
public enum PushKitUserInfo {
  /// `[[String: Any]]`, one entry per button (see `ButtonRecord`).
  public static let buttons = "pushKitButtons"
  /// The URL a plain tap on the notification opens, when the payload named one.
  public static let tapURL = "pushKitTapURL"
  /// The https page of a LIVE attachment. The payload is sealed, so only the
  /// service extension can read it; the content extension gets it from here.
  public static let liveURL = "pushKitLiveURL"
  /// The hub path (`live/<dlv>`) of a LIVE_GRANT attachment; the content extension POSTs it.
  public static let liveGrantPath = "pushKitLiveGrantPath"
  /// `[[String: String]]`, only when the push has two live cameras (planning#1249): `{"path": "live/<dlv>[/2]", "name"?}`, the
  /// primary (the one in `liveGrantPath`) first.
  public static let liveCameras = "pushKitLiveCameras"
  /// `String`, what the notification opens on (`OpensOn`); absent when it opens as it always did.
  public static let opensOn = "pushKitOpensOn"
  /// The hub path (`controls/<dlv>`) of a CONTROLS_GRANT reference: the linked-device list and run.
  public static let controlsGrantPath = "pushKitControlsGrantPath"
  /// The hub path (`review/<dlv>`) of the sealed `review` reference: the notification's review set, read by the content extension.
  public static let reviewPath = "pushKitReviewPath"
  /// The hub path (`content/<dlv>`) of the sealed `content` reference: the area the app describes, read by the content extension.
  public static let contentPath = "pushKitContentPath"
  /// `Bool`: the text only says that content again (`ContentHandOver.bodyRepeats`).
  public static let bodyRepeatsContent = "pushKitBodyRepeatsContent"
  /// `[[String: String]]`, the ordered media of the push: `{"kind": "IMAGE|GIF|VIDEO|AUDIO", "path": "artifact:<id>"}` (see
  /// `MediaHandOver`), `GIF_PENDING|IMAGE_PENDING` for one the hub is still making. The first still is also the notification
  /// attachment.
  public static let media = "pushKitMedia"
  /// `[String: Any]`, what the hub said about the delivery itself (see `DeliveryHandOver`): `sentAt`, `ttl`, `kind`,
  /// `asleep`, `deviceId`, each present only when the payload carried it.
  public static let delivery = "pushKitDelivery"
  /// `[String: String]`, the resolved bucket face (`BucketIdentity.userInfoValue`): the content extension draws its icon.
  public static let bucket = "pushKitBucket"
  /// The catalog icon key the sealed `open` object named (`OpenAppButton`); absent when it named none.
  public static let openIcon = "pushKitOpenIcon"
  /// The key slot that opened the push: its endpoint and token serve the buttons.
  public static let slot = "pushKitSlot"
  /// The address the slot's registration holds, on an alarm notification (`NotificationHub`). Apart from `hub`, which comes with
  /// the capability of the typed actions.
  public static let slotHub = "pushKitSlotHub"
  /// The hub's https base a typed action is sent to (`PushPayload.hub`).
  public static let hub = "pushKitHub"
  /// The notification's capability a typed action presents (`PushPayload.capability`); a credential.
  public static let capability = "pushKitKey"
}
