/**
 * Keeps the phone's push registration in line with the notifications switch, the APNs token and the on-device
 * key (planning#957).
 *
 * `sync()` is idempotent and is called on every state change and every app foreground. It never retries by
 * itself: a failure becomes `failed` and the next `sync()` (the next foreground) tries again. Concurrent calls
 * share one run.
 *
 * The private key is made by the native module and never reaches JS; the hub holds the public half. Key and registration
 * are kept per hub, in the slot of that hub's key (planning#1118); the one shared key an earlier build made stays as
 * the legacy slot and is used only by the hub whose confirmed meta carries it. A staged key
 * becomes the one the extension opens pushes with (`commitKey`) only after the hub acknowledged it.
 *
 * A registration that could not be revoked is not forgotten: it goes on a persisted to-revoke list, drained on
 * every sync, so an orphaned device at the hub (and the relay behind it) is retried until it is gone.
 */
import type {
  PushCallTokenResult,
  PushRegistrationFailureReason,
  PushRegistrationProvider,
  PushRegistrationRef,
  PushUnregisterResult,
  PushWalkieTokens,
  WalkieTokenKind,
} from './provider.js'
import { RELAY_ONLY_PREFIX } from './provider.js'
import type { CallWithdrawal } from './call-withdrawal.js'
import type { LiveProtocol } from '../../store/device-settings-store.js'

export type RegistrationState =
  | { readonly kind: 'not-registered' }
  | { readonly kind: 'registered'; readonly deviceId: string }
  | { readonly kind: 'failed'; readonly reason: PushRegistrationFailureReason | 'storage' }

/** What survives a restart: no secret, only enough to know what is registered and with which key. */
export interface RegistrationMeta {
  readonly deviceId: string
  readonly apnsToken: string
  /** The key the hub holds; compared with the key the native module has. */
  readonly keyFingerprint: string
  readonly relayDeviceId?: string
  readonly appAttestKeyId?: string
  /** The https relay of this registration: where a sign-out takes the call token back (planning#1756). */
  readonly relayBaseUrl?: string
  /** `legacy`: this hub keeps using the one shared key of an earlier build. Absent: the hub has its own key slot. */
  readonly keySlot?: 'legacy'
  /** The call token (PushKit) both the relay and this hub hold for the phone; absent: none handed over. */
  readonly voipToken?: string
  /** The widget push token (iOS 26) the relay holds for the phone; absent: none handed over. */
  readonly widgetToken?: string
  /** The hub was told it may reload this phone's widgets by a push; absent: it was not (or was told not to). */
  readonly widgetPush?: true
  /** The choice this hub has answered with: only that counts as delivered (planning#1368). */
  readonly liveProtocol?: LiveProtocol
  /** The hub's own protocol was sent once: from then on WebRTC is said in so many words. */
  readonly liveProtocolSent?: true
  /** A channel token an earlier build left at the hub: present means one sync must clear it, and the save drops it. */
  readonly pttToken?: string
  /** The watch's call token both the relay and this hub hold (planning#1305); absent: none handed over. */
  readonly watchVoipToken?: string
  /** Fingerprint of the watch's wake key the hub holds, with `watchVoipToken`. */
  readonly watchKeyFingerprint?: string
  /** This hub's id at the relay: the name a ring carries, so an answered ring finds its saved server. */
  readonly hubId?: string
  /** The native app version the hub was last told (`describe().appVersion`); absent on a registration made before it was kept. */
  readonly appVersion?: string
  /** When this phone last registered to ask the hub for an extension credential (epoch ms): the pass's own throttle. */
  readonly credentialAskedAt?: number
  /** The hub base the extension slot was last written with (planning#1285); absent or not https: ask again. */
  readonly extensionBase?: string
  /** The last pass that asked for a credential still ended with no https base: ask again only at the slow pace. */
  readonly extensionBaseUnavailable?: true
}

/** The extensions call https only: a slot written with anything else, or with no recorded base, is stale. */
export function extensionBaseStale(meta: RegistrationMeta): boolean {
  return meta.extensionBase === undefined || !meta.extensionBase.startsWith('https://')
}

/** Where a hub's push key and registration live natively: its own slot, or the legacy one an earlier build wrote. */
export type KeySlot = { readonly kind: 'legacy' } | { readonly kind: 'hub'; readonly hubKey: string }

const LEGACY_SLOT: KeySlot = { kind: 'legacy' }

/** The hub mints a fresh extension credential when under half of its 30 days is left; ask from 15 days out. */
export const CREDENTIAL_RENEW_WITHIN_MS = 15 * 24 * 60 * 60 * 1000
/** A hub that answered no credential is not asked again for this long (an older hub never will), unless one is expiring. */
const CREDENTIAL_MISSING_RETRY_MS = 24 * 60 * 60 * 1000
/** What the native slot reports after an extension saw the hub answer `revoked` (the kit's `CREDENTIAL_REVOKED`). */
const SLOT_REVOKED = -1
const CREDENTIAL_EXPIRING_RETRY_MS = 60 * 60 * 1000

export interface PushKeyMaterial {
  readonly publicKeyJwk: string
  readonly keyFingerprint: string
}

