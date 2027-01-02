/**
 * The JS side of the push kit (planning#957). It writes the device
 * registration into the keychain group shared with the notification
 * extensions, and reads back the flag an extension sets when it could not
 * open a notification. Nothing calls it yet: the registration flow comes with
 * the registration seam.
 *
 * iOS only. `native` is null on Android, web and in a binary built before the
 * module existed (an OTA reaching an older build): every function then does
 * nothing, and importing this file never throws.
 */
import { requireOptionalNativeModule, type SharedRefType } from 'expo'
import type { WalkieTargetDevice, WalkieTargetGroup, WalkieUnavailableReason } from '@dominevo/types'

/**
 * Which server's slot a call is about: the app's server key. `null` is the legacy slot, the one shared key an earlier
 * build wrote; the app keeps using it for the server that confirmed it. A binary from before slots ignores the key and
 * keeps its one slot.
 */
export type PushKeyHub = string | null

export interface PushRegistration {
  /** Where an extension may call the notification API (only with a token). */
  readonly apiEndpoint?: string
  /** Bearer token for the API actions. Absent: those buttons are not shown. */
  readonly accessToken?: string
  /**
   * Epoch ms. Present: the token is a hub EXTENSION credential (scoped, with a life), and the extensions treat it so.
   * Never send it to a binary without `readCredentialExpiry`: an older one would read it as a general API token.
   */
  readonly expiresAt?: number
}

/** The public half of the on-device push key; the private half never leaves the native module. */
export interface PushPublicKey {
  /** JWK text the hub imports to seal pushes. */
  readonly publicKeyJwk: string
  /** `base64url(SHA256(n || e))`: which key is current. */
  readonly keyFingerprint: string
}

/** The native refusal names the App Attest provider acts on; matched on `code`. */
export const APP_ATTEST_INVALID_KEY = 'ERR_APP_ATTEST_INVALID_KEY'

/** What native code needs to give the relay a Live Activity's tokens for one hub (planning#1596). Not a credential. */
export interface LiveRelaySession {
  readonly baseUrl: string
  readonly relayDeviceId: string
  readonly appAttestKeyId: string
}

export type DecryptionFailureReason = 'missing-key' | 'decrypt-failed'

export interface DecryptionFailure {
  readonly reason: DecryptionFailureReason
  /** Epoch milliseconds. */
  readonly at: number
}

export interface PendingIntent {
  /** Where to go; absent means "just open the app". */
  readonly url?: string
  readonly notificationId?: string
  /** The system request identifier of the notification that wrote it. */
  readonly requestIdentifier?: string
  /** Epoch milliseconds the intent was written. */
  readonly at: number
}

export type NativeLogLevel = 'info' | 'warn' | 'error'
export type NativeLogSource = 'app' | 'nse' | 'nce'

/** One already-redacted line the app, the service extension or the content extension logged natively. */
export interface NativeLogEntry {
  readonly id: string
  /** Order within its source; a reader's cursor. Never reused. */
  readonly seq: number
  /** Epoch milliseconds. */
  readonly ts: number
  readonly level: NativeLogLevel
  readonly tag: string
  readonly message: string
  readonly metadata?: Readonly<Record<string, string>>
  readonly source: NativeLogSource
}

interface PushKitNative {
  /** Present (>= 1) only on a binary that keeps one key and registration per server. */
  readonly keySlotsVersion?: number
  /** Absent on a binary built before the native log store existed. */
  readLogs?(source: NativeLogSource, afterSeq: number, limit: number | null): Promise<NativeLogEntry[]>
  /** Absent on a binary built before the widget push existed. Rejects when the stored token cannot be read. */
  readWidgetPushToken?(): Promise<string | null>
  /** Absent on a binary built before the intent store existed. */
  consumePendingIntent?(): Promise<PendingIntent | null>
  /** Absent on a binary built before the control icon picks existed. */
  writeControlIcons?(record: { hubKey: string; picks: ControlIconPicks }): Promise<void>
  /** Absent on a binary built before the app shortcut widget existed. */
  writeAppShortcuts?(record: { hubKey?: string; apps: readonly AppShortcutListed[] }): Promise<readonly string[]>
  writeAppShortcutPicture?(hubKey: string | null, appId: string, image: SharedRefType<'image'>): Promise<boolean>
  /** Absent on a binary built before the design widget existed. */
  writeWidgetDesigns?(json: string, hubKey: string | null): Promise<void>
  /** Absent on a binary built before the design widget existed. */
  readWidgetActionOutcome?(): Promise<WidgetActionOutcome | null>
  /** Absent on a binary built before the calendar widget existed. */
  calendarAccessState?(): Promise<CalendarAccessState>
  requestCalendarAccess?(): Promise<PhoneCalendarStatus>
  chooseCalendarHubOnly?(): Promise<void>
  writeCalendarHub?(hubKey: string | null): Promise<void>
  /** Absent on a binary built before the lock-screen calendar choice existed. */
  readLockCalendarSelection?(): Promise<string>
  writeLockCalendarSelection?(json: string): Promise<void>
  listPhoneCalendars?(): Promise<PhoneCalendarListed[]>
  /** Absent on a binary built before the preview of the lock-screen calendar read the phone's events. */
  listPhoneCalendarEvents?(startMs: number, endMs: number, calendarIds: readonly string[]): Promise<unknown>
  writeRegistration(registration: PushRegistration & { hubKey?: string }): Promise<void>
  /** Absent on a binary built before the hub extension credential existed. */
  readCredentialExpiry?(options?: { hubKey?: string }): Promise<number | null>
  clearRegistration(options?: { hubKey?: string; all?: boolean }): Promise<void>
  /** Absent on a binary built before the system widgets existed. */
  purgeWidgetAnswers?(options?: { hubKey?: string }): Promise<void>
  /** Absent on a binary built before the on-device key existed. */
  ensurePushKey?(options: { rotate: boolean; hubKey?: string }): Promise<PushPublicKey>
  commitPushKey?(fingerprint: string, options?: { hubKey?: string }): Promise<void>
  currentKeyFingerprint?(options?: { hubKey?: string }): Promise<string | null>
  appAttestSupported?(): Promise<boolean>
  appAttestKeyId?(options: { reset: boolean }): Promise<string>
  appAttestAttest?(keyId: string, clientDataHash: string): Promise<string>
  appAttestAssert?(keyId: string, clientDataHash: string): Promise<string>
  /** Absent on a binary built before Live Activities; false where the system has none (before iOS 18, an iPad app on a Mac). */
  liveProgressSupported?(): Promise<boolean>
  writeLiveSession?(session: LiveRelaySession & { hubKey?: string }): Promise<void>
  readDecryptionFailure(): Promise<DecryptionFailure | null>
}

