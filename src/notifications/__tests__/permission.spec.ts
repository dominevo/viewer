import { beforeEach, describe, expect, it, vi } from 'vitest'

const getPermissionsAsync = vi.fn()
const requestPermissionsAsync = vi.fn()
vi.mock('expo-notifications', () => ({ getPermissionsAsync, requestPermissionsAsync }))

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => ({}) }))
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }))

const { mapPermission, readNotificationPermission, requestNotificationPermission } = await import('../permission.js')

beforeEach(() => {
  getPermissionsAsync.mockReset()
  requestPermissionsAsync.mockReset()
})

describe('mapPermission', () => {
  it('reads granted, denied and undetermined', () => {
    expect(mapPermission({ status: 'granted', granted: true })).toBe('granted')
    expect(mapPermission({ status: 'denied', granted: false })).toBe('denied')
    expect(mapPermission({ status: 'undetermined', granted: false })).toBe('undetermined')
  })

  it('counts a provisional grant (granted flag, another iOS status) as granted', () => {
    expect(mapPermission({ status: 'undetermined', granted: true })).toBe('granted')
  })
})

describe('system permission reads', () => {
  it('readNotificationPermission asks the system without prompting', async () => {
    getPermissionsAsync.mockResolvedValue({ status: 'denied', granted: false })
    expect(await readNotificationPermission()).toBe('denied')
    expect(requestPermissionsAsync).not.toHaveBeenCalled()
  })

  it('requestNotificationPermission shows the system dialog', async () => {
    requestPermissionsAsync.mockResolvedValue({ status: 'granted', granted: true })
    expect(await requestNotificationPermission()).toBe('granted')
    expect(getPermissionsAsync).not.toHaveBeenCalled()
  })
})
