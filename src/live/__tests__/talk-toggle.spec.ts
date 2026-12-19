import { describe, expect, it } from 'vitest'
import { decideTalkToggle, isMicLive, restoresPlayback } from '../talk-toggle.js'

describe('talk toggle', () => {
  it('outside a ring call a press opens and closes the session, as before', () => {
    expect(decideTalkToggle({ ringCall: false, sessionOpen: false, muted: true })).toBe('start')
    expect(decideTalkToggle({ ringCall: false, sessionOpen: true, muted: false })).toBe('stop')
  })

  it('in a ring call the first press starts the session and the rest only mute', () => {
    expect(decideTalkToggle({ ringCall: true, sessionOpen: false, muted: true })).toBe('start')
    expect(decideTalkToggle({ ringCall: true, sessionOpen: true, muted: false })).toBe('mute')
    expect(decideTalkToggle({ ringCall: true, sessionOpen: true, muted: true })).toBe('unmute')
  })

  it('a ring call never stops the session on a toggle', () => {
    for (const muted of [true, false]) {
      expect(decideTalkToggle({ ringCall: true, sessionOpen: true, muted })).not.toBe('stop')
    }
  })

  it('the mic is off at answer (no session) and while muted', () => {
    expect(isMicLive({ ringCall: true, sessionOpen: false, muted: true })).toBe(false)
    expect(isMicLive({ ringCall: true, sessionOpen: true, muted: true })).toBe(false)
    expect(isMicLive({ ringCall: true, sessionOpen: true, muted: false })).toBe(true)
    expect(isMicLive({ ringCall: false, sessionOpen: true, muted: true })).toBe(true)
  })

  it('playback is restored only outside a call, or when the call is over', () => {
    expect(restoresPlayback({ ringCall: false, callEnded: false })).toBe(true)
    expect(restoresPlayback({ ringCall: true, callEnded: false })).toBe(false)
    expect(restoresPlayback({ ringCall: true, callEnded: true })).toBe(true)
  })
})

describe('system mute sync', () => {
  it('toggles only when the system state differs from the microphone, so an echo does nothing', async () => {
    const { systemMuteNeedsToggle } = await import('../talk-toggle.js')
    expect(systemMuteNeedsToggle({ micLive: false, systemMuted: true })).toBe(false)
    expect(systemMuteNeedsToggle({ micLive: true, systemMuted: false })).toBe(false)
    expect(systemMuteNeedsToggle({ micLive: false, systemMuted: false })).toBe(true)
    expect(systemMuteNeedsToggle({ micLive: true, systemMuted: true })).toBe(true)
  })
})

describe('ring mute assertion', () => {
  it('asserts the real mic state once a start settles, and nothing while it is in flight', async () => {
    const { ringMuteToAssert } = await import('../talk-toggle.js')
    expect(ringMuteToAssert({ talking: false, busy: true })).toBeNull()
    // a start that failed: busy fell, talking stayed false, so the system UI is told muted again
    expect(ringMuteToAssert({ talking: false, busy: false })).toBe(true)
    expect(ringMuteToAssert({ talking: true, busy: false })).toBe(false)
  })
})
