import { describe, expect, it, vi } from 'vitest'

/** The native module of a build from before key slots: no marker, and an extra argument is refused the way Expo does. */
const calls: Array<{ fn: string; args: unknown[] }> = []
function strict(fn: string, arity: number, result?: unknown) {
  return async (...args: unknown[]) => {
    if (args.length > arity) throw new Error(`Calling the '${fn}' function has failed: invalid args number`)
    calls.push({ fn, args })
    return result
  }
}
vi.mock('expo', () => ({
  requireOptionalNativeModule: () => ({
    writeRegistration: strict('writeRegistration', 1),
    clearRegistration: strict('clearRegistration', 0),
    ensurePushKey: strict('ensurePushKey', 1, { publicKeyJwk: 'j', keyFingerprint: 'fp' }),
    commitPushKey: strict('commitPushKey', 1),
    currentKeyFingerprint: strict('currentKeyFingerprint', 0, 'fp'),
    readDecryptionFailure: strict('readDecryptionFailure', 0, null),
  }),
}))

describe('push kit JS on a binary from before key slots', () => {
  it('has no marker and calls every function with its original arguments, whatever hub is named', async () => {
    const kit = await import('../../../modules/push-kit/src/index.js')
    expect(kit.supportsKeySlots).toBe(false)
    await kit.writeRegistration('hub-b', { apiEndpoint: 'e', accessToken: 't' })
    await kit.clearRegistration('hub-b')
    await kit.clearRegistration('all')
    expect(await kit.readCredentialExpiry('hub-b')).toBeUndefined()
    await kit.ensurePushKey('hub-b', true)
    await kit.commitPushKey('hub-b', 'fp')
    expect(await kit.currentKeyFingerprint('hub-b')).toBe('fp')
    expect(calls).toEqual([
      { fn: 'writeRegistration', args: [{ apiEndpoint: 'e', accessToken: 't' }] },
      { fn: 'clearRegistration', args: [] },
      { fn: 'clearRegistration', args: [] },
      { fn: 'ensurePushKey', args: [{ rotate: true }] },
      { fn: 'commitPushKey', args: ['fp'] },
      { fn: 'currentKeyFingerprint', args: [] },
    ])
  })
})