const native = requireOptionalNativeModule<PushKitNative>('PushKit')

/**
 * True when this binary keeps a key and a registration per server. An older binary ignores a hub key (and may refuse
 * the extra argument), so every call below then keeps its original shape and the one shared slot.
 */
export const supportsKeySlots = typeof native?.keySlotsVersion === 'number' && native.keySlotsVersion >= 1

/** True when this binary carries the module. */
export const isPushKitAvailable = native !== null

function slotOf(hubKey: PushKeyHub): { hubKey?: string } {
  return hubKey === null ? {} : { hubKey }
}

/** Whether this binary and this phone can show a Live Activity. */
export async function isLiveProgressSupported(): Promise<boolean> {
  return (await native?.liveProgressSupported?.()) ?? false
}

/** Stored with the slot and cleared with it. Native code sends the tokens it already holds as soon as it is written. */
export async function writeLiveSession(hubKey: PushKeyHub, session: LiveRelaySession): Promise<void> {
  await native?.writeLiveSession?.({ ...session, ...slotOf(hubKey) })
}

/** Replaces one server's endpoint and token; an omitted optional removes its old value. Never touches the key. */
export async function writeRegistration(hubKey: PushKeyHub, registration: PushRegistration): Promise<void> {
  await native?.writeRegistration(supportsKeySlots ? { ...registration, ...slotOf(hubKey) } : registration)
}

/**
 * When one server's extension credential expires (epoch ms), `null` when the slot holds none (never written, or an
 * extension dropped it after the hub said `expired`), `CREDENTIAL_REVOKED` (-1) after a `revoked`, `undefined` on a binary that cannot hold one.
 */
export const CREDENTIAL_REVOKED = -1

export async function readCredentialExpiry(hubKey: PushKeyHub): Promise<number | null | undefined> {
  if (native?.readCredentialExpiry === undefined) return undefined
  return (await native.readCredentialExpiry(supportsKeySlots ? slotOf(hubKey) : undefined)) ?? null
}

/**
 * Removes the key, the token and the endpoint of ONE server (`null`: the legacy slot). `'all'` is the sign-out of the
 * device: every slot goes.
 */
export async function clearRegistration(hubKey: PushKeyHub | 'all'): Promise<void> {
  if (!supportsKeySlots) return native?.clearRegistration()
  await native?.clearRegistration(hubKey === 'all' ? { all: true } : slotOf(hubKey))
}

/**
 * Somebody else signed in to ONE server (`null`: the legacy slot): deletes the credential its widgets read with and the last
 * answers they keep, so they show their signed-out face until the next `writeRegistration`. The key stays, and notifications
 * go on opening. A binary without the system widgets does nothing.
 */
export async function purgeWidgetAnswers(hubKey: PushKeyHub): Promise<void> {
  await native?.purgeWidgetAnswers?.(supportsKeySlots ? slotOf(hubKey) : undefined)
}

/** The last time an extension could not open a notification, or null. */
export async function readDecryptionFailure(): Promise<DecryptionFailure | null> {
  return (await native?.readDecryptionFailure()) ?? null
}

/**
 * The destination an extension or the native delegate stored when a
 * notification was tapped. Read AND removed: every intent is returned once.
 * Null when there is none, when it went stale, and on a binary without it.
 */
export async function consumePendingIntent(): Promise<PendingIntent | null> {
  if (native === null || typeof native.consumePendingIntent !== 'function') return null
  return (await native.consumePendingIntent()) ?? null
}

/**
 * One source's native log entries with `seq` greater than `afterSeq`, in order (at most `limit`).
 * Reading does not remove them: the caller keeps one cursor per source. Empty without the module.
 */
