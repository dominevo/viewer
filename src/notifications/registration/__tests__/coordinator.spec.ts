import { describe, expect, it, vi } from 'vitest'
import {
  createRegistrationCoordinator,
  type CoordinatorDeps,
  type RegistrationMeta,
  type RegistrationState,
} from '../coordinator.js'
import { FakeRegistrationProvider } from '../fake-provider.js'
import type { PushRegistrationRef } from '../provider.js'
import type { LegacyRegistrationMeta, RevokeEntry } from '../coordinator.js'
import { registrationStatusKey } from '../status-line.js'

/** The native module as the coordinator sees it: the private halves exist only in `keys`, never in a return value. */
function setup(overrides: Partial<CoordinatorDeps> = {}) {
  const provider = new FakeRegistrationProvider()
  let enabled = true
  let hidden = false
  let token: string | null = 'apns-1'
  const metas = new Map<string, RegistrationMeta>()
  let legacy: LegacyRegistrationMeta | null = null
  let hub: string | null = 'hub-a'
  let saved: readonly string[] = ['hub-a']
  let toRevoke: readonly RevokeEntry[] = []
  const keys: { current: string | null; staged: string | null; counter: number } = {
    current: null,
    staged: null,
    counter: 0,
  }
  const written: Array<{ apiEndpoint: string; accessToken?: string }> = []
  const states: Array<{ state: RegistrationState; hubKey: string | null }> = []
  const deps: CoordinatorDeps = {
    resolveProvider: async () => (hidden ? null : provider),
    native: {
      isAvailable: async () => true,
      write: async (r) => {
        written.push(r)
      },
      clear: async () => {
        keys.current = null
        keys.staged = null
      },
      ensureKey: async (rotate) => {
        if (rotate || (keys.staged === null && keys.current === null)) {
          keys.counter += 1
          keys.staged = `fp-${keys.counter}`
        }
        const fp = keys.staged ?? keys.current ?? ''
        return { publicKeyJwk: `jwk-of-${fp}`, keyFingerprint: fp }
      },
      commitKey: async (fp) => {
        if (keys.staged !== fp) throw new Error('no staged key')
        keys.current = fp
        keys.staged = null
      },
      currentFingerprint: async () => keys.current,
    },
    meta: {
      load: async (k) => metas.get(k) ?? null,
      save: async (k, m) => {
        metas.set(k, m)
      },
      remove: async (k) => {
        metas.delete(k)
      },
      listHubKeys: async () => [...metas.keys()],
      loadToRevoke: async () => toRevoke,
      saveToRevoke: async (entries) => {
        toRevoke = entries
      },
      loadLegacy: async () => legacy,
      saveLegacy: async (l) => {
        legacy = l
      },
      removeLegacy: async () => {
        legacy = null
      },
    },
    hubKey: () => hub,
    savedHubKeys: async () => saved,
    isEnabled: async () => enabled,
    readToken: async () => token,
    appId: 'app.test',
    deviceName: () => 'Test phone',
    onState: (state, hubKey) => states.push({ state, hubKey }),
    onError: vi.fn(),
    ...overrides,
  }
  return {
    provider,
    keys,
    written,
    states,
    coordinator: createRegistrationCoordinator(deps),
    setEnabled: (v: boolean) => (enabled = v),
    hideProvider: (v: boolean) => (hidden = v),
    setToken: (v: string | null) => (token = v),
    getMeta: (k = 'hub-a') => metas.get(k) ?? null,
    getToRevoke: () => toRevoke.map(({ hubKey: _hubKey, ...ref }) => ref),
    getQueue: () => toRevoke,
    /** Entries of the current hub unless they say otherwise. */
    seedToRevoke: (entries: readonly PushRegistrationRef[]) => {
      toRevoke = entries.map((entry) => ({ ...entry, hubKey: 'hub-a' }))
    },
    seedQueue: (entries: readonly RevokeEntry[]) => {
      toRevoke = entries
    },
    seedLegacy: (l: LegacyRegistrationMeta | null) => {
      legacy = l
    },
    getLegacy: () => legacy,
    setHub: (k: string | null) => {
      hub = k
    },
    setSaved: (k: readonly string[]) => {
      saved = k
    },
    loseKey: () => {
      keys.current = null
    },
  }
}

