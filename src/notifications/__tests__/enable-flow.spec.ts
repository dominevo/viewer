import { beforeEach, describe, expect, it, vi } from 'vitest'

const requestPermissionsAsync = vi.fn()
const getDevicePushTokenAsync = vi.fn()
vi.mock('expo-notifications', () => ({
  getPermissionsAsync: vi.fn(),
  requestPermissionsAsync,
  getDevicePushTokenAsync,
}))

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => ({}) }))
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }))

const { enableNotifications, disableNotifications } = await import('../enable-flow.js')
const { getNotificationsEnabled, getPushToken } = await import('../push-token.js')

beforeEach(async () => {
  requestPermissionsAsync.mockReset()
  getDevicePushTokenAsync.mockReset()
  await disableNotifications()
})

describe('enableNotifications', () => {
  it('on a grant fetches the native token, keeps it and sets the flag', async () => {
    requestPermissionsAsync.mockResolvedValue({ status: 'granted', granted: true })
    getDevicePushTokenAsync.mockResolvedValue({ type: 'ios', data: 'apns-token' })
    expect(await enableNotifications()).toBe('enabled')
    expect(await getNotificationsEnabled()).toBe(true)
    expect(await getPushToken()).toBe('apns-token')
  })

  it('on a refusal asks for no token and leaves the flag off', async () => {
    requestPermissionsAsync.mockResolvedValue({ status: 'denied', granted: false })
    expect(await enableNotifications()).toBe('denied')
    expect(getDevicePushTokenAsync).not.toHaveBeenCalled()
    expect(await getNotificationsEnabled()).toBe(false)
  })

  it('does not enable on a token that is not a string', async () => {
    requestPermissionsAsync.mockResolvedValue({ status: 'granted', granted: true })
    getDevicePushTokenAsync.mockResolvedValue({ type: 'android', data: { raw: 1 } })
    expect(await enableNotifications()).toBe('failed')
    expect(await getNotificationsEnabled()).toBe(false)
  })

  it('reports failed when the system call throws', async () => {
    requestPermissionsAsync.mockRejectedValue(new Error('boom'))
    expect(await enableNotifications()).toBe('failed')
  })
})

describe('disableNotifications', () => {
  it('clears only the local flag: the token is no longer exposed', async () => {
    requestPermissionsAsync.mockResolvedValue({ status: 'granted', granted: true })
    getDevicePushTokenAsync.mockResolvedValue({ type: 'ios', data: 'apns-token' })
    await enableNotifications()
    await disableNotifications()
    expect(await getNotificationsEnabled()).toBe(false)
    expect(await getPushToken()).toBeNull()
  })
})
