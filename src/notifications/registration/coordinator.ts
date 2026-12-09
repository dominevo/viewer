/**
 * Keeps the phone's push registration in line with the notifications switch, the APNs token and the on-device
 * key (planning#957).
 *
 * `sync()` is idempotent and is called on every state change and every app foreground. It never retries by
 * itself: a failure becomes `failed` and the next `sync()` (the next foreground) tries again. Concurrent calls
 * share one run.
 *
 * The private key is made by the native module and never reaches JS; the hub holds the public half. A staged key
 * becomes the one the extension opens pushes with (`commitKey`) only after the hub acknowledged it.
 *
 * A registration that could not be revoked is not forgotten: it goes on a persisted to-revoke list, drained on
 * every sync, so an orphaned device at the hub (and the relay behind it) is retried until it is gone.
 */
import type {
  PushRegistrationFailureReason,
  PushRegistrationProvider,
  PushRegistrationRef,
  PushUnregisterResult,
} from './provider.js'
import { RELAY_ONLY_PREFIX } from './provider.js'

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
}

export interface PushKeyMaterial {
  readonly publicKeyJwk: string
  readonly keyFingerprint: string
}

export interface NativeRegistrationSink {
  isAvailable(): Promise<boolean>
  write(registration: { apiEndpoint: string; accessToken?: string }): Promise<void>
  clear(): Promise<void>
  /** The key to hand the hub; `rotate` stages a new one. The private half stays native. */
  ensureKey(rotate: boolean): Promise<PushKeyMaterial>
  /** The hub holds the staged key: make it current. */
  commitKey(keyFingerprint: string): Promise<void>
  /** The fingerprint of the key in use, or null when there is none. */
  currentFingerprint(): Promise<string | null>
}

export interface RegistrationMetaStore {
  load(): Promise<RegistrationMeta | null>
  save(meta: RegistrationMeta): Promise<void>
  remove(): Promise<void>
  loadToRevoke(): Promise<readonly PushRegistrationRef[]>
  saveToRevoke(entries: readonly PushRegistrationRef[]): Promise<void>
}

export interface CoordinatorDeps {
  /** Asked on every run: the provider depends on what the hub offers right now. */
  readonly resolveProvider: () => Promise<PushRegistrationProvider | null>
  readonly native: NativeRegistrationSink
  readonly meta: RegistrationMetaStore
  readonly isEnabled: () => Promise<boolean>
  /** The current APNs token, or null when there is none. */
  readonly readToken: () => Promise<string | null>
  readonly appId: string
  readonly deviceName: () => string
  readonly onState: (state: RegistrationState) => void
  readonly onError: (message: string, error: unknown) => void
  readonly onInfo?: (message: string, detail: unknown) => void
}

export interface RegistrationCoordinator {
  sync(): Promise<RegistrationState>
}

/** How many unauthorized answers a relay-only to-revoke entry gets before it is dropped. */
const MAX_UNAUTHORIZED_ATTEMPTS = 5

const NOT_REGISTERED: RegistrationState = { kind: 'not-registered' }

function refOf(meta: RegistrationMeta): PushRegistrationRef {
  return { deviceId: meta.deviceId, relayDeviceId: meta.relayDeviceId, appAttestKeyId: meta.appAttestKeyId }
}

