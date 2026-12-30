/**
 * The calls a REMOVED hub still gets: this phone's push registration and its device record, revoked over the raw
 * wire with the session the removal held aside (planning#1118). No live connection exists for such a hub, so the
 * generated cap client is not available; the wire format is the one `hub-auth-wire` pins.
 *
 * An access token the hub no longer accepts is renewed once with the held refresh token; the renewed pair is
 * handed to `save` so the next retry starts from it. The renewal carries a retry key (`auth/retry-key.ts`), which is
 * kept with the held session: the server's own slot is gone with the server.
 */
import { z } from 'zod'
import { getTrpcQuery, postTrpcMutation, type FetchLike, type WireOutcome } from '../../auth/hub-auth-wire.js'
import { createRetryKeys, sendsRetryKey } from '../../auth/retry-key.js'
import type { HeldSession } from '../../connection/server-store.js'
import type { HubPushApi, HubPushResult } from './hub-push-calls.js'
import type { PushRegistrationFailureReason } from './provider.js'

/** The hub's own codes (`data.i18n.code`) for "this registration / device record is already gone". */
const ALREADY_GONE: ReadonlySet<string> = new Set(['personal-device.not-found', 'personal-device.push-not-registered'])

const RelayInfoSchema = z.object({ relayBaseUrl: z.string().min(1), hubId: z.string().min(1) })
const RefreshSchema = z.object({ token: z.string().min(1), refreshToken: z.string().min(1).optional() })

export interface RemovedHubSession {
  /** The push calls the relay provider needs; the writes of a registration are not offered here. */
  readonly hub: HubPushApi
  /** Removes this phone's device record at the hub; already gone is `ok`. */
  removeDevice(deviceId: number): Promise<HubPushResult<true>>
}

export interface RemovedHubSessionDeps {
  readonly held: HeldSession
  readonly fetchFn?: FetchLike
  /** Keeps the held session as it is now, for the next try or the next start of the app. */
  readonly save: (held: HeldSession) => Promise<void>
}

function reasonOf(outcome: WireOutcome): PushRegistrationFailureReason {
  if (outcome.status === 'unauthorized' || outcome.status === 'forbidden') return 'unauthorized'
  if (outcome.status === 'missing') return 'unsupported'
  // a network failure or a 5xx decides nothing; a coded refusal (4xx) is final
  if (outcome.status === 'error' && outcome.httpStatus !== undefined && outcome.httpStatus >= 400 && outcome.httpStatus < 500) return 'rejected'
  return 'unreachable'
}

const NOT_USED: HubPushResult<never> = { ok: false, reason: 'unsupported' }

export function createRemovedHubSession(deps: RemovedHubSessionDeps): RemovedHubSession {
  let held = deps.held
  const fetchOpt = deps.fetchFn === undefined ? {} : { fetchFn: deps.fetchFn }

  const call = (procedure: string, input: unknown): Promise<WireOutcome> =>
    postTrpcMutation({ baseUrl: held.serverUrl, procedure, input, bearer: held.token, timeoutMs: 15_000, ...fetchOpt })

  const retryKeys = createRetryKeys({
    getRetryKey: async () => held.retryKey ?? null,
    async setRetryKey(_serverId, value) {
      const next: HeldSession = { ...held, retryKey: value }
      await deps.save(next)
      held = next
    },
    // It goes with the write of the renewed pair, and there is no read here that could fail.
    clearRetryKey: async () => undefined,
    getRetryKeyMisses: async () => null,
    setRetryKeyMisses: async () => undefined,
  })

  async function renew(): Promise<boolean> {
    if (held.refreshToken === null) return false
    const retryKey = sendsRetryKey(held.serverUrl) ? await retryKeys.keyFor(held.serverUrl, held.refreshToken, () => false) : null
    const outcome = await postTrpcMutation({
      baseUrl: held.serverUrl,
      procedure: 'auth.refreshSession',
      input: { refreshToken: held.refreshToken, ...(retryKey?.kind === 'key' ? { retryKey: retryKey.key } : {}) },
      timeoutMs: 15_000,
      ...fetchOpt,
    })
    if (outcome.status !== 'ok') return false
    const parsed = RefreshSchema.safeParse(outcome.data)
    if (!parsed.success) return false
    held = { serverUrl: held.serverUrl, token: parsed.data.token, refreshToken: parsed.data.refreshToken ?? held.refreshToken }
    await deps.save(held)
    await retryKeys.drop(held.serverUrl)
    return true
  }

  const query = (procedure: string, input: unknown): Promise<WireOutcome> =>
    getTrpcQuery({ baseUrl: held.serverUrl, procedure, input, bearer: held.token, timeoutMs: 15_000, ...fetchOpt })

  async function authed(run: (procedure: string, input: unknown) => Promise<WireOutcome>, procedure: string, input: unknown): Promise<WireOutcome> {
    const first = await run(procedure, input)
    if (first.status !== 'unauthorized') return first
    return (await renew()) ? run(procedure, input) : first
  }

  async function revoking(procedure: string, input: unknown): Promise<HubPushResult<true>> {
    const outcome = await authed(call, procedure, input)
    if (outcome.status === 'ok') return { ok: true, value: true }
    if ((outcome.status === 'error' || outcome.status === 'forbidden') && ALREADY_GONE.has(outcome.domainCode ?? '')) {
      return { ok: true, value: true }
    }
    return { ok: false, reason: reasonOf(outcome) }
  }

  const hub: HubPushApi = {
    async getPushRelayInfo() {
      const outcome = await authed(query, 'personalDeviceApp.getPushRelayInfo', {})
      if (outcome.status !== 'ok') return { ok: false, reason: reasonOf(outcome) }
      const info = RelayInfoSchema.safeParse(outcome.data)
      return info.success ? { ok: true, value: info.data } : { ok: false, reason: 'rejected' }
    },
    ensureDevice: async () => NOT_USED,
    registerPush: async () => NOT_USED,
    updatePush: async () => NOT_USED,
    confirmDevice: async () => NOT_USED,
    setWidgetPush: async () => NOT_USED,
    setLiveProtocol: async () => NOT_USED,
    heardLiveProtocol: () => null,
    unregisterPush: (deviceId) => revoking('personalDeviceApp.unregisterPush', { deviceId }),
  }

  return { hub, removeDevice: (deviceId) => revoking('personalDeviceApp.unregister', { deviceId }) }
}
