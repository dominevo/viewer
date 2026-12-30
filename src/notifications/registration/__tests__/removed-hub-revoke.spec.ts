import { describe, expect, it } from 'vitest'
import type { HeldSession } from '../../../connection/server-store.js'
import type { KeySlot, RegistrationMeta, RevokeEntry } from '../coordinator.js'
import { FakeRegistrationProvider } from '../fake-provider.js'
import { MAX_REMOVED_ATTEMPTS, MAX_REMOVED_AGE_MS, retryRemovedHubRevokes, revokeOnRemove, type RemovedHubDeps } from '../removed-hub-revoke.js'
import type { HubPushResult } from '../hub-push-calls.js'
import type { RemovedHubSession } from '../removed-hub-wire.js'

const metaOf = (deviceId: string): RegistrationMeta => ({
  deviceId,
  apnsToken: 'apns',
  keyFingerprint: `fp-${deviceId}`,
  relayDeviceId: `relay-${deviceId}`,
  appAttestKeyId: 'attest',
})

function setup(options: { perHub: boolean; saved: string[] }) {
  const metas = new Map<string, RegistrationMeta>([
    ['hub-a', metaOf('11')],
    ['hub-b', metaOf('22')],
  ])
  let queue: readonly RevokeEntry[] = []
  const cleared: Array<KeySlot | 'all'> = []
  const sessions = new Map<string, HeldSession>()
  /** What the live store still has: the removal deletes B's, but the hold was copied first. */
  const live = new Map<string, HeldSession>([
    ['hub-a', { serverUrl: 'https://a', token: 'tok-a', refreshToken: null }],
    ['hub-b', { serverUrl: 'https://b', token: 'tok-b', refreshToken: 'ref-b' }],
  ])
  const providers = new Map<string, FakeRegistrationProvider>()
  const usedTokens: string[] = []
  const devicesRemoved: number[] = []
  const state = { saved: options.saved, removeResult: { ok: true, value: true } as HubPushResult<true>, now: 1_000_000, holdWorks: true }
  const infos: Array<[string, unknown]> = []
  const deps: RemovedHubDeps = {
    meta: {
      load: async (k) => metas.get(k) ?? null,
      save: async (k, m) => void metas.set(k, m),
      remove: async (k) => void metas.delete(k),
      listHubKeys: async () => [...metas.keys()],
      loadToRevoke: async () => queue,
      saveToRevoke: async (e) => {
        queue = e
      },
      loadLegacy: async () => null,
      saveLegacy: async () => undefined,
      removeLegacy: async () => undefined,
    },
    native: {
      isAvailable: async () => true,
      keySlots: async () => options.perHub,
      write: async () => undefined,
      clear: async (scope) => void cleared.push(scope),
      ensureKey: async () => ({ publicKeyJwk: '', keyFingerprint: '' }),
      commitKey: async () => undefined,
      currentFingerprint: async () => null,
    },
    sessions: {
      hold: async (hubKey) => {
        const found = live.get(hubKey)
        if (found === undefined || !state.holdWorks) return false
        sessions.set(hubKey, found)
        return true
      },
      get: async (hubKey) => sessions.get(hubKey) ?? null,
      put: async (hubKey, held) => void sessions.set(hubKey, held),
      drop: async (hubKey) => void sessions.delete(hubKey),
    },
    remainingHubKeys: async () => state.saved,
    now: () => state.now,
    onWarn: (message, detail) => void infos.push([message, detail]),
    connect: (held, hubKey) => {
      usedTokens.push(held.token)
      const provider = providers.get(hubKey) ?? new FakeRegistrationProvider()
      providers.set(hubKey, provider)
      const session: RemovedHubSession = {
        hub: {
          getPushRelayInfo: async () => ({ ok: false, reason: 'unsupported' }),
          ensureDevice: async () => ({ ok: false, reason: 'unsupported' }),
          registerPush: async () => ({ ok: false, reason: 'unsupported' }),
          updatePush: async () => ({ ok: false, reason: 'unsupported' }),
          confirmDevice: async () => ({ ok: false, reason: 'unsupported' }),
          setWidgetPush: async () => ({ ok: false, reason: 'unsupported' }),
          setLiveProtocol: async () => ({ ok: false, reason: 'unsupported' }),
          heardLiveProtocol: () => null,
          unregisterPush: async () => ({ ok: true, value: true }),
        },
        removeDevice: async (deviceId) => {
          devicesRemoved.push(deviceId)
          return state.removeResult
        },
      }
      return { provider, session }
    },
  }
  return {
    deps,
    metas,
    cleared,
    sessions,
    usedTokens,
    devicesRemoved,
    infos,
    state,
    providerOf: (hubKey: string) => providers.get(hubKey),
    queue: () => queue,
    saved: (keys: string[]) => void (state.saved = keys),
    /** Makes the hub unreachable for the provider created next. */
    unreachable: (hubKey: string) => {
      const provider = new FakeRegistrationProvider()
      provider.failNextWith({ ok: false, reason: 'unreachable' })
      providers.set(hubKey, provider)
    },
  }
}

