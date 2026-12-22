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
  readonly onLoadStart?: (e: unknown) => void
  readonly onProgress?: (e: unknown) => void
}
const { seen } = vi.hoisted(() => ({ seen: { current: null as unknown } }))
vi.mock('react-native-video', () => ({
  default: (props: unknown) => {
    seen.current = props
    return null
  },
}))
vi.mock('../remembering-navigation.js', () => ({ useNonRestorableRoute: () => undefined }))

import { audioOwners } from '../../live/audio-owners.js'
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
    act(() => video().onProgress?.({}))
    expect(audioOwners.isBusy()).toBe(true)
    act(() => video().onError?.({}))
    expect(audioOwners.isBusy()).toBe(false)
    act(() => video().onLoadStart?.({}))
    expect(audioOwners.isBusy()).toBe(true)
  })

  it('keeps the claim at the end of a repeating video', () => {
    mount({ source: { uri: 'a.mp4' }, repeat: true })
    act(() => video().onEnd?.())
    expect(audioOwners.isBusy()).toBe(true)
  })
})