export async function readLogs(source: NativeLogSource, afterSeq: number, limit?: number): Promise<NativeLogEntry[]> {
  if (native === null || typeof native.readLogs !== 'function') return []
  return (await native.readLogs(source, afterSeq, limit ?? null)) ?? []
}

/**
 * The device key pair is made by the native module and the private half stays there. `rotate` stages a new key;
 * without it the staged or current one is returned. Throws on a binary without the module.
 */
export async function ensurePushKey(hubKey: PushKeyHub, rotate = false): Promise<PushPublicKey> {
  if (native === null || typeof native.ensurePushKey !== 'function') throw new Error('push key unavailable')
  return native.ensurePushKey(supportsKeySlots ? { rotate, ...slotOf(hubKey) } : { rotate })
}

/** The hub holds the staged key (matched by fingerprint): it becomes the key the extension opens pushes with. */
export async function commitPushKey(hubKey: PushKeyHub, fingerprint: string): Promise<void> {
  if (native === null || typeof native.commitPushKey !== 'function') throw new Error('push key unavailable')
  if (!supportsKeySlots) return native.commitPushKey(fingerprint)
  await native.commitPushKey(fingerprint, slotOf(hubKey))
}

/** The fingerprint of the key in use, or null when there is none (and on a binary without the module). */
export async function currentKeyFingerprint(hubKey: PushKeyHub): Promise<string | null> {
  if (native === null || typeof native.currentKeyFingerprint !== 'function') return null
  return (await (supportsKeySlots ? native.currentKeyFingerprint(slotOf(hubKey)) : native.currentKeyFingerprint())) ?? null
}

/** True only on a real device whose binary carries the module and the App Attest capability. */
export async function appAttestSupported(): Promise<boolean> {
  if (native === null || typeof native.appAttestSupported !== 'function') return false
  return (await native.appAttestSupported()) === true
}

/** The App Attest key id of this installation; `reset` makes a new one (the relay takes a key once). */
export async function appAttestKeyId(reset = false): Promise<string> {
  if (native === null || typeof native.appAttestKeyId !== 'function') throw new Error('app attest unavailable')
  return native.appAttestKeyId({ reset })
}

/** Base64 attestation object; `clientDataHash` is base64 of the 32 hash bytes. */
export async function appAttestAttest(keyId: string, clientDataHash: string): Promise<string> {
  if (native === null || typeof native.appAttestAttest !== 'function') throw new Error('app attest unavailable')
  return native.appAttestAttest(keyId, clientDataHash)
}

/** Base64 assertion; `clientDataHash` is base64 of the 32 hash bytes. */
export async function appAttestAssert(keyId: string, clientDataHash: string): Promise<string> {
  if (native === null || typeof native.appAttestAssert !== 'function') throw new Error('app attest unavailable')
  return native.appAttestAssert(keyId, clientDataHash)
}

// ── The doorbell ring as an incoming call (planning#972) ─────────────
//
// A second native module (`PushKitRing`), iOS and Android. Null on web and on
// a binary built before it existed: every function below then does nothing.

/** One ring as it travels on the wire: `cid` is the hub's event id, `dev` the camera. */
export interface RingWire {
  readonly v: 1
  readonly op: 'ring' | 'cancel'
  readonly cid: string
  readonly dev: number
  readonly nam?: string
  readonly hub?: string
  /** Epoch milliseconds after which the hub no longer considers the ring live. */
  readonly exp?: number
}

/** What native reports when a ring is answered; unvalidated (the app parses it). */
export type RingEventBody = Readonly<Record<string, unknown>>

export type RingEventName =
  | 'onVoipToken'
  | 'onRingAnswered'
  | 'onRingEnded'
  | 'onRingMuted'
  /** A call whose sound is native (the hub's live protocol) changed. */
  | 'onRingCall'
  | 'onRingTalkRefused'

interface RingSubscription {
  remove(): void
}

interface RingNative {
  isRingEnabled(): Promise<boolean>
  voipToken(): Promise<string | null>
  consumeAnsweredRing(): Promise<RingEventBody | null>
  endCall(callId: string): Promise<void>
  simulateRing(ring: RingWire): Promise<boolean>
  addListener(event: RingEventName, listener: (body: RingEventBody) => void): RingSubscription
  /** iOS, from the binary that has `RingBarrier`: whether one hub's doorbells and walkie may ring. */
  setRingAllowed?(hubKey: string | null, allowed: boolean): Promise<void>
  /** Which hub the app shows with somebody signed in. From the binary that says a call failed. */
  setRingHubOnScreen?(isSignedIn: boolean, hubKey: string | null): Promise<void>
  /** iOS: the system call UI is asked to show the call muted or not. A call with native sound: its microphone. */
  setMuted?(callId: string, muted: boolean): Promise<void>
  /** The native sound of a call. A binary built before it has none of these three. */
  setLiveProtocol?(word: string): Promise<boolean>
  ringCallState?(callId: string): Promise<RingEventBody | null>
  handRingPass?(callId: string, address: string, token: string, deviceId: number, livesMs: number): Promise<string | null>
  /** Android only. */
  canUseFullScreenIntent?(): Promise<boolean>
  openFullScreenIntentSettings?(): Promise<boolean>
  startTalkService?(callId: string, deviceId: number, name: string | null): Promise<void>
  stopTalkService?(): Promise<void>
}