describe('removing a saved server revokes it (planning#1118)', () => {
  it('revokes B with B credentials, clears B slot and meta, leaves A alone', async () => {
    const h = setup({ perHub: true, saved: ['hub-a'] })
    await revokeOnRemove(h.deps, 'hub-b')

    expect(h.usedTokens).toEqual(['tok-b'])
    expect(h.providerOf('hub-b')?.unregistered.map((r) => r.deviceId)).toEqual(['22'])
    expect(h.devicesRemoved).toEqual([22])
    expect(h.metas.has('hub-b')).toBe(false)
    expect(h.cleared).toEqual([{ kind: 'hub', hubKey: 'hub-b' }])
    // A: meta kept, nothing queued for it, nothing revoked at it
    expect(h.metas.get('hub-a')?.deviceId).toBe('11')
    expect(h.providerOf('hub-a')).toBeUndefined()
    expect(h.queue()).toEqual([])
    expect(h.sessions.has('hub-b')).toBe(false)
  })

  it('an unreachable hub keeps the entry and the held session, and the next retry revokes it', async () => {
    const h = setup({ perHub: true, saved: ['hub-a'] })
    h.unreachable('hub-b')
    await revokeOnRemove(h.deps, 'hub-b')

    expect(h.queue().map((e) => [e.deviceId, e.hubKey])).toEqual([['22', 'hub-b']])
    expect(h.sessions.get('hub-b')?.token).toBe('tok-b')
    expect(h.metas.has('hub-b')).toBe(false)
    expect(h.cleared).toEqual([{ kind: 'hub', hubKey: 'hub-b' }])

    h.providerOf('hub-b')?.failNextWith(null)
    await retryRemovedHubRevokes(h.deps, ['hub-a'])

    expect(h.providerOf('hub-b')?.unregistered).toHaveLength(2)
    expect(h.queue()).toEqual([])
    expect(h.sessions.has('hub-b')).toBe(false)
    expect(h.devicesRemoved).toEqual([22])
  })

  it('a retry never touches a hub that is still saved', async () => {
    const h = setup({ perHub: true, saved: ['hub-a', 'hub-b'] })
    await retryRemovedHubRevokes(h.deps, ['hub-a', 'hub-b'])
    expect(h.providerOf('hub-b')).toBeUndefined()
  })

  it('an old binary with two hubs clears nothing natively (the one key is shared)', async () => {
    const h = setup({ perHub: false, saved: ['hub-a'] })
    await revokeOnRemove(h.deps, 'hub-b')
    expect(h.cleared).toEqual([])
    expect(h.metas.has('hub-b')).toBe(false)
  })

  it('an old binary clears the native registration with the last hub', async () => {
    const h = setup({ perHub: false, saved: [] })
    await revokeOnRemove(h.deps, 'hub-a')
    expect(h.cleared).toEqual(['all'])
  })

  it('a hub that held nothing owes nothing and holds no session', async () => {
    const h = setup({ perHub: true, saved: ['hub-a'] })
    h.metas.delete('hub-b')
    await revokeOnRemove(h.deps, 'hub-b')
    expect(h.usedTokens).toEqual([])
    expect(h.sessions.size).toBe(0)
  })

  it('a dead credential on the device call is final: the entry and the held session go, not retried forever', async () => {
    const h = setup({ perHub: true, saved: ['hub-a'] })
    h.state.removeResult = { ok: false, reason: 'unauthorized' }
    await revokeOnRemove(h.deps, 'hub-b')
    expect(h.queue()).toEqual([])
    expect(h.sessions.has('hub-b')).toBe(false)
  })

  it('an unreachable hub is given up on after the attempt cap, naming the hub in the log', async () => {
    const h = setup({ perHub: true, saved: ['hub-a'] })
    h.unreachable('hub-b')
    await revokeOnRemove(h.deps, 'hub-b')
    for (let i = 1; i < MAX_REMOVED_ATTEMPTS - 1; i++) await retryRemovedHubRevokes(h.deps, ['hub-a'])
    expect(h.queue()).toHaveLength(1)
    await retryRemovedHubRevokes(h.deps, ['hub-a'])
    expect(h.queue()).toEqual([])
    expect(h.sessions.has('hub-b')).toBe(false)
    expect(h.infos.some(([m, d]) => m.includes('given up') && JSON.stringify(d).includes('hub-b'))).toBe(true)
  })

  it('an unreachable hub is given up on after the age cap', async () => {
    const h = setup({ perHub: true, saved: ['hub-a'] })
    h.unreachable('hub-b')
    await revokeOnRemove(h.deps, 'hub-b')
    expect(h.queue()).toHaveLength(1)
    h.state.now += MAX_REMOVED_AGE_MS + 1
    await retryRemovedHubRevokes(h.deps, ['hub-a'])
    expect(h.queue()).toEqual([])
    expect(h.sessions.has('hub-b')).toBe(false)
  })

  it('a removal that could not hold the session logs the lost revoke, naming the hub', async () => {
    const h = setup({ perHub: true, saved: ['hub-a'] })
    h.state.holdWorks = false
    await revokeOnRemove(h.deps, 'hub-b')
    expect(h.queue()).toEqual([])
    expect(h.infos.some(([m, d]) => m.includes('no held session') && JSON.stringify(d).includes('hub-b'))).toBe(true)
  })
})
