/**
 * The person's live protocol, from the settings on the disk to the hub's registration (planning#1368): the wiring of
 * `runtime.ts`, with the provider of a development build in the hub's place.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const storage = vi.hoisted(() => new Map<string, string>())
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => storage.get(key) ?? null,
    setItem: async (key: string, value: string) => void storage.set(key, value),
    removeItem: async (key: string) => void storage.delete(key),
  },
}))
vi.mock('expo-constants', () => ({ default: { expoConfig: { ios: { bundleIdentifier: 'app.test' } } } }))
vi.mock('../../push-token.js', () => ({
  fetchAndStorePushToken: async () => 'apns-1',
  getNotificationsEnabled: async () => true,
  getPushToken: async () => 'apns-1',
}))
vi.mock('../../../lib/logger.js', () => ({ log: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() } }))
vi.mock('../../../connection/server-store.js', async (original) => ({
  ...(await original<object>()),
  ServerStore: class {
    getActiveServerId = async (): Promise<string> => 'hub-a'
    getServers = async (): Promise<object[]> => [{ id: 'hub-a' }]
  },
}))
vi.mock('dominevo-push-kit', () => ({
  isAvailable: true,
  isPushKitAvailable: true,
  supportsKeySlots: true,
  readCredentialExpiry: async () => undefined,
  clearRegistration: async () => undefined,
  ensurePushKey: async () => ({ publicKeyJwk: 'jwk', keyFingerprint: 'fp' }),
  commitPushKey: async () => undefined,
  currentKeyFingerprint: async () => 'fp',
  readWidgetPushToken: async () => undefined,
  isRingAvailable: false,
  isWalkieAvailable: false,
}))

import { DEVICE_SETTINGS_STORAGE_KEY, useDeviceSettingsStore } from '../../../store/device-settings-store.js'
import { FakeRegistrationProvider } from '../fake-provider.js'
import { bindPushHubClient, syncPushRegistration } from '../runtime.js'

beforeEach(() => {
  vi.stubGlobal('__DEV__', true)
  vi.stubEnv('EXPO_PUBLIC_PUSH_FAKE_REGISTRATION', '1')
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it('tells the hub what the person chose, also when the settings were not read yet', async () => {
  const told = vi.spyOn(FakeRegistrationProvider.prototype, 'setLiveProtocol')
  storage.set(DEVICE_SETTINGS_STORAGE_KEY, JSON.stringify({ liveProtocol: 'hub' }))
  expect(useDeviceSettingsStore.getState().hydrated).toBe(false)
  bindPushHubClient(() => ({}), 'hub-a')
  expect((await syncPushRegistration()).kind).toBe('registered')
  expect(told.mock.calls.map(([, liveProtocol]) => liveProtocol)).toEqual(['hub'])
  await syncPushRegistration()
  expect(told).toHaveBeenCalledTimes(1)
  useDeviceSettingsStore.getState().setLiveProtocol('webrtc')
  await syncPushRegistration(true)
  expect(told.mock.calls.map(([, liveProtocol]) => liveProtocol)).toEqual(['hub', 'webrtc'])
})
