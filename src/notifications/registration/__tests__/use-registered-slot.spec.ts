/**
 * @vitest-environment jsdom
 *
 * The widget stamp follows the slot the credential was registered in, and is read again when a registration lands
 * (planning#1364): on a first open the meta is not written yet.
 */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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
vi.mock('dominevo-push-kit', () => ({ supportsKeySlots: true }))

const { removedHubDeps, useRegistrationStatus } = await import('../runtime.js')
const { useRegisteredSlotHubKey } = await import('../use-registered-slot.js')

const base = { deviceId: '7', apnsToken: 'tok', keyFingerprint: 'fp' }

beforeEach(() => storage.clear())
afterEach(cleanup)

describe('useRegisteredSlotHubKey', () => {
  it('follows the stored meta keySlot, and re-reads when a sync lands', async () => {
    const { meta } = removedHubDeps()
    const { result } = renderHook(() => useRegisteredSlotHubKey('hub-a'))
    // No meta yet (first open): the hub's own slot.
    await waitFor(() => expect(result.current).toBe('hub-a'))
    // The registration lands in the legacy slot; the sync reports its state.
    await meta.save('hub-a', { ...base, keySlot: 'legacy' })
    act(() => useRegistrationStatus.setState({ hubKey: 'hub-a', state: { kind: 'registered', deviceId: '7' } }))
    await waitFor(() => expect(result.current).toBeNull())
  })

  it('answers nothing until read, and nothing for another hub', async () => {
    const { result, rerender } = renderHook(({ key }) => useRegisteredSlotHubKey(key), { initialProps: { key: 'hub-a' as string | null } })
    expect(result.current).toBeUndefined()
    await waitFor(() => expect(result.current).toBe('hub-a'))
    rerender({ key: null })
    expect(result.current).toBeUndefined()
  })
})
