import { describe, expect, it, vi } from 'vitest'

vi.mock('expo', () => ({ requireOptionalNativeModule: () => null }))

describe('push kit JS on a binary without the native module', () => {
  it('every call is a no-op and nothing throws', async () => {
    const kit = await import('../../../modules/push-kit/src/index.js')
    expect(kit.isPushKitAvailable).toBe(false)
    expect(await kit.readLogs('nse', 0)).toEqual([])
    await expect(kit.writeRegistration('hub-a', { apiEndpoint: 'e' })).resolves.toBeUndefined()
    await expect(kit.clearRegistration('all')).resolves.toBeUndefined()
    expect(await kit.appAttestSupported()).toBe(false)
    expect(await kit.currentKeyFingerprint('hub-a')).toBeNull()
    await expect(kit.ensurePushKey('hub-a')).rejects.toThrow(/unavailable/)
  })
})
