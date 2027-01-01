import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { log } from '../../lib/logger.js'
import { createNativePicture } from '../native-picture-controller.js'
import { openNativeSoundLine, SOUND_DUE_MS } from '../native-sound-log.js'

const tags = { deviceId: 7 }

describe('the line of an unmute', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })
  const spies = () => ({ info: vi.spyOn(log, 'info'), warn: vi.spyOn(log, 'warn') })

  it('says when the hub began to send, once', () => {
    const { info, warn } = spies()
    const line = openNativeSoundLine(7)
    line.session('taken')
    vi.advanceTimersByTime(200)
    line.hub(true, null)
    vi.advanceTimersByTime(5_000)
    expect(info.mock.calls).toEqual([['live:sound', expect.any(String), { tags, session: 'taken', hubMs: 200 }]])
    expect(warn).not.toHaveBeenCalled()
  })

  it.each([
    ['nothing of the hub', [], 'taken', 'hub-silent'],
    ['a refusal of the hub', [[false, 'no-track']], 'taken', 'hub-off:no-track'],
    ['a session the phone refused', [[true, null]], 'failed', 'session-failed'],
  ] as const)('gives the reason: %s', (_name, words, session, why) => {
    const { warn } = spies()
    const line = openNativeSoundLine(7)
    line.session(session)
    for (const [isOn, reason] of words) line.hub(isOn, reason)
    vi.advanceTimersByTime(SOUND_DUE_MS)
    expect(warn.mock.calls).toEqual([['live:sound', expect.any(String), expect.objectContaining({ tags, why })]])
  })

  it('is not written for sound that was turned off again before', () => {
    const { info, warn } = spies()
    openNativeSoundLine(7).close()
    vi.advanceTimersByTime(SOUND_DUE_MS)
    expect(info).not.toHaveBeenCalled()
    expect(warn).not.toHaveBeenCalled()
  })

  it('hears the hub through the picture of its camera, and nothing of another one', async () => {
    const { warn, info } = spies()
    const made = createNativePicture({ camera: 7, opensInPage: false, intent: 'play' })
    made.sounds({ ready: Promise.resolve('taken') })
    await Promise.resolve()
    made.heardSound({ camera: 8, on: false, reason: 'no-track' })
    made.heardSound({ camera: 7, on: true, reason: null })
    vi.advanceTimersByTime(SOUND_DUE_MS)
    expect(info).toHaveBeenCalledWith('live:sound', expect.any(String), { tags, session: 'taken', hubMs: 0 })
    expect(warn).not.toHaveBeenCalled()
    made.dispose()
  })
})