const ringNative = requireOptionalNativeModule<RingNative>('PushKitRing')

/** True when this binary carries the ring module (it may still be switched off in the build). */
export const isRingAvailable = ringNative !== null

/** True when this build registered for call pushes (iOS) or can show a ring (Android). */
export async function isRingEnabled(): Promise<boolean> {
  return (await ringNative?.isRingEnabled()) === true
}

/** The iOS call-push token (hex), or null: Android, a build with the ring off, or no token yet. */
export async function voipToken(): Promise<string | null> {
  return (await ringNative?.voipToken()) ?? null
}

/** Whether the doorbells and walkie of one hub may ring here. Nothing on Android or on an older binary. */
export async function setRingAllowed(hubKey: PushKeyHub, allowed: boolean): Promise<void> {
  await ringNative?.setRingAllowed?.(hubKey, allowed)
}

/**
 * Only the calls of the hub on screen, with somebody signed in, are said to have failed by a notification. `hubKey`
 * `null`: the one slot of an earlier build.
 */
export async function setRingHubOnScreen(isSignedIn: boolean, hubKey: PushKeyHub): Promise<void> {
  await ringNative?.setRingHubOnScreen?.(isSignedIn, hubKey)
}

/** The ring answered before JS was listening. Read AND removed. */
export async function consumeAnsweredRing(): Promise<RingEventBody | null> {
  return (await ringNative?.consumeAnsweredRing()) ?? null
}

/** Hang up: ends the system call (iOS) or the ring / talk notification (Android). */
export async function endRingCall(callId: string): Promise<void> {
  await ringNative?.endCall(callId)
}

/**
 * A call with native sound: opens or closes its microphone. Else, iOS only: mirrors the app's mute into the system
 * call UI (it answers with `onRingMuted`).
 */
export async function setRingMuted(callId: string, muted: boolean): Promise<void> {
  if (ringNative === null || typeof ringNative.setMuted !== 'function') return
  await ringNative.setMuted(callId, muted)
}

/** True when this binary can carry the sound of a call natively. */
export const hasRingSound = typeof ringNative?.setLiveProtocol === 'function'

/** The live protocol the next ring reads, kept natively so that a closed app rings right. `false`: not kept. */
export async function setRingLiveProtocol(word: 'hub' | 'webrtc'): Promise<boolean> {
  return (await ringNative?.setLiveProtocol?.(word)) === true
}

/** The state of a call with native sound; `null` for a call whose sound is not native. Unvalidated. */
export async function ringCallState(callId: string): Promise<RingEventBody | null> {
  return (await ringNative?.ringCallState?.(callId)) ?? null
}

/**
 * A pass the signed-in app got for a call whose state says `needsPass`, good for `livesMs`. `null`: taken (or nothing to
 * take it), else why it is refused.
 */
export async function handRingPass(
  callId: string,
  address: string,
  token: string,
  deviceId: number,
  livesMs: number,
): Promise<string | null> {
  return (await ringNative?.handRingPass?.(callId, address, token, deviceId, livesMs)) ?? null
}

/** Debug: shows a ring exactly as a call push would. False when nothing was shown. */
export async function simulateRing(ring: RingWire): Promise<boolean> {
  return (await ringNative?.simulateRing(ring)) === true
}

/** Subscribes to a native ring event; the returned function unsubscribes. A no-op without the module. */
export function onRingEvent(event: RingEventName, listener: (body: RingEventBody) => void): () => void {
  if (ringNative === null) return () => undefined
  const subscription = ringNative.addListener(event, listener)
  return () => subscription.remove()
}

/** Android 14+: false when the lock-screen ring needs the user's grant. True everywhere else. */
export async function canUseFullScreenIntent(): Promise<boolean> {
  if (ringNative === null || typeof ringNative.canUseFullScreenIntent !== 'function') return true
  return (await ringNative.canUseFullScreenIntent()) === true
}

export async function openFullScreenIntentSettings(): Promise<boolean> {
  if (ringNative === null || typeof ringNative.openFullScreenIntentSettings !== 'function') return false
  return (await ringNative.openFullScreenIntentSettings()) === true
}

/** Android: holds the microphone for the answered call. Call it from the visible call screen only. */
export async function startRingTalkService(callId: string, deviceId: number, name: string | null): Promise<void> {
  if (ringNative === null || typeof ringNative.startTalkService !== 'function') return
  await ringNative.startTalkService(callId, deviceId, name)
}

export async function stopRingTalkService(): Promise<void> {
  if (ringNative === null || typeof ringNative.stopTalkService !== 'function') return
  await ringNative.stopTalkService()
}

/** The phone's own icon picks for one hub's camera devices: camera id -> device id -> icon-catalog key. */
export type ControlIconPicks = Readonly<Record<string, Readonly<Record<string, string>>>>

/**
 * Replaces ONE hub's icon picks, the ones the notification's control chips read (planning#1297): the phone's own
 * choice wins over the hub's `ik`. `hubKey` is the server key the registration slots use, because camera and device
 * ids are per hub. A binary without it does nothing; `clearRegistration` drops a hub's picks with its slot. The app
 * fills it from its camera preferences (src/notifications/control-icon-mirror.ts).
 */
