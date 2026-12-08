import { beforeEach, describe, expect, it, vi } from 'vitest'

const getPermissionsAsync = vi.fn(async () => ({ status: 'undetermined', granted: false }))
const requestPermissionsAsync = vi.fn()
vi.mock('expo-notifications', () => ({ getPermissionsAsync, requestPermissionsAsync }))
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => ({}) }))
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }))

const { useNotificationsStore } = await import('../notifications-store.js')

beforeEach(() => {
  getPermissionsAsync.mockClear()
  requestPermissionsAsync.mockClear()
})

describe('reading the state never prompts', () => {
  it('refresh() reads the permission and never requests it', async () => {
    await useNotificationsStore.getState().refresh()
    expect(getPermissionsAsync).toHaveBeenCalled()
    expect(requestPermissionsAsync).not.toHaveBeenCalled()
  })
})