export interface NativeRegistrationSink {
  isAvailable(): Promise<boolean>
  /**
   * True only on a binary that keeps a key per hub. An older binary has ONE key and ONE registration for the whole
   * phone, and ignores a hub key: the coordinator then behaves as it did before slots existed.
   */
  keySlots(): Promise<boolean>
  write(slot: KeySlot, registration: { apiEndpoint: string; accessToken?: string; expiresAt?: number }): Promise<void>
  /**
   * When the extension credential in that slot expires (epoch ms); `null`: the slot holds none (never written, or an
   * extension dropped it after the hub refused it); `undefined`: this binary cannot hold one (absent: same).
   */
  credentialExpiresAt?(slot: KeySlot): Promise<number | null | undefined>
  /** One slot, or `'all'` (the switch went off): the other hubs' slots are untouched by a single one. */
  clear(scope: KeySlot | 'all'): Promise<void>
  /** The key to hand the hub; `rotate` stages a new one. The private half stays native. */
  ensureKey(slot: KeySlot, rotate: boolean): Promise<PushKeyMaterial>
  /** The hub holds the staged key: make it current. */
  commitKey(slot: KeySlot, keyFingerprint: string): Promise<void>
  /** The fingerprint of the key in use in that slot, or null when there is none. */
  currentFingerprint(slot: KeySlot): Promise<string | null>
}

/**
 * A registration waiting to be revoked at ONE hub. `hubKey` names that hub (the saved server id, the key the
 * device certificate store uses); an entry without it is from before registrations were per hub and is attributed
 * only once a hub confirms the device id is its own (`refusedBy` lists the hubs that said it is not).
 */
export interface RevokeEntry extends PushRegistrationRef {
  readonly hubKey?: string
  readonly refusedBy?: readonly string[]
  /** Removed-hub drain only: tries so far and when the first was made (epoch ms); no secret. */
  readonly removedAttempts?: number
  readonly removedAt?: number
}

/** The one meta from before registrations were per hub; `refusedBy` as on `RevokeEntry`. */
export interface LegacyRegistrationMeta extends RegistrationMeta {
  readonly refusedBy?: readonly string[]
}

/** Registration meta and revoke queue, kept per hub: a hub's registration is never read as another hub's. */
export interface RegistrationMetaStore {
  load(hubKey: string): Promise<RegistrationMeta | null>
  save(hubKey: string, meta: RegistrationMeta): Promise<void>
  remove(hubKey: string): Promise<void>
  /** The hubs that hold a stored registration. */
  listHubKeys(): Promise<readonly string[]>
  loadToRevoke(): Promise<readonly RevokeEntry[]>
  saveToRevoke(entries: readonly RevokeEntry[]): Promise<void>
  loadLegacy(): Promise<LegacyRegistrationMeta | null>
  saveLegacy(legacy: LegacyRegistrationMeta): Promise<void>
  removeLegacy(): Promise<void>
}

export interface CoordinatorDeps {
  /** Asked on every run: the provider depends on what the hub offers right now. */
  readonly resolveProvider: () => Promise<PushRegistrationProvider | null>
  readonly native: NativeRegistrationSink
  readonly meta: RegistrationMetaStore
  /** The hub this phone is connected to (the saved server id), or null when none is bound. */
  readonly hubKey: () => string | null
  /** Every saved hub: a legacy registration is dropped once all of them refused it. */
  readonly savedHubKeys: () => Promise<readonly string[]>
  readonly isEnabled: () => Promise<boolean>
  /** The current APNs token, or null when there is none. */
  readonly readToken: () => Promise<string | null>
  /**
   * The phone's current CALL token (PushKit), or null when it has none (a build without the ring, no token yet, or
   * the system withdrew it). Absent: this build never registers a call token.
   */
  readonly readCallToken?: () => Promise<string | null>
  /**
   * What a sign-out owes the relay (planning#1756): every send of the call token goes through it. Absent: nothing
   * is taken back on this platform.
   */
  readonly calls?: Pick<CallWithdrawal, 'owesResend' | 'send'>
  /**
   * The widget push token (iOS 26, planning#1443) the widget extension left, or null: an older system or binary, or no
   * push-enabled widget installed. Undefined: this binary cannot say, so nothing is done. A rejection (the token cannot be read)
   * keeps what is held, never withdraws it. Absent: this build has none.
   */
  readonly readWidgetToken?: () => Promise<string | null | undefined>
  /** How this phone wants its live pictures (planning#1368), once that is read from the disk. Absent: there is no such choice. */
  readonly readLiveProtocol?: () => Promise<LiveProtocol>
  /**
   * The walkie's tokens right now: the watch's registration (null until the watch shared it). Absent: this build has no walkie.
   */
  readonly readWalkieTokens?: () => Promise<PushWalkieTokens>
  /**
   * The relay dropped a walkie token (410 `gone`): the host forgets its copy and asks for a new one (the watch
   * is asked to send its registration again). Absent: nothing to ask.
   */
  readonly onWalkieTokenGone?: (kind: WalkieTokenKind) => Promise<void>
  /** A phone registered for calls only (Android, planning#1756). Absent: the iPhone. */
  readonly callPush?: CallPushUpkeep
  readonly appId: string
  readonly deviceName: () => string
  /**
   * The native app version the hub is told on `register`. A stored registration made under another version registers
   * again, so the hub learns what this binary can show (it gates attachments and audio on it). Absent or empty: never.
   */
  readonly appVersion?: () => string
  /** Epoch ms; tests pin it. */
  readonly now?: () => number
  /** `hubKey` is the hub the state belongs to: a state is never shown for another hub. */
  readonly onState: (state: RegistrationState, hubKey: string | null) => void
  readonly onError: (message: string, error: unknown) => void
  readonly onInfo?: (message: string, detail: unknown) => void
  /**
   * Runs once after every sync pass that ended `registered` for a bound hub (so on every foreground): the app's
   * other per-hub refreshes ride the same trigger. A throw is reported through `onError` and changes nothing.
   */
  readonly afterRegistered?: (hubKey: string) => Promise<void>
}

export interface CallPushUpkeep {
  /** The phone no longer holds a registration that rings: register again. */
  isLost(hubKey: string): Promise<boolean>
  /** Tells the hub what the phone owes it; `register` when the hub will not take it as it is. */
  tellHub(hubKey: string, ref: PushRegistrationRef): Promise<'done' | 'register'>
}

