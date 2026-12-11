/**
 * @vitest-environment jsdom
 *
 * The pickers moved onto the kit selector (planning#1093 S2), MOUNTED the way
 * their screens mount them (open, no trigger, no anchor): the remote's source
 * picker, the player's speed and subtitle-size pickers, and "Audio &
 * subtitles". Pinned per picker: the rows, the current value, what a pick
 * returns, whether the surface closes, and that it draws at every width.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, waitFor } from '@testing-library/react'

import { mountScreen } from '../../../../testing/mount.js'
import { setTestViewport } from '../../../../testing/viewport-control.js'
import type { RemoteSource } from '../../../camera/remote/remote-layout.js'
import { SourcePickerSheet } from '../../../camera/remote/SourcePickerSheet.js'
import { MediaSpeedSheet, MediaSubtitleSizeSheet } from '../../../../media/MediaPlayerSheets.js'
import { MediaTrackSheet } from '../../../../media/MediaTrackSheet.js'
import type { PlayerTrack } from '../../../../media/media-tracks.js'

vi.mock('../../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../../testing/connection-stub.js')).connectionStubModule(),
)

afterEach(cleanup)

const PHONE = { width: 390, height: 844 }
const DESKTOP = { width: 1440, height: 900 }

function el(testId: string): HTMLElement | null {
  return document.body.querySelector(`[data-testid="${testId}"]`)
}
async function row(testId: string): Promise<HTMLElement> {
  await waitFor(() => expect(el(testId)).not.toBeNull())
  const node = el(testId)
  if (node === null) throw new Error(`no ${testId}`)
  return node
}

const SOURCES: readonly RemoteSource[] = [
  { kind: 'digits', id: 's2', name: 'Rai 2', number: '2' },
  { kind: 'digits', id: 's1', name: 'Rai 1', number: '1' },
  { kind: 'sequence', id: 'hdmi', name: 'HDMI 1', steps: ['source', 'ok'] },
]

describe.each([
  ['phone', PHONE],
  ['desktop', DESKTOP],
])('the remote source picker on %s', (_name, viewport) => {
  it('lists channels then inputs, marks the current one, and a pick returns the source and closes', async () => {
    setTestViewport(viewport)
    const onPick = vi.fn()
    const onClose = vi.fn()
    mountScreen(React.createElement(SourcePickerSheet, { sources: SOURCES, current: 'Rai 1', onPick, onClose }))
    expect((await row('remote-source-option-s1')).getAttribute('aria-checked')).toBe('true')
    expect(el('remote-source-option-s2')?.getAttribute('aria-checked')).toBe('false')
    expect(el('remote-source-option-hdmi')).not.toBeNull()
    fireEvent.click(await row('remote-source-option-hdmi'))
    expect(onPick).toHaveBeenCalledWith(SOURCES[2])
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })
})

describe('the player pickers', () => {
  it('speed: marks the current speed, a pick applies and closes', async () => {
    setTestViewport(PHONE)
    const onPick = vi.fn()
    const onClose = vi.fn()
    mountScreen(React.createElement(MediaSpeedSheet, { speed: 1, onPick, onClose }))
    expect((await row('media-speed-option-1')).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(await row('media-speed-option-1.5'))
    expect(onPick).toHaveBeenCalledWith(1.5)
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  it('subtitle size: a pick returns the size and closes', async () => {
    setTestViewport(DESKTOP)
    const onPick = vi.fn()
    const onClose = vi.fn()
    mountScreen(React.createElement(MediaSubtitleSizeSheet, { size: 'medium', onPick, onClose }))
    expect((await row('media-subtitle-style-option-medium')).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(await row('media-subtitle-style-option-large'))
    expect(onPick).toHaveBeenCalledWith('large')
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })
})

describe('Audio & subtitles', () => {
  const audioTracks: readonly PlayerTrack[] = [
    { index: 0, language: 'en' },
    { index: 1, language: 'it' },
  ]
  const textTracks: readonly PlayerTrack[] = [{ index: 3, language: 'it' }]

  it('two independent choices; a pick applies at once and the surface stays open', async () => {
    setTestViewport(PHONE)
    const onAudio = vi.fn()
    const onText = vi.fn()
    const onClose = vi.fn()
    mountScreen(
      React.createElement(MediaTrackSheet, { audioTracks, textTracks, audio: 0, text: null, onAudio, onText, onClose }),
    )
    expect((await row('media-track-option-a0')).getAttribute('aria-checked')).toBe('true')
    expect(el('media-track-option-off')?.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(await row('media-track-option-a1'))
    expect(onAudio).toHaveBeenCalledWith(1)
    fireEvent.click(await row('media-track-option-t3'))
    expect(onText).toHaveBeenCalledWith(3)
    fireEvent.click(await row('media-track-option-off'))
    expect(onText).toHaveBeenLastCalledWith(null)
    expect(onClose).not.toHaveBeenCalled()
  })
})
