/**
 * @vitest-environment jsdom
 *
 * The Wall's live budget, through the screen (planning#1199): a tile beyond
 * the budget is a poster, and the embed is told to hold it paused, so it never
 * opens a stream. The pure picks are in `wall-stream-budget.spec.ts`; this is
 * the wiring they only describe — that `GridViewScreen` unions the posters into
 * what it hands the embed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup } from '@testing-library/react'
import React from 'react'

import { mountScreen, TEST_SERVER_ID } from '../../testing/mount.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { setTestViewport, IPHONE_PORTRAIT } from '../../testing/viewport-control.js'
import { useGridStore } from '../../store/grid-store.js'
import { wallLiveBudget } from '../../grid/wall-stream-budget.js'
import { GridViewScreen } from '../GridViewScreen.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const seen: { pausedIds: readonly number[]; devices: readonly { id: number }[] }[] = []
vi.mock('../../grid-embed/GridLiveEmbed.js', () => ({
  GridLiveEmbed: (props: { pausedIds: readonly number[]; devices: readonly { id: number }[] }) => {
    seen.push({ pausedIds: props.pausedIds, devices: props.devices })
    return null
  },
}))

const IDS = [1, 2, 3, 4, 5, 6, 7, 8, 9]
const CAMERAS = IDS.map((id) => ({ id, name: `Cam ${String(id)}`, isCamera: true, online: true }))

beforeEach(() => {
  seen.length = 0
  setTestPlatform('ios')
  setTestViewport(IPHONE_PORTRAIT)
  useGridStore.setState({
    grids: [{ id: 'g1', name: 'Big wall', serverId: TEST_SERVER_ID, cameraIds: IDS }],
    hydrated: true,
  })
})
afterEach(cleanup)

describe('a tile over the live budget never opens a stream', () => {
  it('hands the embed every poster as paused, and none of the live tiles', async () => {
    const budget = wallLiveBudget(IPHONE_PORTRAIT.width)
    expect(IDS.length).toBeGreaterThan(budget)
    const tab = { fullscreen: false, onToggleFullscreen: () => undefined }
    mountScreen(React.createElement(GridViewScreen, { gridId: 'g1', tab }), {
      hub: { 'deviceManager.listAll': CAMERAS },
    })
    await act(async () => undefined)
    await act(async () => undefined)

    const last = seen[seen.length - 1]
    if (last === undefined) throw new Error('the embed was never rendered')
    const posters = IDS.slice(budget)
    const live = IDS.slice(0, budget)
    for (const id of posters) expect(last.pausedIds, `poster ${String(id)} must be held paused`).toContain(id)
    for (const id of live) expect(last.pausedIds, `live ${String(id)} must not be held`).not.toContain(id)
  })
})
