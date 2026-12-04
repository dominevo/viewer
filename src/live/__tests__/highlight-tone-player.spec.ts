/**
 * @vitest-environment jsdom
 *
 * planning#936 — HighlightTonePlayer: the asset and volume per request, the
 * audio session left to the live view, and a finished tone clearing only its
 * own request.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup } from '@testing-library/react'
import React from 'react'

interface VideoProps {
  readonly source: unknown
  readonly volume: number
  readonly disableAudioSessionManagement?: boolean
  readonly onEnd: () => void
  readonly onError: (e: { error: unknown }) => void
}
const { seen } = vi.hoisted(() => ({ seen: { current: null as unknown } }))
vi.mock('react-native-video', () => ({
  default: (props: unknown) => {
    seen.current = props
    return null
  },
}))

import { mountScreen } from '../../testing/mount.js'
import { HighlightTonePlayer, TONE_VOLUME } from '../HighlightTonePlayer.js'
import { useHighlightToneStore } from '../highlight-sound-host.js'

const video = (): VideoProps => {
  if (seen.current === null) throw new Error('no Video mounted')
  return seen.current as VideoProps
}

beforeEach(() => {
  seen.current = null
  useHighlightToneStore.getState().clear()
})
afterEach(cleanup)

describe('HighlightTonePlayer', () => {
  it('renders nothing until a tone is requested', () => {
    mountScreen(React.createElement(HighlightTonePlayer))
    expect(seen.current).toBeNull()
  })

  it('plays the requested tone at its volume, without touching the audio session', () => {
    mountScreen(React.createElement(HighlightTonePlayer))
    act(() => useHighlightToneStore.getState().play('alert', 'low'))
    expect(video().volume).toBe(TONE_VOLUME.low)
    expect(video().disableAudioSessionManagement).toBe(true)
    const alertSource = video().source
    act(() => useHighlightToneStore.getState().play('beep', 'high'))
    expect(video().volume).toBe(TONE_VOLUME.high)
    expect(video().source).not.toBe(alertSource)
  })

  it('clears the request when the tone ends', () => {
    mountScreen(React.createElement(HighlightTonePlayer))
    act(() => useHighlightToneStore.getState().play('beep', 'mid'))
    act(() => video().onEnd())
    expect(useHighlightToneStore.getState().request).toBeNull()
  })

  it('clears the request when playback fails', () => {
    mountScreen(React.createElement(HighlightTonePlayer))
    act(() => useHighlightToneStore.getState().play('beep', 'mid'))
    act(() => video().onError({ error: 'boom' }))
    expect(useHighlightToneStore.getState().request).toBeNull()
  })

  it('an old tone ending does not clear a newer request', () => {
    mountScreen(React.createElement(HighlightTonePlayer))
    act(() => useHighlightToneStore.getState().play('beep', 'mid'))
    const oldEnd = video().onEnd
    act(() => useHighlightToneStore.getState().play('chime', 'mid'))
    act(() => oldEnd())
    expect(useHighlightToneStore.getState().request).toMatchObject({ tone: 'chime' })
  })
})