export async function writeControlIcons(hubKey: string, picks: ControlIconPicks): Promise<void> {
  if (native === null || typeof native.writeControlIcons !== 'function') return
  await native.writeControlIcons({ hubKey, picks })
}

/**
 * Replaces the design list the design widget offers (planning#1353): `json` is the published `WidgetDesignList` v1 (`{designs}`, validated by the app),
 * written for the hub `hubKey` (the registration slot whose credential the widget reads values with), and the widget
 * timelines reload. A binary without the widget does nothing; one that cannot decode the list rejects.
 */
export async function writeWidgetDesigns(json: string, hubKey: string | null): Promise<void> {
  if (native === null || typeof native.writeWidgetDesigns !== 'function') return
  await native.writeWidgetDesigns(json, hubKey)
}

/** Why a design write was refused: the exception name the native side throws. */
export type WidgetDesignWriteFailure = 'decode' | 'save' | 'no-app-group'

const WIDGET_DESIGN_FAILURES: Readonly<Record<string, WidgetDesignWriteFailure>> = {
  ERR_WIDGET_DESIGNS_DECODE: 'decode',
  ERR_WIDGET_DESIGNS_SAVE: 'save',
  ERR_WIDGET_DESIGNS_NO_APP_GROUP: 'no-app-group',
}

/** The reason a `writeWidgetDesigns` rejection carries, or null for any other error. */
export function widgetDesignWriteFailure(error: unknown): WidgetDesignWriteFailure | null {
  const code = typeof error === 'object' && error !== null && 'code' in error ? (error as { code?: unknown }).code : null
  return typeof code === 'string' ? (WIDGET_DESIGN_FAILURES[code] ?? null) : null
}

/**
 * The widget push token (hex, iOS 26): WidgetKit hands it to the widget extension, which leaves it in the App Group. Null:
 * none handed out (an older system, no push-enabled widget installed) or withdrawn. Undefined: this binary cannot say (built before
 * the widget push), so the caller must do nothing. It REJECTS when the stored token cannot be read: that is not a withdrawal.
 */
export async function readWidgetPushToken(): Promise<string | null | undefined> {
  if (native === null || typeof native.readWidgetPushToken !== 'function') return undefined
  return (await native.readWidgetPushToken()) ?? null
}

/** What the last primary action a widget ran came to; null when none ran or the binary has no widget. */
export interface WidgetActionOutcome {
  readonly outcome: 'done' | 'needs-app' | 'refused' | 'unavailable'
  /** The hub's refusal reason, `refused` only. */
  readonly reason: string | null
  readonly at: number
}

export async function readWidgetActionOutcome(): Promise<WidgetActionOutcome | null> {
  if (native === null || typeof native.readWidgetActionOutcome !== 'function') return null
  return (await native.readWidgetActionOutcome()) ?? null
}

/** What the system says about reading the iPhone's calendars. `denied` also covers restricted and write-only. */
export type PhoneCalendarStatus = 'notDetermined' | 'granted' | 'denied'

/** `shouldAsk`: a calendar widget exists, the system was not asked, and the operator did not pick "Solo hub". */
export interface CalendarAccessState {
  readonly status: PhoneCalendarStatus
  readonly shouldAsk: boolean
}

/** The calendar widget's access state; null on a binary without the calendar widget. */
export async function readCalendarAccessState(): Promise<CalendarAccessState | null> {
  if (native === null || typeof native.calendarAccessState !== 'function') return null
  return native.calendarAccessState()
}

/** The system prompt for full calendar access (iOS asks once); the answer, or null on a binary without it. */
export async function requestCalendarAccess(): Promise<PhoneCalendarStatus | null> {
  if (native === null || typeof native.requestCalendarAccess !== 'function') return null
  return native.requestCalendarAccess()
}

/** "Solo hub": the widget reads the hub only and the app never asks again. */
export async function chooseCalendarHubOnly(): Promise<void> {
  if (native === null || typeof native.chooseCalendarHubOnly !== 'function') return
  await native.chooseCalendarHubOnly()
}

/** The tone of an app's tile in the shortcut widget: the filled roles the native palette has. */
export type AppShortcutToneKey = 'primary' | 'success' | 'warning' | 'danger' | 'info' | 'heat'

/** One app of a server as the shortcut widget keeps it: `icon` is an icon-catalog key, `picture` says the icon is an image. */
export interface AppShortcutListed {
  readonly id: string
  readonly label: string
  readonly icon?: string
  readonly tone?: AppShortcutToneKey
  readonly picture?: boolean
}

/**
 * Replaces ONE server's app list, the one the shortcut widget offers and draws (planning#1824). `hubKey` is the slot the
 * credential was registered in (`null`: the legacy slot). Only for a list the hub ANSWERED: an empty list says the person
 * may open nothing. `clearRegistration` and `purgeWidgetAnswers` drop a server's list with its slot. Answers the
 * apps whose picture is missing or old; a binary without the widget does nothing.
 */
export async function writeAppShortcuts(
  hubKey: string | null,
  apps: readonly AppShortcutListed[],
): Promise<readonly string[]> {
  if (native === null || typeof native.writeAppShortcuts !== 'function') return []
  return native.writeAppShortcuts({ ...(hubKey === null ? {} : { hubKey }), apps })
}