export function createRegistrationCoordinator(deps: CoordinatorDeps): RegistrationCoordinator {
  let inFlight: Promise<RegistrationState> | null = null

  async function enqueue(ref: PushRegistrationRef): Promise<void> {
    const queued = await deps.meta.loadToRevoke()
    if (queued.some((entry) => entry.deviceId === ref.deviceId)) return
    await deps.meta.saveToRevoke([...queued, ref])
  }

  async function dropQueued(deviceId: string): Promise<void> {
    const queued = await deps.meta.loadToRevoke()
    const kept = queued.filter((entry) => entry.deviceId !== deviceId)
    if (kept.length !== queued.length) await deps.meta.saveToRevoke(kept)
  }

  /** Revokes what is queued. Unreachable and unauthorized stay for the next sync; a refusal is final and dropped. */
  async function drain(provider: PushRegistrationProvider): Promise<void> {
    const queued = await deps.meta.loadToRevoke()
    if (queued.length === 0) return
    const kept: PushRegistrationRef[] = []
    let counted = false
    for (const ref of queued) {
      const result: PushUnregisterResult = await provider.unregister(ref)
      if (result.ok) continue
      if (result.reason === 'rejected') deps.onError('to-revoke entry refused, dropped', result.reason)
      else if (ref.deviceId.startsWith(RELAY_ONLY_PREFIX) && result.reason === 'unauthorized') {
        // A relay-only entry the relay keeps refusing for authorization will never be revoked by retrying.
        const attempts = (ref.attempts ?? 0) + 1
        if (attempts >= MAX_UNAUTHORIZED_ATTEMPTS) deps.onError('relay-only revoke unauthorized too often, dropped', attempts)
        else {
          kept.push({ ...ref, attempts })
          counted = true
        }
      } else kept.push(ref)
    }
    if (counted || kept.length !== queued.length) await deps.meta.saveToRevoke(kept)
  }

  async function wipe(meta: RegistrationMeta | null, provider: PushRegistrationProvider | null): Promise<void> {
    // Queue first: whatever happens next, the revoke is not lost.
    if (meta !== null) await enqueue(refOf(meta))
    if (meta !== null) await deps.meta.remove()
    await deps.native.clear()
    if (provider !== null) await drain(provider)
  }

  async function register(
    provider: PushRegistrationProvider,
    token: string,
    previous: RegistrationMeta | null,
  ): Promise<RegistrationState> {
    let key: PushKeyMaterial
    try {
      key = await deps.native.ensureKey(false)
    } catch (e: unknown) {
      deps.onError('push key could not be made', e)
      return { kind: 'failed', reason: 'storage' }
    }
    const result = await provider.register({
      apnsToken: token,
      appId: deps.appId,
      deviceName: deps.deviceName(),
      publicKeyJwk: key.publicKeyJwk,
      keyFingerprint: key.keyFingerprint,
    })
    if (!result.ok) {
      if (result.revokeLater !== undefined) await enqueue(result.revokeLater).catch(() => undefined)
      // A relay that is not switched on is no failure: nothing was made, and the next foreground asks again.
      if (result.reason === 'unsupported') {
        deps.onInfo?.('push relay is not available, not registering', result.reason)
        return NOT_REGISTERED
      }
      return { kind: 'failed', reason: result.reason }
    }
    const { registration } = result
    // The hub may hand back the id of a registration still queued for revoke: that entry would now unregister
    // the fresh one, so it goes.
    await dropQueued(registration.deviceId).catch(() => undefined)
    const next: RegistrationMeta = {
      deviceId: registration.deviceId,
      apnsToken: token,
      keyFingerprint: registration.keyFingerprint,
      relayDeviceId: registration.relayDeviceId,
      appAttestKeyId: registration.appAttestKeyId,
    }
    try {
      if (registration.apiBaseUrl !== undefined) {
        await deps.native.write({ apiEndpoint: registration.apiBaseUrl, accessToken: registration.accessToken })
      }
      if ((await deps.native.currentFingerprint()) !== registration.keyFingerprint) {
        await deps.native.commitKey(registration.keyFingerprint)
      }
      await deps.meta.save(next)
    } catch (e: unknown) {
      deps.onError('registration could not be stored', e)
      await deps.native.clear().catch(() => undefined)
      // The hub holds a registration the phone cannot name any more: revoke it later.
      await enqueue(refOf(next)).catch(() => undefined)
      return { kind: 'failed', reason: 'storage' }
    }
    if (previous !== null && previous.deviceId !== registration.deviceId) await enqueue(refOf(previous))
    await drain(provider)
    return { kind: 'registered', deviceId: registration.deviceId }
  }

  async function rotate(provider: PushRegistrationProvider, meta: RegistrationMeta): Promise<RegistrationState> {
    let key: PushKeyMaterial
    try {
      key = await deps.native.ensureKey(true)
    } catch (e: unknown) {
      deps.onError('push key could not be made', e)
      return { kind: 'failed', reason: 'storage' }
    }
    const result = await provider.rotateKey(refOf(meta), key.publicKeyJwk, key.keyFingerprint)
    if (!result.ok) return { kind: 'failed', reason: result.reason }
    try {
      await deps.native.commitKey(key.keyFingerprint)
      await deps.meta.save({ ...meta, keyFingerprint: key.keyFingerprint })
    } catch (e: unknown) {
      deps.onError('rotated key could not be stored', e)
      return { kind: 'failed', reason: 'storage' }
    }
    return { kind: 'registered', deviceId: meta.deviceId }
  }

  async function run(): Promise<RegistrationState> {
    if (!(await deps.native.isAvailable())) return NOT_REGISTERED
    const meta = await deps.meta.load()
    const enabled = await deps.isEnabled()
    // The provider can cost a hub call: ask only when there is something to register or to revoke.
    const owed = meta !== null || (await deps.meta.loadToRevoke()).length > 0
    const provider = enabled || owed ? await deps.resolveProvider() : null
    if (!enabled) {
      await wipe(meta, provider)
      return NOT_REGISTERED
    }
    if (provider === null) return NOT_REGISTERED
    await drain(provider)
    const token = await deps.readToken()
    if (token === null) return NOT_REGISTERED
    if (meta === null) return register(provider, token, null)

    let current = meta
    if (meta.apnsToken !== token) {
      const updated = await provider.updateToken(refOf(meta), token)
      if (!updated.ok) {
        // The registration is gone at the other end: make a new one, and queue the old for good measure.
        if (updated.reason === 'rejected') return register(provider, token, meta)
        return { kind: 'failed', reason: updated.reason }
      }
      current = { ...meta, apnsToken: token }
      await deps.meta.save(current)
    }
    if ((await deps.native.currentFingerprint()) !== current.keyFingerprint) return rotate(provider, current)
    return { kind: 'registered', deviceId: current.deviceId }
  }

  return {
    sync() {
      if (inFlight !== null) return inFlight
      const current = run()
        .catch((e: unknown): RegistrationState => {
          deps.onError('registration sync failed', e)
          return { kind: 'failed', reason: 'storage' }
        })
        .then((state) => {
          deps.onState(state)
          return state
        })
        .finally(() => {
          inFlight = null
        })
      inFlight = current
      return current
    },
  }
}