export interface RegistrationCoordinator {
  /**
   * The person left this hub: what is registered there is queued for revoke, the phone's side goes now, and a pass
   * still running keeps nothing.
   */
  dropHub(hubKey: string): Promise<void>
  /** `hasChanged`: the hub has to hear something new, so a pass that runs already is not the one that says it. */
  sync(hasChanged?: boolean): Promise<RegistrationState>
  /**
   * Another person signed in to the hub: its slot's credential is his predecessor's and is about to be deleted. A pass that
   * started before this call stores no credential, wherever it stands, and one that has not registered yet does not. The next
   * `sync()` waits for it to end and runs a pass of its own, which asks for a new credential whenever the last was asked for.
   * The registration itself stays: notifications go on arriving until that pass renews it.
   */
  personChanged(hubKey: string): Promise<void>
}

/** How many unauthorized answers a relay-only to-revoke entry gets before it is dropped. */
const MAX_UNAUTHORIZED_ATTEMPTS = 5

const NOT_REGISTERED: RegistrationState = { kind: 'not-registered' }

function slotOf(hubKey: string, meta: RegistrationMeta | null, perHub: boolean): KeySlot {
  if (!perHub) return LEGACY_SLOT
  return meta?.keySlot === 'legacy' ? LEGACY_SLOT : { kind: 'hub', hubKey }
}

function refOf(meta: PushRegistrationRef): PushRegistrationRef {
  return { deviceId: meta.deviceId, relayDeviceId: meta.relayDeviceId, appAttestKeyId: meta.appAttestKeyId, attempts: meta.attempts }
}

/** The registration as if no credential had been asked for yet: the next pass asks. */
function withoutAskTime(meta: RegistrationMeta): RegistrationMeta {
  const { credentialAskedAt: _asked, ...rest } = meta
  return rest
}

/** From before registrations were per hub, and made at a hub (not only at the relay): its owner is not known yet. */
function isLegacyEntry(entry: RevokeEntry): boolean {
  return entry.hubKey === undefined && !entry.deviceId.startsWith(RELAY_ONLY_PREFIX)
}

/** The pass that runs, and what it started for. */
interface InFlight {
  readonly hubKey: string | null
  readonly person: number
  readonly changes: number
  readonly promise: Promise<RegistrationState>
}