/** Stores one app's picture for the shortcut widget, from an image the app's own loader decoded. `false`: not kept (the app is no longer listed, or the image cannot be drawn). */
export async function writeAppShortcutPicture(hubKey: string | null, appId: string, image: SharedRefType<'image'>): Promise<boolean> {
  if (native === null || typeof native.writeAppShortcutPicture !== 'function') return false
  return native.writeAppShortcutPicture(hubKey, appId, image)
}

/** The hub the calendar widget reads with (its credential slot); another hub's cached events are dropped. */
export async function writeCalendarHub(hubKey: string | null): Promise<void> {
  if (native === null || typeof native.writeCalendarHub !== 'function') return
  await native.writeCalendarHub(hubKey)
}

/** One calendar of the iPhone, as the picker lists it. */
export interface PhoneCalendarListed {
  readonly id: string
  readonly name: string
  readonly color: string
}

/**
 * The calendars the lock-screen calendar widgets and the watch complications read (planning#1408), as the JSON of the
 * native `LockCalendarSelection`; null on a binary without it.
 */
export async function readLockCalendarSelection(): Promise<string | null> {
  if (native === null || typeof native.readLockCalendarSelection !== 'function') return null
  return native.readLockCalendarSelection()
}

/**
 * Stores the choice, reloads the lock-screen widget and offers it to the watch, which is queued it only when the hub
 * calendars in it changed. A binary without it does nothing.
 */
export async function writeLockCalendarSelection(json: string): Promise<void> {
  if (native === null || typeof native.writeLockCalendarSelection !== 'function') return
  await native.writeLockCalendarSelection(json)
}

/** The iPhone's calendars (empty without full access to them, or on a binary without the call). */
export async function listPhoneCalendars(): Promise<readonly PhoneCalendarListed[]> {
  if (native === null || typeof native.listPhoneCalendars !== 'function') return []
  return native.listPhoneCalendars()
}

/**
 * One event of the iPhone's own calendars, on the phone's local clock. An all-day event is a run of LOCAL midnights
 * (`endMs` the midnight after its last day), unlike the hub's, which are UTC midnights.
 */
export interface PhoneCalendarEvent {
  readonly id: string
  readonly calendarId: string
  readonly title: string
  readonly startMs: number
  readonly endMs: number
  readonly allDay: boolean
}

function isPhoneCalendarEvent(value: unknown): value is PhoneCalendarEvent {
  if (typeof value !== 'object' || value === null) return false
  const row = value as Record<string, unknown>
  return (
    typeof row['id'] === 'string' &&
    typeof row['calendarId'] === 'string' &&
    typeof row['title'] === 'string' &&
    typeof row['startMs'] === 'number' &&
    typeof row['endMs'] === 'number' &&
    typeof row['allDay'] === 'boolean'
  )
}

/**
 * The iPhone's own events of the calendars named, between two instants at most 31 days apart (planning#1729). It never
 * asks for access: without full access to the calendars the answer is empty. NULL means this binary was built before
 * the call existed, which is not "no events". It rejects when the binary refused the read. The events are for the app's
 * own screen: the caller never sends or logs them.
 */
export async function listPhoneCalendarEvents(startMs: number, endMs: number, calendarIds: readonly string[]): Promise<readonly PhoneCalendarEvent[] | null> {
  if (native === null || typeof native.listPhoneCalendarEvents !== 'function') return null
  if (calendarIds.length === 0) return []
  const answer = await native.listPhoneCalendarEvents(startMs, endMs, [...calendarIds])
  // An answer that is no list is a read that failed, never an empty calendar.
  if (!Array.isArray(answer)) throw new Error('ERR_CALENDAR_ANSWER')
  return answer.filter(isPhoneCalendarEvent)
}

// ── The watch diagnostics probe (planning#1242) ──────────────────────
//
// A third native module (`WatchProbe`), iOS only. A test tool: it hands the watch app a probe config over
// WatchConnectivity, schedules the local notification the watch scene answers, and reports what the watch measured.
// Null on web, on Android and on a binary built before it existed: every function then does nothing.

/** What the phone hands the watch for the probe: the hub base and the camera the long-poll watches. Never a token. */
export interface WatchProbeConfig {
  /** The hub base URL the watch dials (scheme, host, port). */
  readonly hub: string
  /** The camera device id the live-plane long-poll watches, with the watch's own credential. */
  readonly camera: number
}

/** The single-use grant the watch redeems for its own credential (planning#1282). */
export interface WatchPairingHandover {
  readonly pairingId: string
  /** `dwp_…`; never logged. */
  readonly grant: string
  /** Hub base addresses the watch tries in order. */
  readonly hubs: readonly string[]
  readonly name: string
  /** The phone's id of this hub: kept on the watch's record, so the phone can later tell the watch to forget that hub. */
  readonly hubKey: string
}

/** One probe result as the watch measured it. Strings only: it crossed WatchConnectivity as a property list. */
export interface WatchProbeResult {
  readonly id: string
  readonly title: string
  readonly status: 'pass' | 'fail' | 'unsupported'
  readonly metrics: readonly { readonly name: string; readonly value: string }[]
  readonly error?: string
}