describe('registration coordinator', () => {
  it('registers once with the public key, commits it after the hub acknowledged, and stores no secret', async () => {
    const t = setup()
    const state = await t.coordinator.sync()
    expect(state).toEqual({ kind: 'registered', deviceId: 'fake-device-1' })
    expect(t.provider.registered).toEqual([
      { apnsToken: 'apns-1', appId: 'app.test', deviceName: 'Test phone', publicKeyJwk: 'jwk-of-fp-1', keyFingerprint: 'fp-1' },
    ])
    expect(t.keys.current).toBe('fp-1')
    expect(t.keys.staged).toBeNull()
    expect(t.getMeta()).toEqual({
      deviceId: 'fake-device-1',
      apnsToken: 'apns-1',
      keyFingerprint: 'fp-1',
      relayDeviceId: 'fake-relay-1',
      appAttestKeyId: 'fake-attest-1',
    })
    // the hub hands no endpoint or token: nothing is written to the extension's registration
    expect(t.written).toEqual([])
    await t.coordinator.sync()
    expect(t.provider.registered).toHaveLength(1)
    expect(t.provider.tokenUpdates).toHaveLength(0)
    expect(t.provider.keyRotations).toHaveLength(0)
  })

  it('does not commit a key the hub did not take', async () => {
    const t = setup()
    t.provider.failNextWith({ ok: false, reason: 'unreachable' })
    expect(await t.coordinator.sync()).toEqual({ kind: 'failed', reason: 'unreachable' })
    expect(t.keys.current).toBeNull()
    expect(t.keys.staged).toBe('fp-1')
    expect(t.getMeta()).toBeNull()
    // the next foreground offers the SAME staged key, not a new one
    t.provider.failNextWith(null)
    expect((await t.coordinator.sync()).kind).toBe('registered')
    expect(t.provider.registered.map((r) => r.keyFingerprint)).toEqual(['fp-1', 'fp-1'])
    expect(t.keys.current).toBe('fp-1')
  })

  it('a changed token updates the registration instead of making a new one', async () => {
    const t = setup()
    await t.coordinator.sync()
    t.setToken('apns-2')
    const state = await t.coordinator.sync()
    await t.coordinator.sync()
    expect(state).toEqual({ kind: 'registered', deviceId: 'fake-device-1' })
    expect(t.provider.registered).toHaveLength(1)
    expect(t.provider.tokenUpdates).toEqual([
      {
        ref: { deviceId: 'fake-device-1', relayDeviceId: 'fake-relay-1', appAttestKeyId: 'fake-attest-1' },
        apnsToken: 'apns-2',
      },
    ])
    expect(t.getMeta()?.apnsToken).toBe('apns-2')
    expect(t.provider.unregistered).toHaveLength(0)
  })

  it('a token update that fails keeps the old token so the next sync tries again', async () => {
    const t = setup()
    await t.coordinator.sync()
    t.setToken('apns-2')
    t.provider.failNextWith({ ok: false, reason: 'unreachable' }, ['updateToken'])
    expect(await t.coordinator.sync()).toEqual({ kind: 'failed', reason: 'unreachable' })
    expect(t.getMeta()?.apnsToken).toBe('apns-1')
    t.provider.failNextWith(null)
    expect((await t.coordinator.sync()).kind).toBe('registered')
    expect(t.getMeta()?.apnsToken).toBe('apns-2')
  })

  it('a token update the relay rejects (device gone) registers anew and revokes the old one', async () => {
    const t = setup()
    await t.coordinator.sync()
    t.setToken('apns-2')
    t.provider.failNextWith({ ok: false, reason: 'rejected' }, ['updateToken'])
    const state = await t.coordinator.sync()
    expect(state).toEqual({ kind: 'registered', deviceId: 'fake-device-2' })
    expect(t.provider.unregistered.map((r) => r.deviceId)).toEqual(['fake-device-1'])
    expect(t.getToRevoke()).toEqual([])
  })

  it('a lost key makes a new one, tells the hub, and commits only after it answered', async () => {
    const t = setup()
    await t.coordinator.sync()
    t.loseKey()
    const state = await t.coordinator.sync()
    expect(state).toEqual({ kind: 'registered', deviceId: 'fake-device-1' })
    expect(t.provider.registered).toHaveLength(1)
    expect(t.provider.keyRotations).toEqual([
      {
        ref: { deviceId: 'fake-device-1', relayDeviceId: 'fake-relay-1', appAttestKeyId: 'fake-attest-1' },
        publicKeyJwk: 'jwk-of-fp-2',
        keyFingerprint: 'fp-2',
      },
    ])
    expect(t.keys.current).toBe('fp-2')
    expect(t.getMeta()?.keyFingerprint).toBe('fp-2')
    await t.coordinator.sync()
    expect(t.provider.keyRotations).toHaveLength(1)
  })

  it('a rotation the hub refuses leaves the old key current and the meta untouched', async () => {
    const t = setup()
    await t.coordinator.sync()
    t.keys.current = 'fp-other'
    t.provider.failNextWith({ ok: false, reason: 'unreachable' }, ['rotateKey'])
    expect(await t.coordinator.sync()).toEqual({ kind: 'failed', reason: 'unreachable' })
    expect(t.keys.current).toBe('fp-other')
    expect(t.getMeta()?.keyFingerprint).toBe('fp-1')
  })

  it('wipes the keychain entry and unregisters when the switch goes off', async () => {
    const t = setup()
    await t.coordinator.sync()
    t.setEnabled(false)
    expect(await t.coordinator.sync()).toEqual({ kind: 'not-registered' })
    expect(t.keys.current).toBeNull()
    expect(t.provider.unregistered.map((r) => r.deviceId)).toEqual(['fake-device-1'])
    expect(t.getMeta()).toBeNull()
    expect(t.getToRevoke()).toEqual([])
  })

  it('a revoke that fails is kept and drained on the next foreground, once the hub answers', async () => {
    const t = setup()
    await t.coordinator.sync()
    t.setEnabled(false)
    t.provider.failNextWith({ ok: false, reason: 'unreachable' })
    await t.coordinator.sync()
    expect(t.getMeta()).toBeNull()
    expect(t.getToRevoke().map((r) => r.deviceId)).toEqual(['fake-device-1'])
    // still down: still queued, and not duplicated
    await t.coordinator.sync()
    expect(t.getToRevoke()).toHaveLength(1)
    t.provider.failNextWith(null)
    await t.coordinator.sync()
    expect(t.getToRevoke()).toEqual([])
    expect(t.provider.unregistered.at(-1)?.deviceId).toBe('fake-device-1')
  })

  it('drains the queue before registering again, and drops an entry the hub refuses for good', async () => {
    const t = setup()
    await t.coordinator.sync()
    t.setEnabled(false)
    t.provider.failNextWith({ ok: false, reason: 'unreachable' })
    await t.coordinator.sync()
    t.provider.failNextWith({ ok: false, reason: 'rejected' }, ['unregister'])
    t.setEnabled(true)
    expect((await t.coordinator.sync()).kind).toBe('registered')
    expect(t.getToRevoke()).toEqual([])
  })

  it('a queued revoke of a hub id the new registration got again never unregisters the fresh one', async () => {
    const t = setup()
    t.provider.fixedDeviceId = 'fake-device-1'
    await t.coordinator.sync()
    t.setEnabled(false)
    t.provider.failNextWith({ ok: false, reason: 'unreachable' })
    await t.coordinator.sync()
    expect(t.getToRevoke().map((r) => r.deviceId)).toEqual(['fake-device-1'])
    // back on while the hub still cannot revoke: the registration answers with the same hub id
    t.setEnabled(true)
    t.provider.failNextWith({ ok: false, reason: 'unreachable' }, ['unregister'])
    expect((await t.coordinator.sync()).kind).toBe('registered')
    expect(t.getToRevoke()).toEqual([])
    t.provider.failNextWith(null)
    const calls = t.provider.unregistered.length
    await t.coordinator.sync()
    expect(t.provider.unregistered).toHaveLength(calls)
  })

  it('a relay that is not switched on is the quiet not-registered state, not a failure', async () => {
    const t = setup()
    t.provider.failNextWith({ ok: false, reason: 'unsupported' })
    expect(await t.coordinator.sync()).toEqual({ kind: 'not-registered' })
    expect(t.getMeta()).toBeNull()
    expect(t.keys.current).toBeNull()
  })

  it('a relay-only entry that stays unauthorized is dropped after 5 attempts, with a log', async () => {
    const onError = vi.fn()
    const t = setup({ onError })
    await t.coordinator.sync()
    t.seedToRevoke([{ deviceId: 'relay-only:r1', relayDeviceId: 'r1', appAttestKeyId: 'k1' }])
    t.provider.failNextWith({ ok: false, reason: 'unauthorized' }, ['unregister'])
    for (let i = 1; i <= 4; i += 1) {
      await t.coordinator.sync()
      expect(t.getToRevoke().map((r) => r.attempts)).toEqual([i])
    }
    expect(onError).not.toHaveBeenCalled()
    await t.coordinator.sync()
    expect(t.getToRevoke()).toEqual([])
    expect(onError).toHaveBeenCalledWith('relay-only revoke unauthorized too often, dropped', 5)
  })

  it('an unauthorized hub entry is never counted or dropped', async () => {
    const t = setup()
    await t.coordinator.sync()
    t.seedToRevoke([{ deviceId: '42' }])
    t.provider.failNextWith({ ok: false, reason: 'unauthorized' }, ['unregister'])
    for (let i = 0; i < 6; i += 1) await t.coordinator.sync()
    expect(t.getToRevoke()).toEqual([{ deviceId: '42' }])
  })

  it('a failure is reported with its reason, writes nothing and does not loop', async () => {
    const t = setup()
    t.provider.failNextWith({ ok: false, reason: 'unreachable' })
    expect(await t.coordinator.sync()).toEqual({ kind: 'failed', reason: 'unreachable' })
    expect(t.provider.registered).toHaveLength(1)
    expect(t.getMeta()).toBeNull()
    t.provider.failNextWith(null)
    expect((await t.coordinator.sync()).kind).toBe('registered')
    expect(t.provider.registered).toHaveLength(2)
  })

  it('concurrent syncs share one registration', async () => {
    const t = setup()
    await Promise.all([t.coordinator.sync(), t.coordinator.sync(), t.coordinator.sync()])
    expect(t.provider.registered).toHaveLength(1)
  })

  it('a failed key commit is a storage failure, leaves no meta and queues the hub registration for revoke', async () => {
    const t = setup()
    const failing = setup({
      native: {
        isAvailable: async () => true,
        write: async () => undefined,
        clear: async () => undefined,
        ensureKey: async () => ({ publicKeyJwk: 'j', keyFingerprint: 'f' }),
        commitKey: async () => {
          throw new Error('keychain denied')
        },
        currentFingerprint: async () => null,
      },
    })
    expect(await failing.coordinator.sync()).toEqual({ kind: 'failed', reason: 'storage' })
    expect(failing.getMeta()).toBeNull()
    expect(failing.getToRevoke().map((r) => r.deviceId)).toEqual(['fake-device-1'])
    expect(t.getMeta()).toBeNull()
  })

  it('does nothing without a token', async () => {
    const t = setup()
    t.setToken(null)
    expect(await t.coordinator.sync()).toEqual({ kind: 'not-registered' })
    expect(t.provider.registered).toHaveLength(0)
  })

  it('on a binary without the native module nothing is called', async () => {
    const noop = vi.fn()
    const t = setup({
      native: {
        isAvailable: async () => false,
        write: noop,
        clear: noop,
        ensureKey: noop,
        commitKey: noop,
        currentFingerprint: noop,
      },
    })
    expect(await t.coordinator.sync()).toEqual({ kind: 'not-registered' })
    t.setEnabled(false)
    await t.coordinator.sync()
    expect(t.provider.registered).toHaveLength(0)
    expect(t.provider.unregistered).toHaveLength(0)
    expect(noop).not.toHaveBeenCalled()
  })

  it('without a provider the switch off still wipes the keychain and keeps the revoke queued for later', async () => {
    const t = setup()
    await t.coordinator.sync()
    t.hideProvider(true)
    t.setEnabled(false)
    expect(await t.coordinator.sync()).toEqual({ kind: 'not-registered' })
    expect(t.keys.current).toBeNull()
    expect(t.getMeta()).toBeNull()
    expect(t.provider.unregistered).toHaveLength(0)
    expect(t.getToRevoke().map((r) => r.deviceId)).toEqual(['fake-device-1'])
    t.hideProvider(false)
    await t.coordinator.sync()
    expect(t.provider.unregistered.map((r) => r.deviceId)).toEqual(['fake-device-1'])
    expect(t.getToRevoke()).toEqual([])
  })
})

