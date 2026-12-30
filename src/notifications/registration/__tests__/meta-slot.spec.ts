/**
 * What the stored registration meta keeps across a launch, and which slot the widgets are stamped with (planning#1364).
 * Dropped on load, `extensionBase` made every stored credential look stale (the hub was asked for a new one on each
 * open); a stamp named from the server key missed the legacy slot a hub registered in.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const storage = new Map<string, string>()
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => storage.get(key) ?? null,
    setItem: async (key: string, value: string) => void storage.set(key, value),
    removeItem: async (key: string) => void storage.delete(key),
  },
}))
vi.mock('expo-constants', () => ({ default: { expoConfig: { ios: { bundleIdentifier: 'app.test' } } } }))
vi.mock('../../push-token.js', () => ({ fetchAndStorePushToken: vi.fn(), getNotificationsEnabled: vi.fn(), getPushToken: vi.fn() }))
vi.mock('../../../lib/logger.js', () => ({ log: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() } }))
const kit = { supportsKeySlots: true }
vi.mock('dominevo-push-kit', () => kit)

const { removedHubDeps, registeredSlotHubKey } = await import('../runtime.js')

const base = { deviceId: '7', apnsToken: 'tok', keyFingerprint: 'fp' }

beforeEach(() => {
  storage.clear()
  kit.supportsKeySlots = true
})

describe('registration meta round trip', () => {
  it('keeps the extension base, the ask time, the unavailable mark and the app version', async () => {
    const { meta } = removedHubDeps()
    await meta.save('hub-a', {
      ...base,
      extensionBase: 'https://hub.example/trpc',
      credentialAskedAt: 1234,
      extensionBaseUnavailable: true,
      appVersion: '1.2.3',
    })
    expect(await meta.load('hub-a')).toMatchObject({
      extensionBase: 'https://hub.example/trpc',
      credentialAskedAt: 1234,
      extensionBaseUnavailable: true,
      appVersion: '1.2.3',
    })
  })
})

describe('the live protocol the hub was told (planning#1368)', () => {
  it('is kept across a launch: dropped, it would be sent at every start', async () => {
    const { meta } = removedHubDeps()
    await meta.save('hub-a', { ...base, liveProtocol: 'hub' })
    expect((await meta.load('hub-a'))?.liveProtocol).toBe('hub')
    storage.set('dominevo.v2.push-registration@hub-b', JSON.stringify({ ...base, liveProtocol: 'other' }))
    expect(await meta.load('hub-b')).not.toHaveProperty('liveProtocol')
  })
})

describe('registeredSlotHubKey', () => {
  it('names the hub for a hub-slot registration and null for a legacy one', async () => {
    const { meta } = removedHubDeps()
    await meta.save('hub-a', base)
    await meta.save('hub-b', { ...base, keySlot: 'legacy' })
    expect(await registeredSlotHubKey('hub-a')).toBe('hub-a')
    expect(await registeredSlotHubKey('hub-b')).toBeNull()
  })

  it('is the legacy slot on a binary without per-hub slots', async () => {
    kit.supportsKeySlots = false
    expect(await registeredSlotHubKey('hub-a')).toBeNull()
  })
})
