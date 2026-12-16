/**
 * @vitest-environment jsdom
 *
 * The Wall has no simultaneous live-camera limit: nine tiles on a phone are all
 * handed to the embed, and none is held paused only because of how many there
 * are (the battery / asleep gate is the one reason left to hold a tile).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup } from '@testing-library/react'
import React from 'react'

import { mountScreen, TEST_SERVER_ID } from '../../testing/mount.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { setTestViewport, IPHONE_PORTRAIT } from '../../testing/viewport-control.js'
import { useGridStore } from '../../store/grid-store.js'
import { GridViewScreen } from '../GridViewScreen.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const seen: { pausedIds: readonly number[]; devices: readonly number[] }[] = []
vi.mock('../../grid-embed/GridLiveEmbed.js', () => ({
  GridLiveEmbed: (props: { pausedIds: readonly number[]; devices: readonly number[] }) => {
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

describe('the wall has no live cap', () => {
  it('hands the embed every tile and holds none of them', async () => {
    const tab = { fullscreen: false, onToggleFullscreen: () => undefined }
    mountScreen(React.createElement(GridViewScreen, { gridId: 'g1', tab }), {
      hub: { 'deviceManager.listAll': CAMERAS },
    })
    await act(async () => undefined)
    await act(async () => undefined)

    const last = seen[seen.length - 1]
    if (last === undefined) throw new Error('the embed was never rendered')
    expect(last.devices).toEqual(IDS)
    expect(last.pausedIds).toEqual([])
  })
})
