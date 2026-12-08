import { describe, expect, it, vi } from 'vitest'
import {
  createRegistrationCoordinator,
  type CoordinatorDeps,
  type RegistrationMeta,
  type RegistrationState,
} from '../coordinator.js'
import { FakeRegistrationProvider } from '../fake-provider.js'
import { selectRegistrationProvider } from '../provider-selection.js'
import { registrationStatusKey } from '../status-line.js'

function setup(overrides: Partial<CoordinatorDeps> = {}) {
  const provider = new FakeRegistrationProvider()
  let enabled = true
  let token: string | null = 'apns-1'
  let meta: RegistrationMeta | null = null
  const keychain: { current: { privateKeyPem: string; apiEndpoint: string; accessToken?: string } | null } = {
    current: null,
  }
  const states: RegistrationState[] = []
  const deps: CoordinatorDeps = {
    provider,
    native: {
      isAvailable: async () => true,
      write: async (r) => {
        keychain.current = r
      },
      clear: async () => {
        keychain.current = null
      },
    },
    meta: {
      load: async () => meta,
      save: async (m) => {
        meta = m
      },
      remove: async () => {
        meta = null
      },
    },
    isEnabled: async () => enabled,
    readToken: async () => token,
    appId: 'app.test',
    deviceName: () => 'Test phone',
    onState: (s) => states.push(s),
    onError: vi.fn(),
    ...overrides,
  }
  return {
    provider,
    keychain,
    states,
    coordinator: createRegistrationCoordinator(deps),
    setEnabled: (v: boolean) => (enabled = v),
    setToken: (v: string | null) => (token = v),
    getMeta: () => meta,
  }
}

describe('registration coordinator', () => {
  it('registers once and the private key lands only in the keychain sink', async () => {
    const t = setup()
    const state = await t.coordinator.sync()
    expect(state).toEqual({ kind: 'registered', deviceId: 'fake-device-1' })
    expect(t.keychain.current).toEqual({
      privateKeyPem: 'fake-private-key-1',
      apiEndpoint: 'https://fake.invalid',
      accessToken: 'fake-token-1',
    })
    expect(t.provider.registered).toEqual([{ apnsToken: 'apns-1', appId: 'app.test', deviceName: 'Test phone' }])
    expect(JSON.stringify(t.getMeta())).not.toContain('private')
    await t.coordinator.sync()
    expect(t.provider.registered).toHaveLength(1)
  })

  it('wipes the keychain entry and unregisters when the switch goes off', async () => {
    const t = setup()
    await t.coordinator.sync()
    t.setEnabled(false)
    expect(await t.coordinator.sync()).toEqual({ kind: 'not-registered' })
    expect(t.keychain.current).toBeNull()
    expect(t.provider.unregistered).toEqual(['fake-device-1'])
    expect(t.getMeta()).toBeNull()
  })

  it('a rotated token registers again exactly once and drops the old device', async () => {
    const t = setup()
    await t.coordinator.sync()
    t.setToken('apns-2')
    const state = await t.coordinator.sync()
    await t.coordinator.sync()
    expect(state).toEqual({ kind: 'registered', deviceId: 'fake-device-2' })
    expect(t.provider.registered.map((r) => r.apnsToken)).toEqual(['apns-1', 'apns-2'])
    expect(t.provider.unregistered).toEqual(['fake-device-1'])
    expect(t.keychain.current?.privateKeyPem).toBe('fake-private-key-2')
  })

  it('a failure is reported with its reason, writes nothing and does not loop', async () => {
    const t = setup()
    t.provider.failNextWith({ ok: false, reason: 'unreachable' })
    expect(await t.coordinator.sync()).toEqual({ kind: 'failed', reason: 'unreachable' })
    expect(t.provider.registered).toHaveLength(1)
    expect(t.keychain.current).toBeNull()
    expect(t.getMeta()).toBeNull()
    // the next foreground tries again, and only then
    t.provider.failNextWith(null)
    expect((await t.coordinator.sync()).kind).toBe('registered')
    expect(t.provider.registered).toHaveLength(2)
  })

  it('concurrent syncs share one registration', async () => {
    const t = setup()
    await Promise.all([t.coordinator.sync(), t.coordinator.sync(), t.coordinator.sync()])
    expect(t.provider.registered).toHaveLength(1)
  })

  it('a failed keychain write is a storage failure and leaves nothing behind', async () => {
    const t = setup({
      native: {
        isAvailable: async () => true,
        write: async () => {
          throw new Error('keychain denied')
        },
        clear: async () => undefined,
      },
    })
    expect(await t.coordinator.sync()).toEqual({ kind: 'failed', reason: 'storage' })
    expect(t.getMeta()).toBeNull()
  })

  it('does nothing without a token', async () => {
    const t = setup()
    t.setToken(null)
    expect(await t.coordinator.sync()).toEqual({ kind: 'not-registered' })
    expect(t.provider.registered).toHaveLength(0)
  })

  it('on a binary without the native module nothing is called', async () => {
    const write = vi.fn()
    const clear = vi.fn()
    const t = setup({ native: { isAvailable: async () => false, write, clear } })
    expect(await t.coordinator.sync()).toEqual({ kind: 'not-registered' })
    t.setEnabled(false)
    await t.coordinator.sync()
    expect(t.provider.registered).toHaveLength(0)
    expect(t.provider.unregistered).toHaveLength(0)
    expect(write).not.toHaveBeenCalled()
    expect(clear).not.toHaveBeenCalled()
  })

  it('without a provider (authority undecided) the switch off still wipes the keychain', async () => {
    const clear = vi.fn(async () => undefined)
    const t = setup({ provider: null, native: { isAvailable: async () => true, write: vi.fn(), clear } })
    t.setEnabled(false)
    await t.coordinator.sync()
    expect(clear).toHaveBeenCalledTimes(1)
    t.setEnabled(true)
    expect(await t.coordinator.sync()).toEqual({ kind: 'not-registered' })
  })
})

describe('provider selection and status line', () => {
  it('only a development build with the flag gets the fake', () => {
    expect(selectRegistrationProvider({ dev: true, fakeFlag: '1' })).toBeInstanceOf(FakeRegistrationProvider)
    expect(selectRegistrationProvider({ dev: false, fakeFlag: '1' })).toBeNull()
    expect(selectRegistrationProvider({ dev: true, fakeFlag: undefined })).toBeNull()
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