describe('status line', () => {
  it('switch off with no registration and an empty queue never resolves a provider', async () => {
    const resolveProvider = vi.fn<CoordinatorDeps['resolveProvider']>(async () => null)
    const t = setup({ resolveProvider })
    t.setEnabled(false)
    const state = await t.coordinator.sync()
    expect(state).toEqual({ kind: 'not-registered' })
    expect(resolveProvider).not.toHaveBeenCalled()
  })

  it('switch off still resolves a provider while a revoke is owed', async () => {
    const resolveProvider = vi.fn<CoordinatorDeps['resolveProvider']>(async () => null)
    const t = setup({ resolveProvider })
    t.setEnabled(false)
    t.seedToRevoke([{ deviceId: 'old-1' }])
    await t.coordinator.sync()
    expect(resolveProvider).toHaveBeenCalledTimes(1)
  })

  it('maps each state to one status key', () => {
    expect(registrationStatusKey({ kind: 'registered', deviceId: 'd' }).key).toBe('v2.notifications.regOk')
    expect(registrationStatusKey({ kind: 'not-registered' }).key).toBe('v2.notifications.regNone')
    expect(registrationStatusKey({ kind: 'failed', reason: 'rejected' })).toEqual({
      key: 'v2.notifications.regFailed',
      reason: 'rejected',
    })
  })
})

