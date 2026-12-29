/**
 * @vitest-environment jsdom
 *
 * A `Timeline` item whose consumer draws no picture: the still its `thumbnail` names, asked of the hub with the
 * session, and the glyph of its kind when it names none. The plugin kit promises this without a `renderThumb`.
 */
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'

import { EXPO_IMAGE_AUTHORIZED, EXPO_IMAGE_TESTID_PREFIX } from '../../testing/native-stubs/expo-image.js'
import { forgetClipStills } from '../../clips/clip-still-memory.js'
import { timelineItemToEvent, type TimelineItemThumbnail } from '../timeline-item.js'

vi.mock('../../app/ServerProvider.js', () => ({ useServer: (): { token: string } => ({ token: 'tok' }) }))
vi.mock('../../connection/ConnectionProvider.js', () => ({
  useConnection: (): { controller: { getSystem: () => { serverUrl: string } }; state: string } => ({
    controller: { getSystem: () => ({ serverUrl: 'https://hub' }) },
    state: 'connected',
  }),
}))

const { renderItemThumb } = await import('../TimelineItemThumb.js')
const { ThemeProvider } = await import('../../theme/theme-provider.js')

const fetched = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'image/jpeg' } }))

beforeEach(() => {
  forgetClipStills()
  fetched.mockClear()
  vi.stubGlobal('fetch', fetched)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function draw(thumbnail: TimelineItemThumbnail | null): Promise<HTMLElement> {
  const event = timelineItemToEvent({ id: 'i', atMs: 1, kind: 'person', deviceId: 0, caption: null, thumbnail, members: [] })
  const { container } = render(React.createElement(ThemeProvider, null, renderItemThumb({ event, width: 160, height: 90 })))
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  return container
}
const image = (root: HTMLElement): Element | null => root.querySelector(`[data-testid^="${EXPO_IMAGE_TESTID_PREFIX}"]`)

describe('the picture of an item with no renderer', () => {
  it('is the still at `url`, with the session', async () => {
    const drawn = image(await draw({ url: '/stills/1.jpg' }))
    expect(drawn?.outerHTML).toContain('https://hub/stills/1.jpg')
    expect(drawn?.outerHTML).toContain(EXPO_IMAGE_AUTHORIZED)
    expect(fetched).not.toHaveBeenCalled()
  })

  it('is the still made at `mintUrl`, from the bytes the ladder fetched', async () => {
    const drawn = image(await draw({ mintUrl: '/stills/make/1' }))
    expect(fetched).toHaveBeenCalledTimes(1)
    expect(drawn?.outerHTML).toContain('data:image/jpeg;base64,')
  })

  it('is the glyph of its kind when it names no still', async () => {
    const root = await draw(null)
    expect(image(root)).toBeNull()
    expect(root.querySelector('svg, [data-testid^="stub-"]')).not.toBeNull()
  })
})
