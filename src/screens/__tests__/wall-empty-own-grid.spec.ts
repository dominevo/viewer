/**
 * @vitest-environment jsdom
 *
 * A saved grid with no camera, opened on the Wall, offers "Add cameras" — it is
 * not the Favourites empty state (planning#1199): that copy names a gesture
 * that does not fill a saved grid, and the builder (where Delete lives) would
 * otherwise be unreachable from it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, screen as dom, waitFor } from '@testing-library/react'
import React from 'react'

import { mountScreen, TEST_SERVER_ID } from '../../testing/mount.js'
import { resetRouterStub } from '../../testing/native-stubs/expo-router.js'
import { DEFAULTS, useCameraPrefsStore } from '../../store/camera-prefs-store.js'
import { useGridStore } from '../../store/grid-store.js'
import { useWallLastGridStore } from '../../store/wall-last-grid-store.js'
import { ownGridKey } from '../../grid/wall-grids.js'
import { WallScreen } from '../WallScreen.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const CAMERAS = [
  { id: 1, name: 'Front door', type: 'camera', isCamera: true, online: true, disabled: false, features: [] },
  { id: 5, name: 'Garden', type: 'camera', isCamera: true, online: true, disabled: false, features: [] },
]

beforeEach(() => {
  resetRouterStub()
  useCameraPrefsStore.setState({ prefs: DEFAULTS, hydrated: true })
  useGridStore.setState({
    grids: [{ id: 'g1', name: 'Empty one', serverId: TEST_SERVER_ID, cameraIds: [] }],
    hydrated: true,
  })
  useWallLastGridStore.setState({ key: null, hydrated: true, serverId: TEST_SERVER_ID })
})
afterEach(cleanup)

describe('an empty saved grid on the Wall', () => {
  it('offers Add cameras, not the Favourites empty state', async () => {
    mountScreen(React.createElement(WallScreen), { params: { grid: ownGridKey('g1') }, hub: { 'auth.me': { id: 'u1', username: 'operator', isAdmin: true }, 'deviceManager.listAll': CAMERAS } })
    await act(async () => undefined)
    expect(await dom.findByText('Add cameras', undefined, { timeout: 6000 })).toBeTruthy()
    await waitFor(() => expect(dom.queryByText(/No favourites yet/)).toBeNull())
  })
})
