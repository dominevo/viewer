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

  const heard = { word: 'heard', afterMs: 480, frames: 9, late: 1, lateByMs: 60, refused: 2 } as const
  const facts = { afterMs: 480, frames: 9, late: 1, lateByMs: 60, refused: 2 }

  it('says when the phone played the first sound, once', () => {
    const { info, warn } = spies()
    const line = openNativeSoundLine(7)
    line.session('taken')
    vi.advanceTimersByTime(200)
    line.hub(true, null)
    vi.advanceTimersByTime(280)
    line.view(heard)
    vi.advanceTimersByTime(5_000)
    expect(info.mock.calls).toEqual([['live:sound', expect.any(String), { tags, session: 'taken', hubMs: 200, ...facts }]])
    expect(warn).not.toHaveBeenCalled()
  })

  it.each([
    ['nothing of the hub', [], 'taken', null, 'hub-silent'],
    ['a refusal of the hub', [[false, 'no-track']], 'taken', 'no-frames', 'hub-off:no-track'],
    ['a hub that says it sends and does not', [[true, null]], 'taken', 'no-frames', 'no-frames'],
    ['sound that comes too late', [[true, null]], 'taken', 'late', 'late'],
    ['a renderer that failed', [[true, null]], 'taken', 'renderer-failed', 'renderer-failed'],
    ['a view that says nothing', [[true, null]], 'taken', null, 'view-silent'],
    ['a session the phone refused, whatever the view says', [[true, null]], 'failed', 'heard', 'session-failed'],
  ] as const)('gives the reason, once: %s', (_name, words, session, word, why) => {
    const { info, warn } = spies()
    const line = openNativeSoundLine(7)
    line.session(session)
    for (const [isOn, reason] of words) line.hub(isOn, reason)
    vi.advanceTimersByTime(1_000)
    if (word !== null) line.view({ ...heard, word })
    vi.advanceTimersByTime(SOUND_DUE_MS)
    expect(warn.mock.calls).toEqual([['live:sound', expect.any(String), expect.objectContaining({ tags, why })]])
    expect(info).not.toHaveBeenCalled()
  })

  it('still says the first sound that comes after a reason', () => {
    const { info, warn } = spies()
    const line = openNativeSoundLine(7)
    line.hub(true, null)
    line.view({ ...heard, word: 'late' })
    line.view(heard)
    expect(warn).toHaveBeenCalledOnce()
    expect(info).toHaveBeenCalledOnce()
  })

  it('is not written for sound that was turned off again before', () => {
    const { info, warn } = spies()
    openNativeSoundLine(7).close()
    vi.advanceTimersByTime(SOUND_DUE_MS)
    expect(info).not.toHaveBeenCalled()
    expect(warn).not.toHaveBeenCalled()
  })

  it('hears the hub and the view of its camera, and nothing of another one', async () => {
    const { warn, info } = spies()
    const made = createNativePicture({ camera: 7, opensInPage: false, intent: 'play' })
    made.sounds({ ready: Promise.resolve('taken') })
    await Promise.resolve()
    made.heardSound({ camera: 8, on: false, reason: 'no-track' })
    made.heardSound({ camera: 7, on: true, reason: null })
    made.heardHeard({ camera: 8, ...heard, word: 'late' })
    made.heardHeard({ camera: 7, ...heard })
    vi.advanceTimersByTime(SOUND_DUE_MS)
    expect(info).toHaveBeenCalledWith('live:sound', expect.any(String), { tags, session: 'taken', hubMs: 0, ...facts })
    expect(warn).not.toHaveBeenCalled()
    made.dispose()
  })
})
