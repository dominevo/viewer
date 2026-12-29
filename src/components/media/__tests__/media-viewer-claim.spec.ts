/**
 * @vitest-environment jsdom
 *
 * planning#1466 — the full-screen media viewer holds the app's audio while it shows a video or a sound, and
 * lets go when the media is unavailable or the viewer closes.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup } from '@testing-library/react'
import React from 'react'

interface VideoProps {
  readonly onEnd: () => void
  readonly onPlaybackStateChanged: (e: { isPlaying: boolean; isSeeking: boolean }) => void
}
const { seen } = vi.hoisted(() => ({ seen: { current: null as unknown } }))
vi.mock('react-native-video', () => ({
  default: (props: unknown) => {
    seen.current = props
    return null
  },
}))

import { mountScreen } from '../../../testing/mount.js'
import { audioOwners } from '../../../audio/audio-owners.js'
import { MediaViewerModal, type MediaViewerModalProps, type ViewerMedia } from '../MediaViewerModal.js'

afterEach(cleanup)

const props = (media: ViewerMedia, visible = true): MediaViewerModalProps => ({
  visible,
  title: 'Clip',
  media,
  metaRows: [],
  accent: '#000000',
  mediaId: 'm1',
  onMediaError: () => undefined,
  closeLabel: 'Close',
  onClose: () => undefined,
})

function mountWith(initial: MediaViewerModalProps): { set: (next: MediaViewerModalProps) => void } {
  let set: (next: MediaViewerModalProps) => void = () => undefined
  function Host(): React.ReactElement {
    const [value, setValue] = React.useState(initial)
    set = setValue
    return React.createElement(MediaViewerModal, value)
  }
  mountScreen(React.createElement(Host))
  return { set: (next) => act(() => set(next)) }
}

const VIDEO: ViewerMedia = { kind: 'video', url: 'https://hub/a.mp4' }

describe('MediaViewerModal audio claim', () => {
  it('claims for a video, releases when it turns unavailable and when closed', () => {
    const view = mountWith(props(VIDEO))
    expect(audioOwners.held()).toEqual(['video'])
    view.set(props({ kind: 'unavailable', message: 'gone', severity: 'danger' }))
    expect(audioOwners.isBusy()).toBe(false)
    view.set(props(VIDEO))
    expect(audioOwners.isBusy()).toBe(true)
    view.set(props(VIDEO, false))
    expect(audioOwners.isBusy()).toBe(false)
  })

  it('does not claim for an image', () => {
    mountWith(props({ kind: 'image', url: 'https://hub/a.jpg' }))
    expect(audioOwners.isBusy()).toBe(false)
  })

  it('releases on a pause from the native controls or the end, and claims again on play', () => {
    mountWith(props(VIDEO))
    const video = (): VideoProps => seen.current as VideoProps
    act(() => video().onPlaybackStateChanged({ isPlaying: false, isSeeking: false }))
    expect(audioOwners.isBusy()).toBe(false)
    act(() => video().onPlaybackStateChanged({ isPlaying: true, isSeeking: false }))
    expect(audioOwners.isBusy()).toBe(true)
    act(() => video().onEnd())
    expect(audioOwners.isBusy()).toBe(false)
  })
})
