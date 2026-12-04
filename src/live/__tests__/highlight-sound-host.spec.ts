import { beforeEach, describe, expect, it, vi } from 'vitest'

const { info } = vi.hoisted(() => ({ info: vi.fn() }))
vi.mock('../../lib/logger.js', () => ({ log: { info, debug: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { coercePlayerHostMessage, parsePlayerSound } from '../embed-player-messages.js'
import { coerceGridHostMessage } from '../../grid-embed/embed-messages.js'
import { playHighlightSoundOnHost, useHighlightToneStore } from '../highlight-sound-host.js'

beforeEach(() => {
  info.mockClear()
  useHighlightToneStore.getState().clear()
})

describe('highlightSound (single-camera host)', () => {
  const msg = { type: 'highlightSound', deviceId: 592, tone: 'chime', volume: 'high' }
  it('is coerced', () => {
    expect(coercePlayerHostMessage(msg)).toEqual(msg)
  })
  it('refuses an unknown tone or volume', () => {
    expect(coercePlayerHostMessage({ ...msg, tone: 'x' })).toBeNull()
    expect(coercePlayerHostMessage({ ...msg, volume: 'x' })).toBeNull()
  })
  it('parses the native string form', () => {
    expect(parsePlayerSound(JSON.stringify(msg))).toEqual(msg)
    expect(parsePlayerSound('{"type":"highlightSound",')).toBeNull()
    expect(parsePlayerSound(JSON.stringify({ type: 'state', state: 'playing' }))).toBeNull()
  })
})

describe('highlightSound (grid host)', () => {
  it('is coerced', () => {
    const msg = { type: 'highlightSound', deviceId: 3, tone: 'beep', volume: 'low' }
    expect(coerceGridHostMessage(msg)).toEqual(msg)
    expect(coerceGridHostMessage({ ...msg, deviceId: 'x' })).toBeNull()
  })
})

describe('the host plays the tone natively', () => {
  it('queues a playback request and logs it with the deviceId', () => {
    playHighlightSoundOnHost(592, 'alert', 'mid')
    const req = useHighlightToneStore.getState().request
    expect(req).toMatchObject({ tone: 'alert', volume: 'mid' })
    expect(info).toHaveBeenCalledWith('live:highlight', 'tone playing on host', expect.objectContaining({ tags: { deviceId: 592 } }))
  })
  it('gives every request a new sequence number so the player restarts', () => {
    playHighlightSoundOnHost(1, 'beep', 'low')
    const first = useHighlightToneStore.getState().request?.seq
    playHighlightSoundOnHost(1, 'beep', 'low')
    expect(useHighlightToneStore.getState().request?.seq).not.toBe(first)
  })
})