export interface WatchProbeState {
  readonly supported: boolean
  readonly paired: boolean
  readonly installed: boolean
  readonly reachable: boolean
  /** The WatchConnectivity session finished activating; a grant can only be queued after that. */
  readonly activated: boolean
  /** Epoch milliseconds of the last message the watch app sent the phone; absent when it never has. */
  readonly lastContactAt?: number
}

/** What became of the last list of widget designs sent to the watch. An untrusted body until parsed. */
export type WatchDesignsState = Readonly<Record<string, unknown>>

interface WatchProbeNative {
  activate(): Promise<WatchProbeState>
  sendConfig(config: WatchProbeConfig): Promise<boolean>
  sendPairing(body: Record<string, unknown>): Promise<boolean>
  sendUnpair(body: Record<string, unknown>): Promise<boolean>
  sendFavourites(body: Record<string, unknown>): Promise<boolean>
  requestWalkieRegistration(): Promise<boolean>
  /** Absent on a binary built before the design sync had a state. */
  sendWatchDesigns?(): Promise<WatchDesignsState>
  watchDesignsState?(): Promise<WatchDesignsState | null>
  scheduleTestNotification(config: WatchProbeConfig, title: string, body: string, delaySeconds: number): Promise<boolean>
  addListener(event: 'onWatchProbeResult', listener: (body: unknown) => void): RingSubscription
}

const watchProbeNative = requireOptionalNativeModule<WatchProbeNative>('WatchProbe')

export const isWatchProbeAvailable = watchProbeNative !== null

const NO_WATCH: WatchProbeState = { supported: false, paired: false, installed: false, reachable: false, activated: false }

/** Starts the WatchConnectivity session and answers what it can see of the watch. */
export async function activateWatchProbe(): Promise<WatchProbeState> {
  return (await watchProbeNative?.activate()) ?? NO_WATCH
}

/** Asks the watch to send its walkie registration again; false when no paired watch has the app. */
export async function requestWatchWalkieRegistration(): Promise<boolean> {
  return (await watchProbeNative?.requestWalkieRegistration()) === true
}

/** Whether this binary can say what became of the designs sent to the watch, and send them again. */
export const canSendWatchDesigns = typeof watchProbeNative?.sendWatchDesigns === 'function'

/** Sends the watch the designs of its faces again; the state right after, or null on a binary that cannot. */
export async function sendWatchDesigns(): Promise<WatchDesignsState | null> {
  return (await watchProbeNative?.sendWatchDesigns?.()) ?? null
}

/** What became of the last list sent; null when none ever was. */
export async function watchDesignsState(): Promise<WatchDesignsState | null> {
  return (await watchProbeNative?.watchDesignsState?.()) ?? null
}

/** Hands the config to the watch app (latest value wins; delivered when the app next runs). */
export async function sendWatchProbeConfig(config: WatchProbeConfig): Promise<boolean> {
  return (await watchProbeNative?.sendConfig(config)) === true
}

/**
 * Queues the pairing grant for the watch (`transferUserInfo`: delivered once, in order, even while the watch app is not
 * running). False when there is no paired watch with the app installed, or the queue refused it.
 */
export async function sendWatchPairing(handover: WatchPairingHandover): Promise<boolean> {
  const body = { kind: 'watch-pair', pairingId: handover.pairingId, grant: handover.grant, hubs: [...handover.hubs], name: handover.name, hubKey: handover.hubKey }
  return (await watchProbeNative?.sendPairing(body)) === true
}

/** Tells the watch to forget the hub the phone knows as `hubKey` (queued, ordered; delivered when the watch app next runs). */
export async function sendWatchUnpair(hubKey: string): Promise<boolean> {
  return (await watchProbeNative?.sendUnpair({ kind: 'watch-unpair', hubKey })) === true
}

/**
 * Queues the favourites for the watch (`transferUserInfo`: guaranteed, ordered; a newer list replaces an older queued one).
 * `hub` is the opaque id of the hub the list belongs to (the watch tags its edits with it); `applied` names the watch
 * edits already handled (applied or skipped). `names` are the phone's camera renames (device id as a string → name,
 * only renamed cameras). `order` is the phone's saved camera arrangement (device ids), so the watch lists its cameras
 * the same way. False when no watch with the app can receive it.
 */
export async function sendWatchFavourites(
  ids: readonly number[],
  applied: readonly string[],
  hub: string,
  names: Readonly<Record<string, string>> = {},
  order: readonly number[] = [],
): Promise<boolean> {
  return (
    (await watchProbeNative?.sendFavourites({
      kind: 'watch-favourites',
      ids: [...ids],
      applied: [...applied],
      hub,
      names: { ...names },
      order: [...order],
    })) === true
  )
}

/** Schedules the local notification (image attachment, the probe category) that mirrors to the watch once the phone locks. */
export async function scheduleWatchProbeNotification(
  config: WatchProbeConfig,
  title: string,
  body: string,
  delaySeconds: number,
): Promise<boolean> {
  return (await watchProbeNative?.scheduleTestNotification(config, title, body, delaySeconds)) === true
}

/** Subscribes to what the watch sends (probe results, pairing outcomes), untrusted; returns the unsubscribe. */
export function subscribeWatchProbeResults(listener: (body: unknown) => void): () => void {
  if (watchProbeNative === null) return () => undefined
  const subscription = watchProbeNative.addListener('onWatchProbeResult', listener)
  return () => subscription.remove()
}

