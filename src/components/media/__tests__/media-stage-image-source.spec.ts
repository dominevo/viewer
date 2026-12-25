/**
 * @vitest-environment jsdom
 *
 * The stage keeps ONE source object while it says the same: the picture component compares by identity, and on the web
 * a second load during the fade left the full-screen picture invisible (planning#1600).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, render } from '@testing-library/react'

const seen = vi.hoisted(() => ({ sources: [] as unknown[] }))
vi.mock('expo-image', () => ({
  Image: ({ source }: { source: unknown }) => {
    seen.sources.push(source)
    return null
  },
}))

import { MediaStageImage, type MediaStageImageProps } from '../MediaStageImage.js'

const props = (over: Partial<MediaStageImageProps> = {}): MediaStageImageProps => ({
  url: 'https://hub.invalid/a.jpg',
  headers: { Authorization: 'one' },
  cache: 'memory',
  onError: () => undefined,
  ...over,
})

afterEach(() => {
  cleanup()
  seen.sources.length = 0
})

describe('MediaStageImage source', () => {
  it('is the same object after a render that changes nothing, also when the headers are a new object', () => {
    const view = render(React.createElement(MediaStageImage, props()))
    view.rerender(React.createElement(MediaStageImage, props()))
    expect(seen.sources.length).toBeGreaterThan(1)
    expect(new Set(seen.sources).size).toBe(1)
  })

  it.each([
    ['address', { url: 'https://hub.invalid/b.jpg' }],
    ['header', { headers: { Authorization: 'two' } }],
    ['absence of headers', { headers: undefined }],
  ])('follows a new %s', (_name, over) => {
    const view = render(React.createElement(MediaStageImage, props()))
    view.rerender(React.createElement(MediaStageImage, props(over)))
    const wanted = props(over)
    expect(seen.sources.at(-1)).toEqual(wanted.headers === undefined ? { uri: wanted.url } : { uri: wanted.url, headers: wanted.headers })
  })
})
