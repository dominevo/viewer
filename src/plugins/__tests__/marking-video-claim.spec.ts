/**
 * @vitest-environment jsdom
 *
 * planning#1466 — a plugin's video holds the app's audio only while it is audible.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import React from 'react'

interface VideoProps {
  readonly onEnd?: () => void
  readonly onError?: (e: unknown) => void
  readonly onPlaybackStateChanged?: (e: { isPlaying: boolean; isSeeking: boolean }) => void
  readonly onExternalPlaybackChange?: (e: { isExternalPlaybackActive: boolean }) => void
  readonly onPictureInPictureStatusChanged?: (e: { isActive: boolean }) => void
}
const { seen } = vi.hoisted(() => ({ seen: { current: null as unknown } }))
vi.mock('react-native-video', () => ({
  default: (props: unknown) => {
    seen.current = props
    return null
  },
}))
vi.mock('../remembering-navigation.js', () => ({ useClosedWhenRestored: () => false }))

import { audioOwners } from '../../live/audio-owners.js'
import { KitFrameContext } from '../kit-frame.js'
import { MarkingVideo } from '../marking-video.js'

const video = (): VideoProps => seen.current as VideoProps
const mount = (props: React.ComponentProps<typeof MarkingVideo>): ReturnType<typeof render> =>
  render(React.createElement(MarkingVideo, props))

afterEach(cleanup)

describe('MarkingVideo audio claim', () => {
  it('claims while playing with sound', () => {
    mount({ source: { uri: 'a.mp4' } })
    expect(audioOwners.held()).toEqual(['video'])
  })

  it.each([
    ['paused', { paused: true }],
    ['muted', { muted: true }],
    ['at volume 0', { volume: 0 }],
  ])('does not claim when %s', (_name, extra) => {
    mount({ source: { uri: 'a.mp4' }, ...extra })
    expect(audioOwners.isBusy()).toBe(false)
  })

  it('releases on unmount', () => {
    const view = mount({ source: { uri: 'a.mp4' } })
    view.unmount()
    expect(audioOwners.isBusy()).toBe(false)
  })

  it('releases at the end and on an error, and claims again when playback resumes', () => {
    mount({ source: { uri: 'a.mp4' } })
    act(() => video().onEnd?.())
    expect(audioOwners.isBusy()).toBe(false)
    act(() => video().onPlaybackStateChanged?.({ isPlaying: true, isSeeking: false }))
    expect(audioOwners.isBusy()).toBe(true)
    act(() => video().onError?.({}))
    expect(audioOwners.isBusy()).toBe(false)
  })

  it('releases on a pause the system or the native controls made, and claims again on play', () => {
    mount({ source: { uri: 'a.mp4' } })
    act(() => video().onPlaybackStateChanged?.({ isPlaying: false, isSeeking: false }))
    expect(audioOwners.isBusy()).toBe(false)
    act(() => video().onPlaybackStateChanged?.({ isPlaying: true, isSeeking: false }))
    expect(audioOwners.isBusy()).toBe(true)
  })

  it('claims again when the plugin resumes a video the player had reported silent', () => {
    const view = mount({ source: { uri: 'a.mp4' } })
    act(() => video().onEnd?.())
    expect(audioOwners.isBusy()).toBe(false)
    view.rerender(React.createElement(MarkingVideo, { source: { uri: 'a.mp4' }, paused: true }))
    view.rerender(React.createElement(MarkingVideo, { source: { uri: 'a.mp4' }, paused: false }))
    expect(audioOwners.isBusy()).toBe(true)
  })

  it('still calls the plugin own playback handlers', () => {
    const onPlaybackStateChanged = vi.fn()
    const onEnd = vi.fn()
    const onError = vi.fn()
    mount({ source: { uri: 'a.mp4' }, onPlaybackStateChanged, onEnd, onError })
    const state = { isPlaying: false, isSeeking: false }
    act(() => video().onPlaybackStateChanged?.(state))
    act(() => video().onEnd?.())
    act(() => video().onError?.({ error: 'x' }))
    expect(onPlaybackStateChanged).toHaveBeenCalledWith(state)
    expect(onEnd).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledWith({ error: 'x' })
  })

  it('does not hand the player a progress callback the plugin did not ask for', () => {
    mount({ source: { uri: 'a.mp4' } })
    expect((seen.current as Record<string, unknown>)['onProgress']).toBeUndefined()
  })

  it('keeps the claim at the end of a repeating video', () => {
    mount({ source: { uri: 'a.mp4' }, repeat: true })
    act(() => video().onEnd?.())
    expect(audioOwners.isBusy()).toBe(true)
  })
})

describe('a video of a frame that is hidden', () => {
  const at = (visible: boolean, props: React.ComponentProps<typeof MarkingVideo>): React.ReactElement =>
    React.createElement(KitFrameContext.Provider, { value: { appId: 'media', visible } }, React.createElement(MarkingVideo, props))
  const paused = (): unknown => Reflect.get(Object(seen.current), 'paused')

  it('is paused and gives the audio back; with the frame it plays on, unless the app had paused it', () => {
    const view = render(at(true, { source: { uri: 'a.mp4' } }))
    expect(paused()).toBe(false)
    view.rerender(at(false, { source: { uri: 'a.mp4' } }))
    expect(paused()).toBe(true)
    expect(audioOwners.isBusy()).toBe(false)
    view.rerender(at(true, { source: { uri: 'a.mp4' } }))
    expect(paused()).toBe(false)
    expect(audioOwners.held()).toEqual(['video'])
    view.rerender(at(true, { source: { uri: 'a.mp4' }, paused: true }))
    expect(paused()).toBe(true)
  })

  it('goes on when the app declared it plays out of sight', () => {
    render(at(false, { source: { uri: 'a.mp3' }, playInBackground: true }))
    expect(paused()).toBe(false)
    expect(audioOwners.held()).toEqual(['video'])
  })

  it('goes on while a television plays it, and is paused once it is back on the phone', () => {
    const onExternalPlaybackChange = vi.fn()
    const view = render(at(true, { source: { uri: 'a.mp4' }, onExternalPlaybackChange }))
    act(() => video().onExternalPlaybackChange?.({ isExternalPlaybackActive: true }))
    view.rerender(at(false, { source: { uri: 'a.mp4' }, onExternalPlaybackChange }))
    expect(paused()).toBe(false)
    act(() => video().onExternalPlaybackChange?.({ isExternalPlaybackActive: false }))
    expect(paused()).toBe(true)
    expect(onExternalPlaybackChange).toHaveBeenCalledTimes(2)
  })

  it('goes on in picture in picture', () => {
    const view = render(at(true, { source: { uri: 'a.mp4' } }))
    act(() => video().onPictureInPictureStatusChanged?.({ isActive: true }))
    view.rerender(at(false, { source: { uri: 'a.mp4' } }))
    expect(paused()).toBe(false)
  })
})
