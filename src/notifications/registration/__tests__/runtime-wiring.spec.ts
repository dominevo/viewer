import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('expo-constants', () => ({ default: { expoConfig: { ios: { bundleIdentifier: 'app.test' } } } }))
vi.mock('../../push-token.js', () => ({
  fetchAndStorePushToken: vi.fn(),
  getNotificationsEnabled: vi.fn(),
  getPushToken: vi.fn(),
}))

const { resolveRegistrationProvider } = await import('../runtime.js')
const { FakeRegistrationProvider } = await import('../fake-provider.js')

const globals = globalThis as { __DEV__?: boolean }

afterEach(() => {
  delete globals.__DEV__
  vi.unstubAllEnvs()
})

describe('registration provider wiring (runtime.ts)', () => {
  it('a release build never gets the fake, even with the flag set', () => {
    globals.__DEV__ = false
    vi.stubEnv('EXPO_PUBLIC_PUSH_FAKE_REGISTRATION', '1')
    expect(resolveRegistrationProvider()).toBeNull()
  })

  it('a development build without the flag has no provider', () => {
    globals.__DEV__ = true
    vi.stubEnv('EXPO_PUBLIC_PUSH_FAKE_REGISTRATION', '')
    expect(resolveRegistrationProvider()).toBeNull()
  })

  it('without __DEV__ defined at all there is no provider', () => {
    vi.stubEnv('EXPO_PUBLIC_PUSH_FAKE_REGISTRATION', '1')
    expect(resolveRegistrationProvider()).toBeNull()
  })

  it('only a development build with the flag selects the fake', () => {
    globals.__DEV__ = true
    vi.stubEnv('EXPO_PUBLIC_PUSH_FAKE_REGISTRATION', '1')
    expect(resolveRegistrationProvider()).toBeInstanceOf(FakeRegistrationProvider)
  })
})
