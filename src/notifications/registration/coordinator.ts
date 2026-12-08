/**
 * Keeps the phone's push registration in line with the notifications switch
 * and the APNs token (planning#957 P4).
 *
 * `sync()` is idempotent and is called on every state change and every app
 * foreground. It never retries by itself: a failure becomes `failed` and the
 * next `sync()` (the next foreground) tries again. Concurrent calls share one
 * run. The private key is handed to the native module (shared keychain group)
 * and is never stored anywhere in JS.
 */
import type { PushRegistrationFailureReason, PushRegistrationProvider } from './provider.js'

export type RegistrationState =
  | { readonly kind: 'not-registered' }
  | { readonly kind: 'registered'; readonly deviceId: string }
  | { readonly kind: 'failed'; readonly reason: PushRegistrationFailureReason | 'storage' }

/** What survives a restart: no secret, only enough to know what is registered. */
export interface RegistrationMeta {
  readonly deviceId: string
  readonly apnsToken: string
}

export interface NativeRegistrationSink {
  isAvailable(): Promise<boolean>
  write(registration: { privateKeyPem: string; apiEndpoint: string; accessToken?: string }): Promise<void>
  clear(): Promise<void>
}

export interface RegistrationMetaStore {
  load(): Promise<RegistrationMeta | null>
  save(meta: RegistrationMeta): Promise<void>
  remove(): Promise<void>
}

export interface CoordinatorDeps {
  readonly provider: PushRegistrationProvider | null
  readonly native: NativeRegistrationSink
  readonly meta: RegistrationMetaStore
  readonly isEnabled: () => Promise<boolean>
  /** The current APNs token, or null when there is none. */
  readonly readToken: () => Promise<string | null>
  readonly appId: string
  readonly deviceName: () => string
  readonly onState: (state: RegistrationState) => void
  readonly onError: (message: string, error: unknown) => void
}

export interface RegistrationCoordinator {
  sync(): Promise<RegistrationState>
}

const NOT_REGISTERED: RegistrationState = { kind: 'not-registered' }

export function createRegistrationCoordinator(deps: CoordinatorDeps): RegistrationCoordinator {
  let inFlight: Promise<RegistrationState> | null = null

  async function wipe(meta: RegistrationMeta | null): Promise<void> {
    await deps.native.clear()
    if (meta !== null) {
      await deps.meta.remove()
      if (deps.provider !== null) {
        const result = await deps.provider.unregister(meta.deviceId)
        if (!result.ok) deps.onError('unregister failed', result.reason)
      }
    }
  }

  async function run(): Promise<RegistrationState> {
    if (!(await deps.native.isAvailable())) return NOT_REGISTERED
    const meta = await deps.meta.load()
    if (!(await deps.isEnabled())) {
      await wipe(meta)
      return NOT_REGISTERED
    }
    if (deps.provider === null) return NOT_REGISTERED
    const token = await deps.readToken()
    if (token === null) return NOT_REGISTERED
    if (meta !== null && meta.apnsToken === token) return { kind: 'registered', deviceId: meta.deviceId }

    const result = await deps.provider.register({ apnsToken: token, appId: deps.appId, deviceName: deps.deviceName() })
    if (!result.ok) return { kind: 'failed', reason: result.reason }
    const { registration } = result
    try {
      await deps.native.write({
        privateKeyPem: registration.privateKey,
        apiEndpoint: registration.apiBaseUrl,
        accessToken: registration.accessToken,
      })
      await deps.meta.save({ deviceId: registration.deviceId, apnsToken: token })
    } catch (e: unknown) {
      deps.onError('registration could not be stored', e)
      await deps.native.clear().catch(() => undefined)
      return { kind: 'failed', reason: 'storage' }
    }
    if (meta !== null && meta.deviceId !== registration.deviceId) {
      // TODO(planning#957): when this unregister fails the old server-side device is orphaned and
      // nothing retries it (the meta that named it is already replaced). Harmless while the provider
      // is a stub; the real provider needs a persisted "to unregister" list drained on foreground.
      const old = await deps.provider.unregister(meta.deviceId)
      if (!old.ok) deps.onError('previous device could not be unregistered', old.reason)
    }
    return { kind: 'registered', deviceId: registration.deviceId }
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
