import { describe, expect, it, vi } from 'vitest'

// No native module in a unit test: `requireOptionalNativeModule` answers null, as on web.
vi.mock('expo', () => ({
  requireOptionalNativeModule: () => null,
  requireNativeModule: () => {
    throw new Error('no native module')
  },
}))

import {
  isWalkieAvailable,
  isWalkieEnabled,
  onWalkieEvent,
  parseWalkieWatchRegistration,
  pushToTalkToken,
  startWalkieTalk,
  walkieTargets,
} from '../index'

describe('the walkie JS API without the native module', () => {
  it('does nothing and answers "not available" rather than throwing', async () => {
    expect(isWalkieAvailable).toBe(false)
    expect(await isWalkieEnabled()).toBe(false)
    expect(await pushToTalkToken()).toBeNull()
    // Null, not []: an unanswered list must never read as "nobody to talk to".
    expect(await walkieTargets()).toBeNull()
    expect(await startWalkieTalk({ kind: 'device', id: 101 })).toBe(false)
    expect(onWalkieEvent('onWalkieToken', () => undefined)()).toBeUndefined()
  })
})

describe('parseWalkieWatchRegistration', () => {
  const message = { kind: 'walkie-watch', voipToken: 'ab12', publicKeyJwk: '{"kty":"RSA"}', keyFingerprint: 'fp-1' }

  it('reads a complete registration', () => {
    expect(parseWalkieWatchRegistration(message)).toEqual({
      voipToken: 'ab12',
      publicKeyJwk: '{"kty":"RSA"}',
      keyFingerprint: 'fp-1',
    })
  })

  it('refuses another message kind, a missing field and a non-object', () => {
    expect(parseWalkieWatchRegistration({ ...message, kind: 'watch-favourites' })).toBeNull()
    expect(parseWalkieWatchRegistration({ ...message, voipToken: '' })).toBeNull()
    expect(parseWalkieWatchRegistration({ ...message, keyFingerprint: undefined })).toBeNull()
    expect(parseWalkieWatchRegistration({ ...message, publicKeyJwk: 7 })).toBeNull()
    expect(parseWalkieWatchRegistration('walkie-watch')).toBeNull()
    expect(parseWalkieWatchRegistration(null)).toBeNull()
  })
})
