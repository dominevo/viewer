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
  it('a release build never gets the fake, even with the flag set', async () => {
    globals.__DEV__ = false
    vi.stubEnv('EXPO_PUBLIC_PUSH_FAKE_REGISTRATION', '1')
    expect(await resolveRegistrationProvider()).toBeNull()
  })

  it('a development build without the flag has no provider', async () => {
    globals.__DEV__ = true
    vi.stubEnv('EXPO_PUBLIC_PUSH_FAKE_REGISTRATION', '')
    expect(await resolveRegistrationProvider()).toBeNull()
  })

  it('without __DEV__ defined at all there is no provider', async () => {
    vi.stubEnv('EXPO_PUBLIC_PUSH_FAKE_REGISTRATION', '1')
    expect(await resolveRegistrationProvider()).toBeNull()
  })

  it('only a development build with the flag selects the fake', async () => {
    globals.__DEV__ = true
    vi.stubEnv('EXPO_PUBLIC_PUSH_FAKE_REGISTRATION', '1')
    expect(await resolveRegistrationProvider()).toBeInstanceOf(FakeRegistrationProvider)
  })
})