export function createRegistrationCoordinator(deps: CoordinatorDeps): RegistrationCoordinator {
  /** Read at the start of every run: whether the native binary keeps a key per hub. */
  let perHub = false
  let inFlight: InFlight | null = null
  /** How many times a pass was asked for because something changed. */
  let changes = 0

  const flagUnsupportedSaid = new Set<string>()
  /** Hubs sent the call token in this app run to learn their relay address: a hub that names none is not asked again. */
  const relayAddressAsked = new Set<string>()
  /** Per hub, the choice it answered without: not said again until the app starts again, or registers again. */
  const unanswered = new Map<string, LiveProtocol>()

  /** Per hub, how many times its person changed in this app run. A pass notes the number when it starts. */
  const people = new Map<string, number>()
  /** Per hub, the number the last stored registration was made under. */
  const registeredFor = new Map<string, number>()

  function personAt(hubKey: string | null): number {
    return hubKey === null ? 0 : (people.get(hubKey) ?? 0)
  }

  /** The person changed and no registration was stored for the new one yet. */
  function awaitsNewPerson(hubKey: string): boolean {
    return personAt(hubKey) !== (registeredFor.get(hubKey) ?? 0)
  }

  /** A sync that was running when its hub was removed must write nothing for it: the removal already forgot that hub. */
  async function stillSaved(hubKey: string): Promise<boolean> {
    return (await deps.savedHubKeys()).includes(hubKey)
  }

  async function enqueue(ref: PushRegistrationRef, hubKey: string): Promise<void> {
    const queued = await deps.meta.loadToRevoke()
    if (queued.some((entry) => entry.deviceId === ref.deviceId && entry.hubKey === hubKey)) return
    await deps.meta.saveToRevoke([...queued, { ...ref, hubKey }])
  }

  async function dropQueued(deviceId: string, hubKey: string): Promise<void> {
    const queued = await deps.meta.loadToRevoke()
    const kept = queued.filter((entry) => !(entry.deviceId === deviceId && entry.hubKey === hubKey))
    if (kept.length !== queued.length) await deps.meta.saveToRevoke(kept)
  }

  /**
   * The hubs that must all refuse before a legacy record is given up on: every saved one, and this one. A saved
   * hub that is never reachable never refuses, so it keeps the record alive, at the cost of one probe per sync
   * at each hub that has not refused yet.
   */
  async function everyHub(hubKey: string): Promise<ReadonlySet<string>> {
    return new Set([...(await deps.savedHubKeys()), hubKey])
  }

  function allRefused(everyone: ReadonlySet<string>, refusedBy: readonly string[]): boolean {
    return [...everyone].every((key) => refusedBy.includes(key))
  }

  /**
   * Legacy (unkeyed) records are attributed to a hub only when that hub confirms the device id is its own. A hub
   * that refuses leaves the record for the hub that confirms; it is deleted once claimed or once every saved hub
   * refused. An answer that is neither (unreachable, unauthorized) decides nothing and is asked again next sync.
   */
  async function resolveLegacy(provider: PushRegistrationProvider, hubKey: string, token: string): Promise<void> {
    const legacy = await deps.meta.loadLegacy()
    if (legacy !== null && !(legacy.refusedBy ?? []).includes(hubKey)) {
      const verdict = await provider.confirmOwnership(refOf(legacy), legacy.apnsToken)
      if (verdict.ok) {
        const { refusedBy: _refusedBy, ...meta } = legacy
        if ((await deps.meta.load(hubKey)) === null) await deps.meta.save(hubKey, meta)
        else await enqueue(refOf(meta), hubKey)
        await deps.meta.removeLegacy()
      } else if (!verdict.ok && verdict.reason === 'rejected') {
        const refusedBy = [...(legacy.refusedBy ?? []), hubKey]
        if (allRefused(await everyHub(hubKey), refusedBy)) {
          deps.onInfo?.('legacy registration refused by every saved hub, dropped', refusedBy.length)
          await deps.meta.removeLegacy()
        } else await deps.meta.saveLegacy({ ...legacy, refusedBy })
      }
    }
    const queued = await deps.meta.loadToRevoke()
    if (!queued.some(isLegacyEntry)) return
    const everyone = await everyHub(hubKey)
    const next: RevokeEntry[] = []
    for (const entry of queued) {
      if (!isLegacyEntry(entry) || (entry.refusedBy ?? []).includes(hubKey)) {
        next.push(entry)
        continue
      }
      const verdict = await provider.confirmOwnership(entry, token)
      if (verdict.ok) next.push({ ...entry, hubKey, refusedBy: undefined })
      else if (!verdict.ok && verdict.reason === 'rejected') {
        const refusedBy = [...(entry.refusedBy ?? []), hubKey]
        if (allRefused(everyone, refusedBy)) deps.onInfo?.('legacy to-revoke entry refused by every saved hub, dropped', refusedBy.length)
        else next.push({ ...entry, refusedBy })
      } else next.push(entry)
    }
    await deps.meta.saveToRevoke(next)
  }

  /** Revokes this hub's queued entries. Unreachable and unauthorized stay for the next sync; a refusal is final and dropped. */
  async function drain(provider: PushRegistrationProvider, hubKey: string): Promise<void> {
    const queued = await deps.meta.loadToRevoke()
    // A relay-only entry from before registrations were per hub names the relay, not a hub: any hub may revoke it.
    const isMine = (entry: RevokeEntry): boolean =>
      entry.hubKey === hubKey || (entry.hubKey === undefined && entry.deviceId.startsWith(RELAY_ONLY_PREFIX))
    const mine = queued.filter(isMine)
    if (mine.length === 0) return
    const kept: RevokeEntry[] = queued.filter((entry) => !isMine(entry))
    let changed = false
    for (const entry of mine) {
      const result: PushUnregisterResult = await provider.unregister(refOf(entry))
      if (result.ok) {
        changed = true
        continue
      }
      if (result.reason === 'rejected') {
        deps.onError('to-revoke entry refused, dropped', result.reason)
        changed = true
      } else if (entry.deviceId.startsWith(RELAY_ONLY_PREFIX) && result.reason === 'unauthorized') {
        // A relay-only entry the relay keeps refusing for authorization will never be revoked by retrying.
        const attempts = (entry.attempts ?? 0) + 1
        if (attempts >= MAX_UNAUTHORIZED_ATTEMPTS) deps.onError('relay-only revoke unauthorized too often, dropped', attempts)
        else kept.push({ ...entry, attempts })
        changed = true
      } else kept.push(entry)
    }
    if (changed) await deps.meta.saveToRevoke(kept)
  }

  /** The switch went off: every hub's registration is queued for its own hub, then the phone forgets them all. */
  async function wipeAll(provider: PushRegistrationProvider | null, hubKey: string | null): Promise<void> {
    // Queue first: whatever happens next, the revoke is not lost.
    for (const key of await deps.meta.listHubKeys()) {
      const meta = await deps.meta.load(key)
      if (meta !== null) await enqueue(refOf(meta), key)
      await deps.meta.remove(key)
    }
    const legacy = await deps.meta.loadLegacy()
    if (legacy !== null) {
      const queued = await deps.meta.loadToRevoke()
      await deps.meta.saveToRevoke([...queued, { ...refOf(legacy), refusedBy: legacy.refusedBy }])
      await deps.meta.removeLegacy()
    }
    await deps.native.clear('all')
    if (provider !== null && hubKey !== null) await drain(provider, hubKey)
  }

  /**
   * The one shared key an earlier build made belongs to the first hub whose confirmed meta holds its fingerprint;
   * that hub keeps it (and does not register again for nothing). Every other hub gets a key of its own.
   */
  async function claimLegacySlot(hubKey: string, meta: RegistrationMeta): Promise<RegistrationMeta> {
    if (!perHub || meta.keySlot !== undefined) return meta
    const legacyFingerprint = await deps.native.currentFingerprint(LEGACY_SLOT)
    if (legacyFingerprint === null || legacyFingerprint !== meta.keyFingerprint) return meta
    for (const other of await deps.meta.listHubKeys()) {
      if (other !== hubKey && (await deps.meta.load(other))?.keySlot === 'legacy') return meta
    }
    const claimed: RegistrationMeta = { ...meta, keySlot: 'legacy' }
    await deps.meta.save(hubKey, claimed)
    return claimed
  }

  /**
   * Why this hub's extension credential should be asked for again, or null. The hub mints only inside `registerPush`,
   * so a phone that has none (an install from before it existed, or an extension dropped a refused one) or is within
   * 15 days of expiry registers again. The slot is the truth: the meta only throttles a hub that never answers one.
   */
  async function credentialDue(hubKey: string, meta: RegistrationMeta): Promise<string | null> {
    if (deps.native.credentialExpiresAt === undefined) return null
    const expiresAt = await deps.native.credentialExpiresAt(slotOf(hubKey, meta, perHub))
    if (expiresAt === undefined) return null
    const now = (deps.now ?? Date.now)()
    const sinceAsked = now - (awaitsNewPerson(hubKey) ? 0 : (meta.credentialAskedAt ?? 0))
    if (expiresAt === null || expiresAt === SLOT_REVOKED) {
      return sinceAsked >= CREDENTIAL_MISSING_RETRY_MS ? 'no extension credential in the slot' : null
    }
    if (extensionBaseStale(meta)) {
      const wait = meta.extensionBaseUnavailable === true ? CREDENTIAL_MISSING_RETRY_MS : CREDENTIAL_EXPIRING_RETRY_MS
      return sinceAsked >= wait ? 'extension credential base is not https' : null
    }
    if (expiresAt - now > CREDENTIAL_RENEW_WITHIN_MS) return null
    return sinceAsked >= CREDENTIAL_EXPIRING_RETRY_MS ? `extension credential expires ${new Date(expiresAt).toISOString()}` : null
  }

  /** `person` is the hub's person when the pass started: once another one signed in, the pass is behind and keeps no credential. */
  async function register(
    provider: PushRegistrationProvider,
    hubKey: string,
    token: string,
    previous: RegistrationMeta | null,
    person: number,
  ): Promise<RegistrationState> {
    const isBehind = (): boolean => personAt(hubKey) !== person
    const slot = slotOf(hubKey, previous, perHub)
    const appVersion = deps.appVersion?.() ?? ''
    if (!(await stillSaved(hubKey))) return NOT_REGISTERED
    let key: PushKeyMaterial
    try {
      key = await deps.native.ensureKey(slot, false)
    } catch (e: unknown) {
      deps.onError('push key could not be made', e)
      return { kind: 'failed', reason: 'storage' }
    }
    // The hub mints only when asked or when under half of the life is left: ask when the slot is empty or dead, and
    // never after a revoke (the device is gone there, the registration below re-creates it without a credential).
    const held = await deps.native.credentialExpiresAt?.(slot)
    if (isBehind()) {
      deps.onInfo?.('registration pass: not registering', 'another person signed in meanwhile')
      return previous === null ? NOT_REGISTERED : { kind: 'registered', deviceId: previous.deviceId }
    }
    const askForCredential =
      held !== undefined &&
      held !== SLOT_REVOKED &&
      (held === null || held <= (deps.now ?? Date.now)() || (previous !== null && extensionBaseStale(previous)))
    if (askForCredential) {
      const why =
        held === null ? 'slot empty' : held !== undefined && held <= (deps.now ?? Date.now)() ? 'slot expired' : 'no https base recorded'
      deps.onInfo?.('registration: asking the hub for an extension credential', why)
    }
    const result = await provider.register({
      ...(askForCredential ? { extensionCredential: 'missing' as const } : {}),
      apnsToken: token,
      appId: deps.appId,
      deviceName: deps.deviceName(),
      publicKeyJwk: key.publicKeyJwk,
      keyFingerprint: key.keyFingerprint,
      ...(deps.callPush === undefined
        ? {}
        : { callPush: { hubKey, isStillWanted: async () => !isBehind() && (await deps.isEnabled()) && (await stillSaved(hubKey)) } }),
    })
    if (!result.ok) {
      if (result.revokeLater !== undefined) await enqueue(result.revokeLater, hubKey).catch(() => undefined)
      // A relay that is not switched on is no failure: nothing was made, and the next foreground asks again.
      if (result.reason === 'unsupported') {
        deps.onInfo?.('push relay is not available, not registering', result.reason)
        return NOT_REGISTERED
      }
      deps.onError('push registration failed', result.reason)
      return { kind: 'failed', reason: result.reason }
    }
    const { registration } = result
    if (!(await stillSaved(hubKey))) {
      // Removed while the hub answered: nothing is written for it, and what the hub made is revoked.
      deps.onInfo?.('hub removed during registration, result dropped', hubKey)
      await enqueue(refOf({ deviceId: registration.deviceId, relayDeviceId: registration.relayDeviceId, appAttestKeyId: registration.appAttestKeyId }), hubKey).catch(() => undefined)
      return NOT_REGISTERED
    }
    // The hub may hand back the id of a registration still queued for revoke: that entry would now unregister
    // the fresh one, so it goes.
    await dropQueued(registration.deviceId, hubKey).catch(() => undefined)
    const askedAt = (deps.now ?? Date.now)()
    unanswered.delete(hubKey)
    let next: RegistrationMeta = {
      credentialAskedAt: askedAt,
      deviceId: registration.deviceId,
      apnsToken: token,
      keyFingerprint: registration.keyFingerprint,
      relayDeviceId: registration.relayDeviceId,
      appAttestKeyId: registration.appAttestKeyId,
      ...(registration.hubId === undefined ? {} : { hubId: registration.hubId }),
      ...(registration.relayBaseUrl === undefined ? {} : { relayBaseUrl: registration.relayBaseUrl }),
      ...(perHub && slot.kind === 'legacy' ? { keySlot: 'legacy' as const } : {}),
      ...(appVersion === '' ? {} : { appVersion }),
      ...(previous?.liveProtocolSent === true ? { liveProtocolSent: true as const } : {}),
      ...(registration.extensionCredential !== undefined
        ? { extensionBase: registration.extensionCredential.apiBaseUrl }
        : previous?.extensionBase === undefined
          ? {}
          : { extensionBase: previous.extensionBase }),
    }
    if (extensionBaseStale(next) && (askForCredential || previous?.extensionBaseUnavailable === true)) {
      next = { ...next, extensionBaseUnavailable: true }
    }
    try {
      const minted = registration.extensionCredential
      if (minted !== undefined) {
        // An older binary would read the token as a general API token: it never gets one.
        if ((await deps.native.credentialExpiresAt?.(slot)) === undefined) {
          deps.onInfo?.('extension credential not stored', 'binary cannot hold one')
        } else if (isBehind()) {
          deps.onInfo?.('extension credential not stored', 'another person signed in meanwhile')
        } else {
          await deps.native.write(slot, { apiEndpoint: minted.apiBaseUrl, accessToken: minted.token, expiresAt: minted.expiresAt })
          deps.onInfo?.('extension credential stored', `expires ${new Date(minted.expiresAt).toISOString()}`)
        }
      }
      if ((await deps.native.currentFingerprint(slot)) !== registration.keyFingerprint) {
        await deps.native.commitKey(slot, registration.keyFingerprint)
      }
      await deps.meta.save(hubKey, isBehind() ? withoutAskTime(next) : next)
      if (!isBehind()) registeredFor.set(hubKey, person)
    } catch (e: unknown) {
      deps.onError('registration could not be stored', e)
      await deps.native.clear(slot).catch(() => undefined)
      // The hub holds a registration the phone cannot name any more: revoke it later.
      await enqueue(refOf(next), hubKey).catch(() => undefined)
      return { kind: 'failed', reason: 'storage' }
    }
    if (previous !== null && previous.deviceId !== registration.deviceId) await enqueue(refOf(previous), hubKey)
    await drain(provider, hubKey)
    return { kind: 'registered', deviceId: registration.deviceId }
  }

  async function rotate(provider: PushRegistrationProvider, hubKey: string, meta: RegistrationMeta): Promise<RegistrationState> {
    const slot = slotOf(hubKey, meta, perHub)
    if (!(await stillSaved(hubKey))) return NOT_REGISTERED
    let key: PushKeyMaterial
    try {
      key = await deps.native.ensureKey(slot, true)
    } catch (e: unknown) {
      deps.onError('push key could not be made', e)
      return { kind: 'failed', reason: 'storage' }
    }
    const result = await provider.rotateKey(refOf(meta), key.publicKeyJwk, key.keyFingerprint)
    if (!result.ok) return { kind: 'failed', reason: result.reason }
    if (!(await stillSaved(hubKey))) return NOT_REGISTERED
    try {
      await deps.native.commitKey(slot, key.keyFingerprint)
      await deps.meta.save(hubKey, { ...meta, keyFingerprint: key.keyFingerprint })
    } catch (e: unknown) {
      deps.onError('rotated key could not be stored', e)
      return { kind: 'failed', reason: 'storage' }
    }
    return { kind: 'registered', deviceId: meta.deviceId }
  }

  /**
   * The call token goes to the relay AND the hub, and is remembered only once both took it: a failed half is
   * retried on the next sync, and a token the system rotated or withdrew follows the same path. It never fails the
   * registration (the alert push works without a call).
   */
  async function syncCallToken(provider: PushRegistrationProvider, hubKey: string): Promise<void> {
    if (deps.readCallToken === undefined) return
    const meta = await deps.meta.load(hubKey)
    if (meta === null) return
    let voipToken: string | null
    try {
      voipToken = await deps.readCallToken()
    } catch (e: unknown) {
      deps.onError('call token could not be read', e)
      return
    }
    const addressDue = deps.calls !== undefined && meta.relayBaseUrl === undefined && !relayAddressAsked.has(hubKey)
    const held = voipToken === (meta.voipToken ?? null) && (voipToken === null || (meta.hubId !== undefined && !addressDue))
    if (held && (await deps.calls?.owesResend(hubKey)) !== true) return
    if (!(await stillSaved(hubKey))) return
    const send = (): Promise<PushCallTokenResult> => provider.setCallToken(refOf(meta), voipToken)
    const result = deps.calls === undefined ? await send() : await deps.calls.send(hubKey, voipToken, send)
    if (result === null) return
    if (!result.ok) {
      deps.onError('call token could not be registered', result.reason)
      return
    }
    relayAddressAsked.add(hubKey)
    if (!(await stillSaved(hubKey))) return
    const { voipToken: _held, ...rest } = meta
    await deps.meta.save(hubKey, {
      ...rest,
      hubId: result.hubId,
      ...(result.relayBaseUrl === undefined ? {} : { relayBaseUrl: result.relayBaseUrl }),
      ...(voipToken === null ? {} : { voipToken }),
    })
  }

  /**
   * The widget token follows the call token's order, in two remembered halves: the relay takes the token first, and only
   * then is the hub told it may push (it never sends without the flag). A failed half is retried alone on the next sync, and
   * a withdrawn token clears the relay and then the flag. It never fails the registration. Every registration (one per saved
   * server) gets the same token, as the call token does.
   */
  async function syncWidgetToken(provider: PushRegistrationProvider, hubKey: string): Promise<void> {
    if (deps.readWidgetToken === undefined) return
    const meta = await deps.meta.load(hubKey)
    if (meta === null) return
    let widgetToken: string | null
    try {
      const read = await deps.readWidgetToken()
      if (read === undefined) return
      widgetToken = read
    } catch (e: unknown) {
      deps.onError('widget token could not be read', e)
      return
    }
    const relayHolds = widgetToken === (meta.widgetToken ?? null)
    // The hub clears its flag by itself when APNs declares the old token dead, and the app is never told: a new token
    // always repeats the flag, or the widgets would stay silent for good.
    const hubKnows = widgetToken === null ? meta.widgetPush !== true : relayHolds && meta.widgetPush === true
    if (relayHolds && hubKnows) return
    let current = meta
    if (!relayHolds) {
      if (!(await stillSaved(hubKey))) return
      const held = await provider.setWidgetToken(refOf(meta), widgetToken)
      if (!held.ok) {
        deps.onError('widget token could not be registered', held.reason)
        return
      }
      if (!(await stillSaved(hubKey))) return
      const { widgetToken: _held, widgetPush: flag, ...rest } = meta
      // Withdrawn: the flag stays remembered until the hub has cleared it. Rotated: forgotten, so a failed repeat is retried.
      current = widgetToken === null ? { ...rest, ...(flag === undefined ? {} : { widgetPush: flag }) } : { ...rest, widgetToken }
      await deps.meta.save(hubKey, current)
    }
    if (hubKnows) return
    const told = await provider.setWidgetPush(refOf(current), widgetToken !== null)
    if (!told.ok) {
      // A hub that cannot take the flag yet is no failure: the relay keeps the token and the next sync asks again.
      if (told.reason === 'unsupported') {
        // Said once per hub per app run; the retry on the next sync stays.
        if (!flagUnsupportedSaid.has(hubKey)) {
          flagUnsupportedSaid.add(hubKey)
          deps.onInfo?.('widget push flag not sent', 'hub does not take it yet')
        }
      } else {
        deps.onError('widget push flag could not be sent', told.reason)
      }
      return
    }
    if (!(await stillSaved(hubKey))) return
    const { widgetPush: _flag, ...rest } = current
    await deps.meta.save(hubKey, { ...rest, ...(widgetToken === null ? {} : { widgetPush: true as const }) })
  }

  /**
   * The phone's live protocol, for the live view of its notifications. WebRTC is what a hub assumes: a person who
   * never chose otherwise costs no call. A choice is delivered only when the hub answers with it; one that does not
   * is told once more in each run of the app, never in a loop. A new registration begins from nothing.
   */
  async function syncLiveProtocol(provider: PushRegistrationProvider, hubKey: string): Promise<void> {
    if (deps.readLiveProtocol === undefined) return
    const choice = await deps.readLiveProtocol()
    const stored = await deps.meta.load(hubKey)
    if (stored === null || !(await stillSaved(hubKey))) return
    // The other calls of this pass may have been answered with what the hub holds.
    let meta = await keepHeard(hubKey, stored, provider.heardLiveProtocol())
    const owed = choice === 'hub' || meta.liveProtocolSent === true || meta.liveProtocol === 'hub'
    if (!owed || meta.liveProtocol === choice || unanswered.get(hubKey) === choice) return
    if (choice === 'hub' && meta.liveProtocolSent !== true) {
      meta = { ...meta, liveProtocolSent: true }
      await deps.meta.save(hubKey, meta)
    }
    const told = await provider.setLiveProtocol(refOf(meta), choice)
    if (!told.ok) {
      deps.onError('live protocol could not be sent', told.reason)
      return
    }
    const echo = provider.heardLiveProtocol()
    if (echo === choice) unanswered.delete(hubKey)
    else unanswered.set(hubKey, choice)
    if (!(await stillSaved(hubKey))) return
    const { liveProtocol: _held, ...rest } = meta
    await deps.meta.save(hubKey, echo === null ? rest : { ...rest, liveProtocol: echo })
  }

  async function keepHeard(hubKey: string, meta: RegistrationMeta, heard: LiveProtocol | null): Promise<RegistrationMeta> {
    if (heard === null || heard === meta.liveProtocol) return meta
    const next: RegistrationMeta = { ...meta, liveProtocol: heard }
    await deps.meta.save(hubKey, next)
    return next
  }

  /** The relay no longer holds this token: forget what was remembered for it and ask the host for a new one. */
  async function dropGoneWalkieToken(hubKey: string, meta: RegistrationMeta, kind: WalkieTokenKind): Promise<void> {
    deps.onError('relay dropped a walkie token', kind)
    if (await stillSaved(hubKey)) {
      const { watchVoipToken: _v, watchKeyFingerprint: _f, ...rest } = meta
      await deps.meta.save(hubKey, rest)
    }
    await deps.onWalkieTokenGone?.(kind).catch((e: unknown) => deps.onError('walkie token could not be requested again', e))
  }

  /** The walkie tokens follow the call token's rule: remembered only once both the relay and the hub took them. */
  async function syncWalkieTokens(provider: PushRegistrationProvider, hubKey: string): Promise<void> {
    if (deps.readWalkieTokens === undefined) return
    const meta = await deps.meta.load(hubKey)
    if (meta === null) return
    let tokens: PushWalkieTokens
    try {
      tokens = await deps.readWalkieTokens()
    } catch (e: unknown) {
      deps.onError('walkie tokens could not be read', e)
      return
    }
    const unchanged =
      meta.pttToken === undefined &&
      (tokens.watch?.voipToken ?? null) === (meta.watchVoipToken ?? null) &&
      (tokens.watch?.keyFingerprint ?? null) === (meta.watchKeyFingerprint ?? null)
    if (unchanged) return
    if (!(await stillSaved(hubKey))) return
    const result = await provider.setWalkieTokens(refOf(meta), tokens)
    if (!result.ok) {
      if (result.goneToken !== undefined) await dropGoneWalkieToken(hubKey, meta, result.goneToken)
      deps.onError('walkie tokens could not be registered', result.reason)
      return
    }
    if (!(await stillSaved(hubKey))) return
    const { pttToken: _p, watchVoipToken: _v, watchKeyFingerprint: _f, ...rest } = meta
    await deps.meta.save(hubKey, {
      ...rest,
      ...(tokens.watch === null ? {} : { watchVoipToken: tokens.watch.voipToken, watchKeyFingerprint: tokens.watch.keyFingerprint }),
    })
  }

  async function run(hubKey: string | null, person: number): Promise<RegistrationState> {
    const used: { provider: PushRegistrationProvider | null } = { provider: null }
    const state = await registerAndKeep(hubKey, person, used)
    if (state.kind === 'registered' && hubKey !== null && used.provider !== null) {
      await syncCallToken(used.provider, hubKey).catch((e: unknown) => deps.onError('call token sync failed', e))
      await syncWidgetToken(used.provider, hubKey).catch((e: unknown) => deps.onError('widget token sync failed', e))
      await syncWalkieTokens(used.provider, hubKey).catch((e: unknown) => deps.onError('walkie token sync failed', e))
      // Last: the answers to the calls above may already say what the hub holds.
      await syncLiveProtocol(used.provider, hubKey).catch((e: unknown) => deps.onError('live protocol sync failed', e))
      await deps.afterRegistered?.(hubKey).catch((e: unknown) => deps.onError('after-registered refresh failed', e))
    }
    return state
  }

  async function registerAndKeep(
    hubKey: string | null,
    person: number,
    used: { provider: PushRegistrationProvider | null },
  ): Promise<RegistrationState> {
    if (!(await deps.native.isAvailable())) {
      deps.onInfo?.('registration pass: nothing to do', 'native unavailable')
      return NOT_REGISTERED
    }
    perHub = await deps.native.keySlots()
    const enabled = await deps.isEnabled()
    // The provider can cost a hub call: ask only when there is something to register or to revoke.
    const owed =
      (await deps.meta.listHubKeys()).length > 0 ||
      (await deps.meta.loadLegacy()) !== null ||
      (await deps.meta.loadToRevoke()).length > 0
    const provider = enabled || owed ? await deps.resolveProvider() : null
    used.provider = provider
    if (!enabled) {
      deps.onInfo?.('registration pass: nothing to do', owed ? 'not enabled, wiping what is held' : 'not enabled')
      await wipeAll(provider, hubKey)
      return NOT_REGISTERED
    }
    // No hub bound: there is nobody to register at, and a registration is never filed under "no hub".
    if (hubKey === null || provider === null) {
      deps.onInfo?.('registration pass: nothing to do', hubKey === null ? 'no hub bound' : 'no provider')
      return NOT_REGISTERED
    }
    const token = await deps.readToken()
    if (token === null) {
      deps.onInfo?.('registration pass: nothing to do', 'no push token')
      return NOT_REGISTERED
    }
    await resolveLegacy(provider, hubKey, token)
    await drain(provider, hubKey)
    const stored = await deps.meta.load(hubKey)
    if (stored === null) {
      deps.onInfo?.('registration pass: register', 'no stored registration')
      return register(provider, hubKey, token, null, person)
    }
    const meta = await claimLegacySlot(hubKey, stored)

    // A native upgrade: the hub still holds the old binary's version, so register again to tell it the new one.
    const version = deps.appVersion?.() ?? ''
    if (version !== '' && meta.appVersion !== version) {
      deps.onInfo?.('registration pass: register', `app version differs, stored ${meta.appVersion ?? 'none'}, running ${version}`)
      return register(provider, hubKey, token, meta, person)
    }
    const due = await credentialDue(hubKey, meta)
    if (due !== null) {
      deps.onInfo?.('registration pass: register', due)
      return register(provider, hubKey, token, meta, person)
    }
    if ((await deps.callPush?.isLost(hubKey)) === true) {
      deps.onInfo?.('registration pass: register', 'the phone holds no registration that rings')
      return register(provider, hubKey, token, meta, person)
    }
    if ((await deps.callPush?.tellHub(hubKey, refOf(meta))) === 'register') return register(provider, hubKey, token, meta, person)
    deps.onInfo?.('registration pass: version current', `stored ${meta.appVersion ?? 'none'}, running ${version === '' ? 'unknown' : version}`)

    let current = meta
    if (meta.apnsToken !== token) {
      const updated = await provider.updateToken(refOf(meta), token)
      if (!updated.ok) {
        // The registration is gone at the other end: make a new one, and queue the old for good measure.
        if (updated.reason === 'rejected') return register(provider, hubKey, token, meta, person)
        return { kind: 'failed', reason: updated.reason }
      }
      current = { ...meta, apnsToken: token }
      if (!(await stillSaved(hubKey))) return NOT_REGISTERED
      await deps.meta.save(hubKey, current)
    }
    if ((await deps.native.currentFingerprint(slotOf(hubKey, current, perHub))) !== current.keyFingerprint) return rotate(provider, hubKey, current)
    return { kind: 'registered', deviceId: current.deviceId }
  }

  function start(hubKey: string | null): Promise<RegistrationState> {
    const person = personAt(hubKey)
    const promise: Promise<RegistrationState> = run(hubKey, person)
      .catch((e: unknown): RegistrationState => {
        deps.onError('registration sync failed', e)
        return { kind: 'failed', reason: 'storage' }
      })
      .then((state) => {
        deps.onState(state, hubKey)
        return state
      })
      .finally(() => {
        if (inFlight?.promise === promise) inFlight = null
      })
    inFlight = { hubKey, person, changes, promise }
    return promise
  }

  return {
    async dropHub(hubKey) {
      people.set(hubKey, personAt(hubKey) + 1)
      const meta = await deps.meta.load(hubKey)
      if (meta !== null) {
        await enqueue(refOf(meta), hubKey)
        await deps.meta.remove(hubKey)
      }
      await deps.native.clear({ kind: 'hub', hubKey })
    },
    async sync(hasChanged = false) {
      // Concurrent calls share one run, unless the hub, its person or what it has to hear changed meanwhile: a run belongs
      // to those it started for.
      const hubKey = deps.hubKey()
      if (hasChanged) changes += 1
      while (inFlight !== null && (inFlight.hubKey !== hubKey || inFlight.person !== personAt(hubKey) || inFlight.changes !== changes)) {
        await inFlight.promise
      }
      return inFlight !== null ? inFlight.promise : start(hubKey)
    },
    async personChanged(hubKey) {
      people.set(hubKey, personAt(hubKey) + 1)
      const meta = await deps.meta.load(hubKey)
      if (meta?.credentialAskedAt !== undefined) await deps.meta.save(hubKey, withoutAskTime(meta))
    },
  }
}
