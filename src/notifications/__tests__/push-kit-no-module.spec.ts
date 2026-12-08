import { describe, expect, it, vi } from 'vitest'

vi.mock('expo', () => ({ requireOptionalNativeModule: () => null }))

describe('push kit JS on a binary without the native module', () => {
  it('every call is a no-op and nothing throws', async () => {
    const kit = await import('../../../modules/push-kit/src/index.js')
    expect(kit.isPushKitAvailable).toBe(false)
    expect(await kit.readLogs('nse', 0)).toEqual([])
    await expect(kit.writeRegistration({ privateKeyPem: 'k', apiEndpoint: 'e' })).resolves.toBeUndefined()
    await expect(kit.clearRegistration()).resolves.toBeUndefined()
  })
})