// ── The household walkie-talkie (planning#1305) ──────────────────────
//
// A third native module (`PushKitWalkie`), iOS only: the talk start/stop, hold-to-reply and the do-not-disturb switch.
// A wake is a call push the ring registry reports as a call: there is no channel to join and no token to register. No UI. Null on web, Android and a binary built before it existed: every function does nothing.

/** Who a walkie talk is addressed to. */
export type WalkieTargetRef =
  | Readonly<{ kind: 'device'; id: WalkieTargetDevice['deviceId'] }>
  | Readonly<{ kind: 'group'; id: WalkieTargetGroup['groupId'] }>

/** One row of `walkieTargets`, named for display; `reason` says why a device is not `available`. */
export type WalkieTargetItem = WalkieTargetRef &
  Readonly<{ name: string; ownerName?: string; available?: boolean; reason?: WalkieUnavailableReason }>

export type WalkieEventName = 'onWalkiePhase' | 'onWalkieEnded'

export type WalkieEventBody = Readonly<Record<string, unknown>>

interface WalkieNative {
  isWalkieEnabled(): Promise<boolean>
  walkieTargets(): Promise<WalkieTargetItem[] | null>
  startTalk(kind: string, id: string): Promise<boolean>
  stopTalk(): Promise<void>
  replyTalk(): Promise<void>
  configureWalkie(deviceId: number, installationId: string): Promise<void>
  setDoNotDisturb(enabled: boolean): Promise<void>
  isDoNotDisturb(): Promise<boolean>
  /** Absent on a binary built before the getter existed. */
  currentWalkiePhase?(): string
  addListener(event: WalkieEventName, listener: (body: WalkieEventBody) => void): RingSubscription
}

const walkieNative = requireOptionalNativeModule<WalkieNative>('PushKitWalkie')

/** True when this binary carries the walkie module (it may still be switched off in the build). */
export const isWalkieAvailable = walkieNative !== null

/** True when this build carries the walkie switch (the plugin's `walkie` option). */
export async function isWalkieEnabled(): Promise<boolean> {
  return (await walkieNative?.isWalkieEnabled()) === true
}

/** The devices and groups this device may talk to; null when the hub did not answer (never an empty list). */
export async function walkieTargets(): Promise<WalkieTargetItem[] | null> {
  return (await walkieNative?.walkieTargets()) ?? null
}

/** Opens the microphone and asks the hub for the floor. False: the microphone or the audio session refused up front. */
export async function startWalkieTalk(target: WalkieTargetRef): Promise<boolean> {
  return (await walkieNative?.startTalk(target.kind, String(target.id))) === true
}

export async function stopWalkieTalk(): Promise<void> {
  await walkieNative?.stopTalk()
}

/** Hold-to-reply: a talk to the device that spoke last. Dropped (and logged natively) when nobody has. */
export async function replyWalkieTalk(): Promise<void> {
  await walkieNative?.replyTalk()
}

/** Hands the native walkie this install's personal device, so its hub calls are made as it. */
export async function configureWalkie(identity: Readonly<{ deviceId: number; installationId: string }>): Promise<void> {
  await walkieNative?.configureWalkie(identity.deviceId, identity.installationId)
}

/** Do not disturb: this device neither plays nor is woken (the hub is told too). */
export async function setWalkieDoNotDisturb(enabled: boolean): Promise<void> {
  await walkieNative?.setDoNotDisturb(enabled)
}

export async function isWalkieDoNotDisturb(): Promise<boolean> {
  return (await walkieNative?.isDoNotDisturb()) === true
}

/**
 * The walkie phase name right now, for a listener that attached after the engine had already moved; null without
 * the module or on a binary without the getter (then only the events say).
 */
export function currentWalkiePhase(): string | null {
  return walkieNative?.currentWalkiePhase?.() ?? null
}

/** Subscribes to a walkie event; the returned function unsubscribes. A no-op without the module. */
export function onWalkieEvent(event: WalkieEventName, listener: (body: WalkieEventBody) => void): () => void {
  if (walkieNative === null) return () => undefined
  const subscription = walkieNative.addListener(event, listener)
  return () => subscription.remove()
}

/** What the watch hands the phone for `registerPush({ watch })`: its call token and the public half of its wake key. */
export interface WalkieWatchRegistration {
  readonly voipToken: string
  readonly publicKeyJwk: string
  readonly keyFingerprint: string
}

/**
 * Reads a message from the watch (`subscribeWatchProbeResults`) as the walkie registration, or null when it is some
 * other message or lacks a field: the watch's messages are untrusted.
 */
export function parseWalkieWatchRegistration(body: unknown): WalkieWatchRegistration | null {
  if (typeof body !== 'object' || body === null) return null
  const raw = body as Record<string, unknown>
  if (raw.kind !== 'walkie-watch') return null
  const { voipToken, publicKeyJwk, keyFingerprint } = raw
  if (typeof voipToken !== 'string' || voipToken === '') return null
  if (typeof publicKeyJwk !== 'string' || publicKeyJwk === '') return null
  if (typeof keyFingerprint !== 'string' || keyFingerprint === '') return null
  return { voipToken, publicKeyJwk, keyFingerprint }
}

export * from './android-call-push'
