import { beforeEach, describe, expect, it, vi } from 'vitest'

const setNotificationHandler = vi.fn()
let nativePresent = true
let os = 'ios'
vi.mock('expo-notifications', () => ({ setNotificationHandler }))
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => (nativePresent ? {} : null) }))
vi.mock('react-native', () => ({ Platform: { get OS() { return os } } }))

const { installForegroundNotificationHandler } = await import('../foreground-handler.js')
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  setNotificationHandler.mockReset()
  nativePresent = true
  os = 'ios'
})

describe('installForegroundNotificationHandler', () => {
  it('on iOS with the native module shows banner, list and sound', async () => {
    installForegroundNotificationHandler()
    await flush()
    expect(setNotificationHandler).toHaveBeenCalledTimes(1)
    const behaviour = await setNotificationHandler.mock.calls[0]?.[0].handleNotification()
    expect(behaviour).toMatchObject({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true })
  })

  it('returns early on web', async () => {
    os = 'web'
    installForegroundNotificationHandler()
    await flush()
    expect(setNotificationHandler).not.toHaveBeenCalled()
  })

  it('does nothing and does not throw on a binary without the native module', async () => {
    nativePresent = false
    expect(() => installForegroundNotificationHandler()).not.toThrow()
    await flush()
    expect(setNotificationHandler).not.toHaveBeenCalled()
  })
})
