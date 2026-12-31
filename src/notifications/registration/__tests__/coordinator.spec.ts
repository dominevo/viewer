import { describe, expect, it, vi } from 'vitest'
import {
  createRegistrationCoordinator,
  type CoordinatorDeps,
  type RegistrationMeta,
  type KeySlot,
  type RegistrationState,
} from '../coordinator.js'
import { createCallWithdrawal } from '../call-withdrawal.js'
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
  /** Until a spec says which hubs are saved, the bound hub is one of them (it is connected). */
  let savedExplicit = false
  let toRevoke: readonly RevokeEntry[] = []
  /** One key pair per slot, as the native module keeps them: the legacy slot is named 'legacy'. */
  const slots = new Map<string, { current: string | null; staged: string | null }>()
  let counter = 0
  let perHubBinary = true
  const slotName = (slot: KeySlot): string => (slot.kind === 'legacy' ? 'legacy' : slot.hubKey)
  const slotOf = (slot: KeySlot): { current: string | null; staged: string | null } => {
    const name = slotName(slot)
    const found = slots.get(name) ?? { current: null, staged: null }
    slots.set(name, found)
    return found
  }
  /** The current hub's slot, for the single-hub specs. */
  const keys = {
    get current() {
      return slotOf({ kind: 'hub', hubKey: 'hub-a' }).current
    },
    set current(value: string | null) {
      slotOf({ kind: 'hub', hubKey: 'hub-a' }).current = value
    },
    get staged() {
      return slotOf({ kind: 'hub', hubKey: 'hub-a' }).staged
    },
  }
  const written: Array<{ apiEndpoint: string; accessToken?: string; expiresAt?: number; slot: string }> = []
  /** The extension credential each native slot holds: its expiry, as the module would read it back. */
  const credentials = new Map<string, number>()
  let credentialCapable = false
  let clock = 1_800_000_000_000
  const states: Array<{ state: RegistrationState; hubKey: string | null }> = []
  const deps: CoordinatorDeps = {
    resolveProvider: async () => (hidden ? null : provider),
    native: {
      isAvailable: async () => true,
      keySlots: async () => perHubBinary,
      write: async (slot, r) => {
        written.push({ ...r, slot: slotName(slot) })
        if (r.expiresAt !== undefined) credentials.set(slotName(slot), r.expiresAt)
      },
      credentialExpiresAt: async (slot) => (credentialCapable ? (credentials.get(slotName(slot)) ?? null) : undefined),
      clear: async (scope) => {
        if (scope === 'all') {
          slots.clear()
          credentials.clear()
        } else {
          slots.delete(slotName(scope))
          credentials.delete(slotName(scope))
        }
      },
      ensureKey: async (slot, rotate) => {
        const pair = slotOf(slot)
        if (rotate || (pair.staged === null && pair.current === null)) {
          counter += 1
          pair.staged = `fp-${counter}`
        }
        const fp = pair.staged ?? pair.current ?? ''
        return { publicKeyJwk: `jwk-of-${fp}`, keyFingerprint: fp }
      },
      commitKey: async (slot, fp) => {
        const pair = slotOf(slot)
        if (pair.staged !== fp) throw new Error('no staged key')
        pair.current = fp
        pair.staged = null
      },
      currentFingerprint: async (slot) => slotOf(slot).current,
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
    savedHubKeys: async () => (savedExplicit || hub === null ? saved : [...new Set([...saved, hub])]),
    isEnabled: async () => enabled,
    readToken: async () => token,
    appId: 'app.test',
    deviceName: () => 'Test phone',
    now: () => clock,
    onState: (state, hubKey) => states.push({ state, hubKey }),
    onError: vi.fn(),
    ...overrides,
  }
  return {
    provider,
    keys,
    slots,
    written,
    credentials,
    setCredentialCapable: (v: boolean) => (credentialCapable = v),
    advance: (ms: number) => (clock += ms),
    states,
    coordinator: createRegistrationCoordinator(deps),
    /** The app started again: what is stored stays, what one run remembers does not. */
    restart: () => createRegistrationCoordinator(deps),
    setPerHubBinary: (v: boolean) => (perHubBinary = v),
    setEnabled: (v: boolean) => (enabled = v),
    hideProvider: (v: boolean) => (hidden = v),
    setToken: (v: string | null) => (token = v),
    getMeta: (k = 'hub-a') => metas.get(k) ?? null,
    seedMeta: (k: string, m: RegistrationMeta) => {
      metas.set(k, m)
    },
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
      savedExplicit = true
      saved = k
    },
    loseKey: () => {
      keys.current = null
    },
    /** A key from before slots: the one shared key an earlier build made. */
    seedLegacyKey: (fp: string) => {
      slots.set('legacy', { current: fp, staged: null })
    },
  }
}

