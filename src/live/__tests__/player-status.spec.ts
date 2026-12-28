import { describe, expect, it } from 'vitest'

import { coercePlayerHostMessage, type PlayerStateMessage } from '../embed-player-messages.js'
import { playerStatusOf } from '../player-status.js'

const statusOf = (message: Omit<PlayerStateMessage, 'type'>) =>
  playerStatusOf({ type: 'state', ...message }, (key) => `<${key}>`)

describe('a state message of the page', () => {
  it('says why in the words of the viewer, who tries again, and after a while that the protocol can be changed', () => {
    expect(statusOf({ state: 'error', message: 'frozen', retry: 'page' })).toEqual({
      state: 'error',
      reason: '<v2.live.trouble.frozen>',
      retry: 'page',
    })
    expect(statusOf({ state: 'error', message: 'busy', retry: 'page', isLong: true })).toMatchObject({
      offersProtocol: true,
    })
    expect(statusOf({ state: 'error', message: 'scope', retry: 'never' })).toEqual({
      state: 'error',
      reason: '<v2.live.refused.scope>',
      retry: 'never',
      isDenied: true,
    })
    expect(statusOf({ state: 'error', message: 'revoked', retry: 'never' })).toMatchObject({ isDenied: true })
    // What the hub says for a camera out of the person's reach.
    expect(statusOf({ state: 'error', message: 'not-found', retry: 'page' })).toMatchObject({ isDenied: true })
  })

  it('is what it has always been from the WebRTC player', () => {
    expect(statusOf({ state: 'connecting' })).toEqual({ state: 'connecting' })
    expect(statusOf({ state: 'error', message: 'Connection failed: 502' })).toEqual({
      state: 'error',
      reason: 'Connection failed: 502',
    })
  })
})

describe('the same message as it arrives', () => {
  const taken = (more: object) => coercePlayerHostMessage({ type: 'state', state: 'error', message: 'busy', ...more })

  it('keeps who tries again and how long it has been, and drops what it does not know', () => {
    expect(taken({ retry: 'page', isLong: true, caps: ['setDevice'] })).toEqual({
      type: 'state',
      state: 'error',
      message: 'busy',
      retry: 'page',
      isLong: true,
    })
    expect(taken({ isWaking: true, deviceId: 7 })).toMatchObject({ isWaking: true, deviceId: 7 })
    expect(taken({ isWaking: 'yes', deviceId: '7' })).toEqual({ type: 'state', state: 'error', message: 'busy' })
    expect(taken({ retry: 'always', isLong: 'yes' })).toEqual({ type: 'state', state: 'error', message: 'busy' })
    expect(coercePlayerHostMessage({ type: 'state', state: 'asleep' })).toBeNull()
  })
})