describe('registration per hub (planning#1117)', () => {
  const legacyMeta: LegacyRegistrationMeta = {
    deviceId: 'old-7',
    apnsToken: 'apns-1',
    keyFingerprint: 'fp-1',
    relayDeviceId: 'r7',
    appAttestKeyId: 'k7',
  }

  it('a second hub registers although the first hub holds a meta with the same token', async () => {
    const t = setup()
    expect(await t.coordinator.sync()).toEqual({ kind: 'registered', deviceId: 'fake-device-1' })
    t.setHub('hub-b')
    expect(await t.coordinator.sync()).toEqual({ kind: 'registered', deviceId: 'fake-device-2' })
    expect(t.provider.registered).toHaveLength(2)
    expect(t.getMeta('hub-a')?.deviceId).toBe('fake-device-1')
    expect(t.getMeta('hub-b')?.deviceId).toBe('fake-device-2')
    // the state is tagged with the hub it was reached on
    expect(t.states.map((s) => s.hubKey)).toEqual(['hub-a', 'hub-b'])
  })

  it('a hub with no registration reads not-registered until it registers', async () => {
    const t = setup()
    await t.coordinator.sync()
    t.setHub('hub-b')
    t.provider.failNextWith({ ok: false, reason: 'unreachable' })
    await t.coordinator.sync()
    expect(t.getMeta('hub-b')).toBeNull()
    expect(t.states.at(-1)).toEqual({ state: { kind: 'failed', reason: 'unreachable' }, hubKey: 'hub-b' })
    expect(t.getMeta('hub-a')?.deviceId).toBe('fake-device-1')
  })

  it('no hub bound: nothing is registered and nothing is filed under no hub', async () => {
    const t = setup()
    t.setHub(null)
    expect(await t.coordinator.sync()).toEqual({ kind: 'not-registered' })
    expect(t.provider.registered).toHaveLength(0)
    expect(t.states).toEqual([{ state: { kind: 'not-registered' }, hubKey: null }])
  })

  it('a revoke is sent only to the hub that holds the registration', async () => {
    const t = setup()
    t.seedQueue([
      { deviceId: 'dev-a', hubKey: 'hub-a' },
      { deviceId: 'dev-b', hubKey: 'hub-b' },
    ])
    await t.coordinator.sync()
    expect(t.provider.unregistered.map((r) => r.deviceId)).toEqual(['dev-a'])
    expect(t.getQueue()).toEqual([{ deviceId: 'dev-b', hubKey: 'hub-b' }])
    t.setHub('hub-b')
    await t.coordinator.sync()
    expect(t.provider.unregistered.map((r) => r.deviceId)).toEqual(['dev-a', 'dev-b'])
    expect(t.getQueue()).toEqual([])
  })

  it('switching off queues every hub for its own hub and forgets them all', async () => {
    const t = setup()
    await t.coordinator.sync()
    t.setHub('hub-b')
    await t.coordinator.sync()
    t.setEnabled(false)
    await t.coordinator.sync()
    expect(t.getMeta('hub-a')).toBeNull()
    expect(t.getMeta('hub-b')).toBeNull()
    // hub-b was reached now; hub-a's revoke waits for hub-a
    expect(t.provider.unregistered.map((r) => r.deviceId)).toEqual(['fake-device-2'])
    expect(t.getQueue()).toEqual([expect.objectContaining({ deviceId: 'fake-device-1', hubKey: 'hub-a' })])
  })

  describe('a legacy unkeyed meta', () => {
    it('is adopted by the hub that confirms the device id', async () => {
      const t = setup()
      t.seedLegacy(legacyMeta)
      t.provider.ownedDeviceIds.add('old-7')
      expect(await t.coordinator.sync()).toEqual({ kind: 'registered', deviceId: 'old-7' } satisfies RegistrationState)
      expect(t.getMeta('hub-a')?.deviceId).toBe('old-7')
      expect(t.getLegacy()).toBeNull()
      expect(t.provider.registered).toHaveLength(0)
    })

    it('is never attributed to a hub that refuses it: the hub registers itself and the record waits', async () => {
      const t = setup()
      t.setSaved(['hub-a', 'hub-b'])
      t.seedLegacy(legacyMeta)
      await t.coordinator.sync()
      expect(t.getMeta('hub-a')?.deviceId).toBe('fake-device-1')
      expect(t.getLegacy()).toEqual({ ...legacyMeta, refusedBy: ['hub-a'] })
      // the next hub that owns it claims it
      t.setHub('hub-b')
      t.provider.ownedDeviceIds.add('old-7')
      expect(await t.coordinator.sync()).toEqual({ kind: 'registered', deviceId: 'old-7' })
      expect(t.getMeta('hub-b')?.deviceId).toBe('old-7')
      expect(t.getLegacy()).toBeNull()
    })

    it('is dropped once every saved hub refused it', async () => {
      const t = setup()
      t.setSaved(['hub-a', 'hub-b'])
      t.seedLegacy(legacyMeta)
      await t.coordinator.sync()
      t.setHub('hub-b')
      await t.coordinator.sync()
      expect(t.getLegacy()).toBeNull()
      // and it was never revoked at a hub that did not own it
      expect(t.provider.unregistered).toEqual([])
    })

    it('an unreachable hub decides nothing: the record stays unrefused', async () => {
      const t = setup()
      t.seedLegacy(legacyMeta)
      t.provider.failNextWith({ ok: false, reason: 'unreachable' }, ['confirmOwnership'])
      await t.coordinator.sync()
      expect(t.getLegacy()).toEqual(legacyMeta)
    })

    it('a legacy to-revoke entry is revoked only at the hub that owns it', async () => {
      const t = setup()
      t.setSaved(['hub-a', 'hub-b'])
      t.seedQueue([{ deviceId: 'old-9' }])
      await t.coordinator.sync()
      expect(t.provider.unregistered).toEqual([])
      expect(t.getQueue()).toEqual([{ deviceId: 'old-9', refusedBy: ['hub-a'] }])
      t.setHub('hub-b')
      t.provider.ownedDeviceIds.add('old-9')
      await t.coordinator.sync()
      expect(t.provider.unregistered.map((r) => r.deviceId)).toEqual(['old-9'])
      expect(t.getQueue()).toEqual([])
    })
  })
})