describe('registration coordinator', () => {
  it('runs afterRegistered once per registered pass for the bound hub, never on a failed one', async () => {
    const afterRegistered = vi.fn(async () => undefined)
    const t = setup({ afterRegistered })
    await t.coordinator.sync()
    expect(afterRegistered).toHaveBeenCalledTimes(1)
    expect(afterRegistered).toHaveBeenCalledWith('hub-a')
    await t.coordinator.sync()
    expect(afterRegistered).toHaveBeenCalledTimes(2)
    const off = vi.fn(async () => undefined)
    const t2 = setup({ afterRegistered: off, isEnabled: async () => false })
    await t2.coordinator.sync()
    expect(off).not.toHaveBeenCalled()
  })

  it('an afterRegistered that throws is reported and the state stays registered', async () => {
    const onError = vi.fn()
    const t = setup({
      afterRegistered: async () => {
        throw new Error('boom')
      },
      onError,
    })
    expect((await t.coordinator.sync()).kind).toBe('registered')
    expect(onError).toHaveBeenCalledWith('after-registered refresh failed', expect.any(Error))
  })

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
      relayBaseUrl: 'https://relay.fake.test',
      relayDeviceId: 'fake-relay-1',
      appAttestKeyId: 'fake-attest-1',
      credentialAskedAt: 1_800_000_000_000,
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

  it('a failed provider.register is reported through onError with the reason', async () => {
    const onError = vi.fn()
    const t = setup({ onError })
    t.provider.failNextWith({ ok: false, reason: 'unreachable' })
    expect(await t.coordinator.sync()).toEqual({ kind: 'failed', reason: 'unreachable' })
    expect(onError).toHaveBeenCalledWith('push registration failed', 'unreachable')
    expect(onError.mock.calls.filter(([m]) => m === 'push registration failed')).toHaveLength(1)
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
        keySlots: async () => true,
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
        keySlots: noop,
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


describe('one push key per hub (planning#1118)', () => {
  const metaWith = (deviceId: string, keyFingerprint: string): RegistrationMeta => ({
    deviceId,
    apnsToken: 'apns-1',
    keyFingerprint,
  })

  it('each hub gets its own key slot, and rotating one leaves the other', async () => {
    const t = setup()
    await t.coordinator.sync()
    t.setHub('hub-b')
    await t.coordinator.sync()
    expect([...t.slots.keys()].sort()).toEqual(['hub-a', 'hub-b'])
    const before = t.slots.get('hub-b')?.current
    expect(t.slots.get('hub-a')?.current).not.toBe(before)
    // hub-a's key is lost: only hub-a rotates, into its own slot
    t.setHub('hub-a')
    t.loseKey()
    await t.coordinator.sync()
    expect(t.slots.get('hub-b')?.current).toBe(before)
    expect(t.slots.get('hub-a')?.current).not.toBe(before)
  })

  it('a registration is written into the slot of the hub it came from', async () => {
    const t = setup()
    t.setCredentialCapable(true)
    let host = 'a'
    const register = t.provider.register.bind(t.provider)
    t.provider.register = async (request) => {
      const result = await register(request)
      return result.ok
        ? {
            ...result,
            registration: {
              ...result.registration,
              extensionCredential: { apiBaseUrl: `https://${host}.example`, token: `tok-${host}`, expiresAt: 1_900_000_000_000 },
            },
          }
        : result
    }
    await t.coordinator.sync()
    t.setHub('hub-b')
    host = 'b'
    await t.coordinator.sync()
    expect(t.written).toEqual([
      { apiEndpoint: 'https://a.example', accessToken: 'tok-a', expiresAt: 1_900_000_000_000, slot: 'hub-a' },
      { apiEndpoint: 'https://b.example', accessToken: 'tok-b', expiresAt: 1_900_000_000_000, slot: 'hub-b' },
    ])
  })

  it('the confirmed hub keeps the legacy key and does not register again; another hub gets its own', async () => {
    const t = setup()
    t.seedLegacyKey('fp-legacy')
    t.seedMeta('hub-a', metaWith('dev-a', 'fp-legacy'))
    t.seedMeta('hub-b', metaWith('dev-b', 'fp-legacy'))
    expect(await t.coordinator.sync()).toEqual({ kind: 'registered', deviceId: 'dev-a' })
    expect(t.provider.registered).toHaveLength(0)
    expect(t.getMeta('hub-a')?.keySlot).toBe('legacy')
    expect(t.slots.get('legacy')?.current).toBe('fp-legacy')
    // hub-b shared that key: it now leaves it, rotating into a slot of its own
    t.setHub('hub-b')
    expect(await t.coordinator.sync()).toEqual({ kind: 'registered', deviceId: 'dev-b' })
    expect(t.provider.keyRotations.map((r) => r.keyFingerprint)).toEqual([t.slots.get('hub-b')?.current])
    expect(t.slots.get('hub-b')?.current).not.toBe('fp-legacy')
    expect(t.getMeta('hub-b')?.keySlot).toBeUndefined()
    expect(t.slots.get('legacy')?.current).toBe('fp-legacy')
    // and hub-a is still on the legacy key
    t.setHub('hub-a')
    await t.coordinator.sync()
    expect(t.provider.keyRotations).toHaveLength(1)
  })

  it('the switch off clears every slot, the legacy one included', async () => {
    const t = setup()
    t.seedLegacyKey('fp-legacy')
    await t.coordinator.sync()
    t.setEnabled(false)
    await t.coordinator.sync()
    expect(t.slots.size).toBe(0)
  })
})

describe('a binary without key slots keeps the one shared key (planning#1118)', () => {
  it('two hubs share the one key: no rotation, no per-hub claim, no slot marker in the meta', async () => {
    const t = setup()
    t.setPerHubBinary(false)
    await t.coordinator.sync()
    t.setHub('hub-b')
    await t.coordinator.sync()
    t.setHub('hub-a')
    await t.coordinator.sync()
    t.setHub('hub-b')
    await t.coordinator.sync()
    expect([...t.slots.keys()]).toEqual(['legacy'])
    expect(t.provider.keyRotations).toHaveLength(0)
    expect(t.provider.registered.map((r) => r.keyFingerprint)).toEqual(['fp-1', 'fp-1'])
    expect(t.getMeta('hub-a')?.keySlot).toBeUndefined()
    expect(t.getMeta('hub-b')?.keySlot).toBeUndefined()
  })

  it('an unclaimed legacy key is not claimed by a hub', async () => {
    const t = setup()
    t.setPerHubBinary(false)
    t.seedLegacyKey('fp-legacy')
    t.seedMeta('hub-a', { deviceId: 'dev-a', apnsToken: 'apns-1', keyFingerprint: 'fp-legacy' })
    await t.coordinator.sync()
    expect(t.getMeta('hub-a')?.keySlot).toBeUndefined()
  })

  it('a sync still running when its hub is removed writes no meta, no slot and no registration for it', async () => {
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const t = setup()
    const register = t.provider.register.bind(t.provider)
    let asked = false
    t.provider.register = async (request) => {
      asked = true
      await gate
      return register(request)
    }
    const pending = t.coordinator.sync()
    await vi.waitFor(() => expect(asked).toBe(true))
    // the operator removes the hub while the registration is in flight
    t.setSaved([])
    release()
    await pending
    expect(t.getMeta('hub-a')).toBeNull()
    expect(t.slots.get('hub-a')?.current ?? null).toBeNull()
    expect(t.written).toEqual([])
    // what the hub made is queued for revoke, not forgotten
    expect(t.getQueue().map((e) => [e.deviceId, e.hubKey])).toEqual([['fake-device-1', 'hub-a']])
  })
})

describe('registration coordinator: the walkie tokens (planning#1305)', () => {
  const WATCH = { voipToken: 'wv-1', publicKeyJwk: '{"kty":"EC"}', keyFingerprint: 'fp-w' }

  it('hands the watch registration to the provider and remembers it', async () => {
    const t = setup({ readWalkieTokens: async () => ({ watch: WATCH }) })
    await t.coordinator.sync()
    expect(t.provider.walkieTokens.map((c) => c.tokens)).toEqual([{ watch: WATCH }])
    expect(t.getMeta()).toMatchObject({ watchVoipToken: 'wv-1', watchKeyFingerprint: 'fp-w' })
  })

  it('sends once, then only a change', async () => {
    const t = setup({ readWalkieTokens: async () => ({ watch: WATCH }) })
    await t.coordinator.sync()
    await t.coordinator.sync()
    expect(t.provider.walkieTokens).toHaveLength(1)
  })

  it('a channel token an earlier build left behind is cleared by one more send, and then forgotten', async () => {
    const t = setup({ readWalkieTokens: async () => ({ watch: null }) })
    await t.coordinator.sync()
    const before = t.provider.walkieTokens.length
    const meta = t.getMeta()
    if (meta === null) throw new Error('no meta after a sync')
    t.seedMeta('hub-a', { ...meta, pttToken: 'ptt-old' })
    await t.coordinator.sync()
    expect(t.provider.walkieTokens).toHaveLength(before + 1)
    expect(t.getMeta()?.pttToken).toBeUndefined()
    await t.coordinator.sync()
    expect(t.provider.walkieTokens).toHaveLength(before + 1)
  })

  it('a watch that rotated its wake key is re-sent', async () => {
    let watch = WATCH
    const t = setup({ readWalkieTokens: async () => ({ watch }) })
    await t.coordinator.sync()
    watch = { ...WATCH, keyFingerprint: 'fp-w2' }
    await t.coordinator.sync()
    expect(t.provider.walkieTokens.map((c) => c.tokens.watch?.keyFingerprint)).toEqual(['fp-w', 'fp-w2'])
  })

  it('a failed hand-over never fails the registration and is retried', async () => {
    const onError = vi.fn()
    const t = setup({ readWalkieTokens: async () => ({ watch: WATCH }), onError })
    t.provider.failNextWith({ ok: false, reason: 'unreachable' }, ['setWalkieTokens'])
    expect((await t.coordinator.sync()).kind).toBe('registered')
    expect(t.getMeta()?.watchVoipToken).toBeUndefined()
    expect(onError).toHaveBeenCalledWith('walkie tokens could not be registered', 'unreachable')
    t.provider.failNextWith(null)
    await t.coordinator.sync()
    expect(t.getMeta()?.watchVoipToken).toBe('wv-1')
  })

  it('a watch token the relay dropped asks the host for the watch registration again', async () => {
    const gone: string[] = []
    const t = setup({ readWalkieTokens: async () => ({ watch: WATCH }), onWalkieTokenGone: async (kind: string) => void gone.push(kind) })
    t.provider.failNextWith({ ok: false, reason: 'rejected', goneToken: 'watch-voip' }, ['setWalkieTokens'])
    await t.coordinator.sync()
    expect(gone).toEqual(['watch-voip'])
    expect(t.getMeta()?.watchVoipToken).toBeUndefined()
  })

  it('a build without the walkie never touches it', async () => {
    const t = setup()
    await t.coordinator.sync()
    expect(t.provider.walkieTokens).toEqual([])
  })
})

describe('registration coordinator: the call token (planning#972)', () => {
  const REF = { deviceId: 'fake-device-1', relayDeviceId: 'fake-relay-1', appAttestKeyId: 'fake-attest-1' }

  it('hands the call token to the provider (relay and hub) and remembers it with the hub id', async () => {
    const t = setup({ readCallToken: async () => 'voip-1' })
    expect((await t.coordinator.sync()).kind).toBe('registered')
    expect(t.provider.callTokens).toEqual([{ ref: REF, voipToken: 'voip-1' }])
    expect(t.getMeta()?.voipToken).toBe('voip-1')
    expect(t.getMeta()?.hubId).toBe('fake-hub')
  })

  it('asks again only when the token changed: a rotated token follows, an unchanged one is not re-sent', async () => {
    let voip: string | null = 'voip-1'
    const t = setup({ readCallToken: async () => voip })
    await t.coordinator.sync()
    await t.coordinator.sync()
    expect(t.provider.callTokens).toHaveLength(1)
    voip = 'voip-2'
    await t.coordinator.sync()
    expect(t.provider.callTokens.map((c) => c.voipToken)).toEqual(['voip-1', 'voip-2'])
    expect(t.getMeta()?.voipToken).toBe('voip-2')
  })

  it('withdraws a token the system took away (null), and forgets it only once the provider took the withdrawal', async () => {
    let voip: string | null = 'voip-1'
    const t = setup({ readCallToken: async () => voip })
    await t.coordinator.sync()
    voip = null
    t.provider.failNextWith({ ok: false, reason: 'unreachable' }, ['setCallToken'])
    await t.coordinator.sync()
    expect(t.getMeta()?.voipToken).toBe('voip-1')
    t.provider.failNextWith(null)
    await t.coordinator.sync()
    expect(t.provider.callTokens.at(-1)).toEqual({ ref: REF, voipToken: null })
    expect(t.getMeta()?.voipToken).toBeUndefined()
  })

  it('a call token that fails never fails the registration, and is retried on the next sync', async () => {
    const onError = vi.fn()
    const t = setup({ readCallToken: async () => 'voip-1', onError })
    t.provider.failNextWith({ ok: false, reason: 'unreachable' }, ['setCallToken'])
    expect(await t.coordinator.sync()).toEqual({ kind: 'registered', deviceId: 'fake-device-1' })
    expect(t.getMeta()?.voipToken).toBeUndefined()
    expect(onError).toHaveBeenCalledWith('call token could not be registered', 'unreachable')
    t.provider.failNextWith(null)
    await t.coordinator.sync()
    expect(t.getMeta()?.voipToken).toBe('voip-1')
  })

  it('a build without a call token never touches it', async () => {
    const t = setup()
    await t.coordinator.sync()
    expect(t.provider.callTokens).toHaveLength(0)
  })

  it('registers again once per native version change, and records the version it told the hub', async () => {
    let version = '0.1.82'
    const t = setup({ appVersion: () => version })
    await t.coordinator.sync()
    expect(t.getMeta()?.appVersion).toBe('0.1.82')
    await t.coordinator.sync()
    expect(t.provider.registered).toHaveLength(1)
    version = '0.1.83'
    expect((await t.coordinator.sync()).kind).toBe('registered')
    expect(t.provider.registered).toHaveLength(2)
    expect(t.getMeta()?.appVersion).toBe('0.1.83')
    await t.coordinator.sync()
    expect(t.provider.registered).toHaveLength(2)
  })

  it('logs the version decision: current when equal, register when it differs', async () => {
    let version = '0.1.82'
    const onInfo = vi.fn()
    const t = setup({ appVersion: () => version, onInfo })
    await t.coordinator.sync()
    await t.coordinator.sync()
    expect(onInfo).toHaveBeenCalledWith('registration pass: version current', 'stored 0.1.82, running 0.1.82')
    version = '0.1.83'
    await t.coordinator.sync()
    expect(onInfo).toHaveBeenCalledWith('registration pass: register', 'app version differs, stored 0.1.82, running 0.1.83')
  })

  it('a registration kept from before the version was recorded registers once more', async () => {
    const t = setup({ appVersion: () => '0.1.83' })
    await t.coordinator.sync()
    const { appVersion: _v, ...old } = t.getMeta() ?? { deviceId: '', apnsToken: '', keyFingerprint: '' }
    t.seedMeta('hub-a', old)
    await t.coordinator.sync()
    expect(t.provider.registered).toHaveLength(2)
  })
})

describe('hub extension credential (planning#1285)', () => {
  const DAY = 24 * 60 * 60 * 1000
  const NOW = 1_800_000_000_000
  const credentialSetup = (overrides: Partial<CoordinatorDeps> = {}) => {
    const t = setup(overrides)
    t.setCredentialCapable(true)
    return t
  }
  const minted = (days: number) => ({ apiBaseUrl: 'https://hub.example', token: 'ext-tok', expiresAt: NOW + days * DAY })

  it('a registration that minted one writes it into that hub slot: endpoint, token, expiry', async () => {
    const t = credentialSetup()
    t.provider.mintedCredential = minted(30)
    await t.coordinator.sync()
    expect(t.written).toEqual([{ apiEndpoint: 'https://hub.example', accessToken: 'ext-tok', expiresAt: NOW + 30 * DAY, slot: 'hub-a' }])
  })

  it('a registration that minted none writes nothing: the stored credential is kept', async () => {
    const t = credentialSetup()
    t.credentials.set('hub-a', NOW + 29 * DAY)
    t.seedMeta('hub-a', { deviceId: 'dev-a', apnsToken: 'apns-1', keyFingerprint: 'fp-1', credentialAskedAt: NOW, extensionBase: 'https://hub.example' })
    t.provider.mintedCredential = null
    await t.coordinator.sync()
    expect(t.written).toEqual([])
    expect(t.credentials.get('hub-a')).toBe(NOW + 29 * DAY)
  })

  describe('the base the slot was written with (planning#1285)', () => {
    const seed = (extensionBase?: string) => {
      const t = credentialSetup()
      t.credentials.set('hub-a', NOW + 29 * DAY)
      t.seedMeta('hub-a', { deviceId: 'dev-a', apnsToken: 'apns-1', keyFingerprint: 'fp-1', credentialAskedAt: NOW - 2 * 60 * 60 * 1000, ...(extensionBase === undefined ? {} : { extensionBase }) })
      return t
    }
    it.each([[undefined], ['http://192.0.2.9:4480']])('a fresh credential with base %s is asked for again, and the new base is recorded', async (base) => {
      const t = seed(base)
      t.provider.mintedCredential = minted(30)
      await t.coordinator.sync()
      expect(t.provider.registered).toHaveLength(1)
      expect(t.provider.registered[0]).toMatchObject({ extensionCredential: 'missing' })
      expect(t.getMeta()).toMatchObject({ extensionBase: 'https://hub.example' })
    })
    it('a fresh credential with an https base is left alone', async () => {
      const t = seed('https://hub.example')
      await t.coordinator.sync()
      expect(t.provider.registered).toHaveLength(0)
    })
    it('a hub that still has no https base is asked again only after a day', async () => {
      const t = seed('http://192.0.2.9:4480')
      t.provider.mintedCredential = null
      await t.coordinator.sync()
      t.advance(2 * 60 * 60 * 1000)
      await t.coordinator.sync()
      expect(t.provider.registered).toHaveLength(1)
      t.advance(DAY)
      await t.coordinator.sync()
      expect(t.provider.registered).toHaveLength(2)
    })
  })

  it('an install with no credential in its slot registers again, once, and logs why', async () => {
    const onInfo = vi.fn()
    const t = credentialSetup({ onInfo })
    await t.coordinator.sync() // first registration; the hub (an old one) minted nothing
    t.advance(2 * DAY)
    t.provider.mintedCredential = minted(30)
    await t.coordinator.sync()
    expect(t.provider.registered).toHaveLength(2)
    expect(onInfo).toHaveBeenCalledWith('registration pass: register', 'no extension credential in the slot')
    await t.coordinator.sync() // now it holds one: nothing more is asked
    expect(t.provider.registered).toHaveLength(2)
  })

  it('a hub that never answers a credential is asked at most once a day, not on every foreground', async () => {
    const t = credentialSetup()
    await t.coordinator.sync()
    await t.coordinator.sync()
    await t.coordinator.sync()
    expect(t.provider.registered).toHaveLength(1)
    t.advance(DAY + 1)
    await t.coordinator.sync()
    expect(t.provider.registered).toHaveLength(2)
  })

  it('a credential within 15 days of its end registers again; one with more left does not', async () => {
    const t = credentialSetup()
    t.provider.mintedCredential = minted(30)
    await t.coordinator.sync()
    t.advance(14 * DAY) // 16 days left
    await t.coordinator.sync()
    expect(t.provider.registered).toHaveLength(1)
    t.advance(2 * DAY) // 14 days left
    t.provider.mintedCredential = { ...minted(30), token: 'ext-tok-2', expiresAt: NOW + 46 * DAY }
    await t.coordinator.sync()
    expect(t.provider.registered).toHaveLength(2)
    expect(t.written.at(-1)).toMatchObject({ accessToken: 'ext-tok-2', expiresAt: NOW + 46 * DAY })
  })

  it('a slot an extension emptied (the hub refused the credential) is asked for again', async () => {
    const t = credentialSetup()
    t.provider.mintedCredential = minted(30)
    await t.coordinator.sync()
    t.credentials.delete('hub-a') // what the extension does on revoked / expired
    t.advance(DAY + 1)
    await t.coordinator.sync()
    expect(t.provider.registered).toHaveLength(2)
  })

  describe('another person signed in to the hub', () => {
    it('a new credential is asked for at once, not a day later, and the rest of the registration stays', async () => {
      const t = credentialSetup()
      t.provider.mintedCredential = minted(30)
      await t.coordinator.sync()
      const before = t.getMeta()
      await t.coordinator.personChanged('hub-a')
      t.credentials.delete('hub-a') // what the native purge does
      expect(t.getMeta()).toEqual({ ...before, credentialAskedAt: undefined })
      t.advance(1000)
      await t.coordinator.sync()
      expect(t.provider.registered.map((r) => r.extensionCredential)).toEqual(['missing', 'missing'])
      expect(t.credentials.has('hub-a')).toBe(true)
    })

    it('a pass still running for the person before stores no credential, and the next one asks again', async () => {
      const t = credentialSetup()
      t.provider.mintedCredential = minted(30)
      const register = t.provider.register.bind(t.provider)
      t.provider.register = async (input) => {
        const answer = await register(input)
        await t.coordinator.personChanged('hub-a')
        return answer
      }
      await t.coordinator.sync()
      expect(t.written).toEqual([])
      expect(t.credentials.has('hub-a')).toBe(false)
      t.provider.register = register
      await t.coordinator.sync()
      expect(t.written).toHaveLength(1)
    })

    /** The change lands while an earlier step of the pass is awaited, before anything is registered. */
    it.each(['provider', 'token', 'legacy', 'drain'] as const)('while a pass awaits its %s: that pass stores nothing, and the next one asks at once', async (step) => {
      let change: (() => Promise<void>) | null = null
      const landing = async (at: string): Promise<void> => {
        if (at !== step || change === null) return
        const land = change
        change = null
        await land()
      }
      const provider = new FakeRegistrationProvider()
      const t = credentialSetup({
        resolveProvider: async () => {
          await landing('provider')
          return provider
        },
        readToken: async () => {
          await landing('token')
          return 'apns-1'
        },
      })
      provider.mintedCredential = minted(30)
      const confirm = provider.confirmOwnership.bind(provider)
      provider.confirmOwnership = async (...args) => {
        await landing('legacy')
        return confirm(...args)
      }
      const unregister = provider.unregister.bind(provider)
      provider.unregister = async (...args) => {
        await landing('drain')
        return unregister(...args)
      }
      if (step === 'legacy') t.seedLegacy({ deviceId: 'old', apnsToken: 'apns-1', keyFingerprint: 'fp-old' })
      if (step === 'drain') t.seedQueue([{ deviceId: 'gone', hubKey: 'hub-a' }])
      change = async () => {
        await t.coordinator.personChanged('hub-a')
        t.credentials.delete('hub-a')
      }
      await t.coordinator.sync()
      expect(change).toBeNull()
      expect(t.written).toEqual([])
      await t.coordinator.sync()
      expect(t.written).toHaveLength(1)
    })

    it('a pass asked for after the change does not share the one still running for the person before', async () => {
      const t = credentialSetup()
      t.provider.mintedCredential = minted(30)
      const register = t.provider.register.bind(t.provider)
      let next: Promise<RegistrationState> | null = null
      t.provider.register = async (input) => {
        const answer = await register(input)
        if (next === null) {
          await t.coordinator.personChanged('hub-a')
          next = t.coordinator.sync()
        }
        return answer
      }
      await t.coordinator.sync()
      await next
      expect(t.written).toHaveLength(1)
      expect(t.credentials.has('hub-a')).toBe(true)
    })

    it('leaves another hub, and a hub with no registration, as they are', async () => {
      const t = credentialSetup()
      t.provider.mintedCredential = minted(30)
      await t.coordinator.sync()
      const before = t.getMeta()
      await t.coordinator.personChanged('hub-b')
      expect(t.getMeta()).toEqual(before)
      expect(t.getMeta('hub-b')).toBeNull()
    })
  })

  it('a binary that cannot hold one never gets the token and is never asked about it', async () => {
    const onInfo = vi.fn()
    const t = credentialSetup({ onInfo })
    t.setCredentialCapable(false)
    t.provider.mintedCredential = minted(30)
    await t.coordinator.sync()
    expect(t.written).toEqual([])
    expect(onInfo).toHaveBeenCalledWith('extension credential not stored', 'binary cannot hold one')
    t.advance(3 * DAY)
    await t.coordinator.sync()
    expect(t.provider.registered).toHaveLength(1)
  })

  it('the token never reaches a log line', async () => {
    const onInfo = vi.fn()
    const t = credentialSetup({ onInfo })
    t.provider.mintedCredential = minted(30)
    await t.coordinator.sync()
    expect(JSON.stringify(onInfo.mock.calls)).not.toContain('ext-tok')
  })

  it('switching notifications off clears every slot, credentials included', async () => {
    const t = credentialSetup()
    t.provider.mintedCredential = minted(30)
    await t.coordinator.sync()
    expect(t.credentials.size).toBe(1)
    t.setEnabled(false)
    await t.coordinator.sync()
    expect(t.credentials.size).toBe(0)
  })

  describe('asking the hub to mint (extensionCredential: missing)', () => {
    const REVOKED = -1
    const askedFor = (t: ReturnType<typeof setup>) => t.provider.registered.map((r) => r.extensionCredential)

    it('is sent for an empty slot, including the very first registration', async () => {
      const t = credentialSetup()
      await t.coordinator.sync()
      expect(askedFor(t)).toEqual(['missing'])
    })

    it('is sent for a slot an extension saw expired or rotated (past expiry), not for a live one', async () => {
      const t = credentialSetup()
      t.provider.mintedCredential = minted(30)
      await t.coordinator.sync()
      t.credentials.set('hub-a', 1) // rotated: marked expired
      t.advance(DAY + 1)
      await t.coordinator.sync()
      expect(askedFor(t)).toEqual(['missing', 'missing'])
      t.credentials.set('hub-a', NOW + 5 * DAY) // expiring but alive: the hub mints on its own at half life
      t.advance(DAY + 1)
      await t.coordinator.sync()
      expect(askedFor(t)).toEqual(['missing', 'missing', undefined])
    })

    it('is NEVER sent after a revoke, but the phone still registers again (throttled)', async () => {
      const onInfo = vi.fn()
      const t = credentialSetup({ onInfo })
      await t.coordinator.sync()
      t.credentials.set('hub-a', REVOKED)
      t.advance(1000)
      await t.coordinator.sync()
      expect(t.provider.registered).toHaveLength(1) // throttled like a missing credential
      t.advance(DAY + 1)
      await t.coordinator.sync()
      expect(askedFor(t)).toEqual(['missing', undefined])
      expect(onInfo).toHaveBeenCalledWith('registration pass: register', 'no extension credential in the slot')
    })

    it('a fresh credential replaces the revoked state', async () => {
      const t = credentialSetup()
      await t.coordinator.sync()
      t.credentials.set('hub-a', REVOKED)
      t.advance(DAY + 1)
      t.provider.mintedCredential = minted(30)
      await t.coordinator.sync()
      expect(t.credentials.get('hub-a')).toBe(NOW + 30 * DAY)
    })

    it('a binary that cannot hold a credential is never asked to mint', async () => {
      const t = setup()
      await t.coordinator.sync()
      expect(askedFor(t)).toEqual([undefined])
    })
  })
})

describe('registration coordinator: the widget push token (planning#1443)', () => {
  const REF = { deviceId: 'fake-device-1', relayDeviceId: 'fake-relay-1', appAttestKeyId: 'fake-attest-1' }

  it('gives the token to the relay, then the flag to the hub, and remembers each once taken', async () => {
    const t = setup({ readWidgetToken: async () => 'wt-1' })
    expect((await t.coordinator.sync()).kind).toBe('registered')
    expect(t.provider.widgetTokens).toEqual([{ ref: REF, widgetToken: 'wt-1' }])
    expect(t.provider.widgetFlags).toEqual([{ ref: REF, enabled: true }])
    expect(t.getMeta()?.widgetToken).toBe('wt-1')
    expect(t.getMeta()?.widgetPush).toBe(true)
  })

  it('does not tell the hub when the relay refused, and retries both on the next sync', async () => {
    const t = setup({ readWidgetToken: async () => 'wt-1' })
    t.provider.failNextWith({ ok: false, reason: 'unreachable' }, ['setWidgetToken'])
    expect((await t.coordinator.sync()).kind).toBe('registered')
    expect(t.provider.widgetFlags).toHaveLength(0)
    expect(t.getMeta()?.widgetToken).toBeUndefined()
    t.provider.failNextWith(null)
    await t.coordinator.sync()
    expect(t.getMeta()?.widgetPush).toBe(true)
  })

  it('a hub that refused the flag keeps the relay token, and only the hub call is retried', async () => {
    const t = setup({ readWidgetToken: async () => 'wt-1' })
    t.provider.failNextWith({ ok: false, reason: 'unreachable' }, ['setWidgetPush'])
    await t.coordinator.sync()
    expect(t.getMeta()?.widgetToken).toBe('wt-1')
    expect(t.getMeta()?.widgetPush).toBeUndefined()
    t.provider.failNextWith(null)
    await t.coordinator.sync()
    expect(t.provider.widgetTokens).toHaveLength(1)
    expect(t.provider.widgetFlags).toHaveLength(2)
    expect(t.getMeta()?.widgetPush).toBe(true)
  })

  it('a hub whose types have no flag yet is not an error, and never remembers one it did not send', async () => {
    const onError = vi.fn()
    const t = setup({ readWidgetToken: async () => 'wt-1', onError })
    t.provider.failNextWith({ ok: false, reason: 'unsupported' }, ['setWidgetPush'])
    await t.coordinator.sync()
    expect(onError).not.toHaveBeenCalled()
    expect(t.getMeta()?.widgetToken).toBe('wt-1')
    expect(t.getMeta()?.widgetPush).toBeUndefined()
  })

  it('an unchanged token is not sent again; a rotated one reaches the relay and repeats the flag the hub may have cleared', async () => {
    let widget: string | null = 'wt-1'
    const t = setup({ readWidgetToken: async () => widget })
    await t.coordinator.sync()
    await t.coordinator.sync()
    expect(t.provider.widgetTokens).toHaveLength(1)
    widget = 'wt-2'
    await t.coordinator.sync()
    expect(t.provider.widgetTokens.map((c) => c.widgetToken)).toEqual(['wt-1', 'wt-2'])
    expect(t.provider.widgetFlags).toEqual([{ ref: REF, enabled: true }, { ref: REF, enabled: true }])
    expect(t.getMeta()?.widgetToken).toBe('wt-2')
    expect(t.getMeta()?.widgetPush).toBe(true)
  })

  it('a rotated token whose flag the hub did not take is told again on the next sync', async () => {
    let widget: string | null = 'wt-1'
    const t = setup({ readWidgetToken: async () => widget })
    await t.coordinator.sync()
    widget = 'wt-2'
    t.provider.failNextWith({ ok: false, reason: 'unreachable' }, ['setWidgetPush'])
    await t.coordinator.sync()
    expect(t.getMeta()?.widgetPush).toBeUndefined()
    t.provider.failNextWith(null)
    await t.coordinator.sync()
    expect(t.provider.widgetTokens).toHaveLength(2)
    expect(t.getMeta()?.widgetPush).toBe(true)
  })

  it('withdraws at the relay, then clears the flag at the hub, when no widget is left', async () => {
    let widget: string | null = 'wt-1'
    const t = setup({ readWidgetToken: async () => widget })
    await t.coordinator.sync()
    widget = null
    await t.coordinator.sync()
    expect(t.provider.widgetTokens.at(-1)).toEqual({ ref: REF, widgetToken: null })
    expect(t.provider.widgetFlags.at(-1)).toEqual({ ref: REF, enabled: false })
    expect(t.getMeta()?.widgetToken).toBeUndefined()
    expect(t.getMeta()?.widgetPush).toBeUndefined()
  })

  it('a build or system without a widget token never touches the relay or the hub', async () => {
    const t = setup({ readWidgetToken: async () => null })
    await t.coordinator.sync()
    expect(t.provider.widgetTokens).toHaveLength(0)
    expect(t.provider.widgetFlags).toHaveLength(0)
    const none = setup()
    await none.coordinator.sync()
    expect(none.provider.widgetTokens).toHaveLength(0)
  })

  it('a token that cannot be read keeps what is held: no relay call, no hub call, no withdrawal', async () => {
    let mode: 'token' | 'unreadable' = 'token'
    const onError = vi.fn()
    const t = setup({
      readWidgetToken: async () => {
        if (mode === 'unreadable') throw new Error('unreadable')
        return 'wt-1'
      },
      onError,
    })
    await t.coordinator.sync()
    const tokens = t.provider.widgetTokens.length
    const flags = t.provider.widgetFlags.length
    mode = 'unreadable'
    await t.coordinator.sync()
    expect(t.provider.widgetTokens).toHaveLength(tokens)
    expect(t.provider.widgetFlags).toHaveLength(flags)
    expect(t.getMeta()?.widgetToken).toBe('wt-1')
    expect(t.getMeta()?.widgetPush).toBe(true)
    expect(onError).toHaveBeenCalledWith('widget token could not be read', expect.any(Error))
  })

  it('a binary that cannot say (undefined) does nothing, and does not withdraw what is held', async () => {
    let answer: string | null | undefined = 'wt-1'
    const t = setup({ readWidgetToken: async () => answer })
    await t.coordinator.sync()
    answer = undefined
    await t.coordinator.sync()
    expect(t.provider.widgetTokens).toHaveLength(1)
    expect(t.provider.widgetFlags).toHaveLength(1)
    expect(t.getMeta()?.widgetToken).toBe('wt-1')
  })

  it('says a hub that cannot take the flag once per run, and still retries it every sync', async () => {
    const onInfo = vi.fn()
    const t = setup({ readWidgetToken: async () => 'wt-1', onInfo })
    t.provider.failNextWith({ ok: false, reason: 'unsupported' }, ['setWidgetPush'])
    await t.coordinator.sync()
    await t.coordinator.sync()
    await t.coordinator.sync()
    expect(t.provider.widgetFlags).toHaveLength(3)
    expect(onInfo.mock.calls.filter(([message]) => message === 'widget push flag not sent')).toHaveLength(1)
  })
})

describe('registration coordinator: the live protocol of this phone (planning#1368)', () => {
  const REF = { deviceId: 'fake-device-1', relayDeviceId: 'fake-relay-1', appAttestKeyId: 'fake-attest-1' }
  const choosing = (first: 'hub' | 'webrtc') => {
    let choice = first
    const t = setup({ readLiveProtocol: async () => choice })
    return { ...t, choose: (next: 'hub' | 'webrtc') => (choice = next), told: () => t.provider.liveProtocols.map((call) => call.liveProtocol) }
  }

  it('tells the hub once, and not again on the next passes', async () => {
    const t = choosing('hub')
    expect((await t.coordinator.sync()).kind).toBe('registered')
    await t.coordinator.sync()
    await t.coordinator.sync()
    expect(t.provider.liveProtocols).toEqual([{ ref: REF, liveProtocol: 'hub' }])
    expect(t.getMeta()?.liveProtocol).toBe('hub')
  })

  it('says nothing for the choice that a hub assumes, until the person takes the other one back', async () => {
    const t = choosing('webrtc')
    await t.coordinator.sync()
    expect(t.told()).toEqual([])
    t.choose('hub')
    await t.coordinator.sync(true)
    t.choose('webrtc')
    await t.coordinator.sync(true)
    await t.coordinator.sync()
    expect(t.told()).toEqual(['hub', 'webrtc'])
    expect(t.getMeta()?.liveProtocol).toBe('webrtc')
  })

  it('tells it again after a new registration, which the hub begins from nothing', async () => {
    let version = '1.0.0'
    const t = setup({ readLiveProtocol: async () => 'hub', appVersion: () => version })
    await t.coordinator.sync()
    version = '1.1.0'
    await t.coordinator.sync()
    await t.coordinator.sync()
    expect(t.provider.liveProtocols).toHaveLength(2)
  })

  it('tries again on the next pass when the hub did not take it, and stays registered', async () => {
    const t = choosing('hub')
    t.provider.failNextWith({ ok: false, reason: 'unreachable' }, ['setLiveProtocol'])
    expect((await t.coordinator.sync()).kind).toBe('registered')
    expect(t.getMeta()?.liveProtocol).toBeUndefined()
    t.provider.failNextWith(null)
    await t.coordinator.sync()
    expect(t.told()).toEqual(['hub', 'hub'])
    expect(t.getMeta()?.liveProtocol).toBe('hub')
  })

  it('a hub that answers without the choice has not taken it: it is said once more in each run of the app', async () => {
    const t = choosing('hub')
    t.provider.echoesLiveProtocol = false
    await t.coordinator.sync()
    await t.coordinator.sync()
    await t.coordinator.sync(true)
    expect(t.told()).toEqual(['hub'])
    expect(t.getMeta()?.liveProtocol).toBeUndefined()

    const again = t.restart()
    await again.sync()
    await again.sync()
    expect(t.told()).toEqual(['hub', 'hub'])

    // The hub is updated: the next run is answered with the choice, and it is not said again.
    t.provider.echoesLiveProtocol = true
    await t.restart().sync()
    await t.restart().sync()
    expect(t.told()).toEqual(['hub', 'hub', 'hub'])
    expect(t.getMeta()?.liveProtocol).toBe('hub')
  })

  it('a person back on WebRTC says so, although no hub ever answered the other choice', async () => {
    const t = choosing('hub')
    t.provider.echoesLiveProtocol = false
    await t.coordinator.sync()
    t.choose('webrtc')
    await t.coordinator.sync(true)
    await t.coordinator.sync()
    expect(t.told()).toEqual(['hub', 'webrtc'])
    await t.restart().sync()
    expect(t.told()).toEqual(['hub', 'webrtc', 'webrtc'])
    t.provider.echoesLiveProtocol = true
    await t.restart().sync()
    await t.restart().sync()
    expect(t.told()).toEqual(['hub', 'webrtc', 'webrtc', 'webrtc'])
    expect(t.getMeta()?.liveProtocol).toBe('webrtc')
  })

  it('a new registration keeps that the other choice was once sent', async () => {
    let choice: 'hub' | 'webrtc' = 'hub'
    let version = '1.0.0'
    const t = setup({ readLiveProtocol: async () => choice, appVersion: () => version })
    await t.coordinator.sync()
    choice = 'webrtc'
    version = '1.1.0'
    await t.coordinator.sync()
    expect(t.provider.liveProtocols.map((call) => call.liveProtocol)).toEqual(['hub', 'webrtc'])
  })

  it('a hub restored from a backup answers with what it holds, and is told again', async () => {
    let token = 'apns-1'
    const t = setup({ readLiveProtocol: async () => 'hub', readToken: async () => token })
    await t.coordinator.sync()
    // The answer to an unrelated call of the next pass: the new token is taken, the old choice comes back.
    token = 'apns-2'
    t.provider.heard = 'webrtc'
    await t.coordinator.sync()
    expect(t.provider.liveProtocols.map((call) => call.liveProtocol)).toEqual(['hub', 'hub'])
    expect(t.getMeta()?.liveProtocol).toBe('hub')
  })

  it('a phone offline says it again when it is back, in the same run', async () => {
    const t = choosing('hub')
    t.provider.failNextWith({ ok: false, reason: 'unreachable' }, ['setLiveProtocol'])
    await t.coordinator.sync()
    await t.coordinator.sync()
    t.provider.failNextWith(null)
    await t.coordinator.sync()
    await t.coordinator.sync()
    expect(t.told()).toEqual(['hub', 'hub', 'hub'])
    expect(t.getMeta()?.liveProtocol).toBe('hub')
  })

  it('a change during a pass is told by a pass of its own; a pass without one is shared', async () => {
    let letGo = (): void => undefined
    const read = vi.fn(async () => undefined)
    const slow = setup({
      readLiveProtocol: async () => (read.mock.calls.length > 0 ? 'hub' : 'webrtc'),
      afterRegistered: () => new Promise<void>((done) => { letGo = done }),
    })
    const first = slow.coordinator.sync()
    await vi.waitFor(() => expect(slow.getMeta()).not.toBeNull())
    await new Promise((done) => setTimeout(done, 5))
    await read()
    const changed = slow.coordinator.sync(true)
    const shared = slow.coordinator.sync()
    letGo()
    await first
    await vi.waitFor(() => expect(slow.provider.liveProtocols).toHaveLength(1))
    letGo()
    await Promise.all([changed, shared])
    expect(slow.provider.liveProtocols).toHaveLength(1)
  })

  it('keeps what the other parts of the registration remember', async () => {
    const t = setup({ readLiveProtocol: async () => 'hub', readWidgetToken: async () => 'wt-1' })
    await t.coordinator.sync()
    expect(t.getMeta()).toMatchObject({ widgetToken: 'wt-1', widgetPush: true, liveProtocol: 'hub' })
  })

  it('a build that has no such choice never says one', async () => {
    const t = setup()
    await t.coordinator.sync()
    expect(t.provider.liveProtocols).toEqual([])
  })
})

describe('registration coordinator: calls taken back while nobody was signed in (planning#1756)', () => {
  const stored = new Map<string, string>()
  let signedIn = true
  const calls = () =>
    createCallWithdrawal({
      storage: {
        getItem: async (key) => stored.get(key) ?? null,
        setItem: async (key, value) => void stored.set(key, value),
        removeItem: async (key) => void stored.delete(key),
      },
      isSignedIn: async () => signedIn,
      isLeaving: async () => false,
      revoke: async () => null,
      slotOf: async (hubKey) => hubKey,
      setRingAllowed: async () => undefined,
      savedHubKeys: async () => [],
      mayUseOldSlot: async () => false,
      onWarn: () => undefined,
    })
  const fresh = () => {
    stored.clear()
    signedIn = true
    const withdrawal = calls()
    return { withdrawal, t: setup({ readCallToken: async () => 'voip-1', calls: withdrawal }) }
  }
  const relayOf = (t: ReturnType<typeof setup>) => t.getMeta()?.relayBaseUrl

  it('keeps the relay address of the registration', async () => {
    const { t } = fresh()
    await t.coordinator.sync()
    expect(relayOf(t)).toBe('https://relay.fake.test')
  })

  it('a registration from before the relay address was kept sends the token once more to learn it', async () => {
    const { t } = fresh()
    t.provider.relayBaseUrl = null
    await t.coordinator.sync()
    expect(relayOf(t)).toBeUndefined()
    t.provider.relayBaseUrl = 'https://relay.fake.test'
    const later = t.restart()
    await later.sync()
    await later.sync()
    expect(t.provider.callTokens).toHaveLength(2)
    expect(relayOf(t)).toBe('https://relay.fake.test')
  })

  it('a hub that names no relay address is asked once per start', async () => {
    const { t } = fresh()
    t.provider.relayBaseUrl = null
    await t.coordinator.sync()
    const later = t.restart()
    await later.sync()
    await later.sync()
    expect(t.provider.callTokens).toHaveLength(2)
  })

  it('a save that puts the old token back after a withdrawal does not stop the resend', async () => {
    const { t, withdrawal } = fresh()
    await t.coordinator.sync()
    const before = t.getMeta()
    signedIn = false
    await withdrawal.withdraw('hub-a', null)
    // What a pass that began before the sign-out writes back.
    if (before !== null) t.seedMeta('hub-a', before)
    signedIn = true
    await t.coordinator.sync()
    await t.coordinator.sync()
    expect(t.provider.callTokens).toHaveLength(2)
  })

  it('sends no token while nobody is signed in', async () => {
    const { t } = fresh()
    signedIn = false
    await t.coordinator.sync()
    expect(t.provider.callTokens).toEqual([])
    expect(t.getMeta()?.voipToken).toBeUndefined()
  })

  it('calls switched off by the person stay off after a new sign-in', async () => {
    const { t, withdrawal } = fresh()
    await t.coordinator.sync()
    signedIn = false
    await withdrawal.withdraw('hub-a', null)
    t.setEnabled(false)
    signedIn = true
    await t.coordinator.sync()
    expect(t.provider.callTokens).toHaveLength(1)
  })
})
