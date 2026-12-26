/**
 * @vitest-environment jsdom
 *
 * planning#1652 — the places that ask for a camera really leave the press for its player. The switch inside the camera
 * screen is in `camera-shelf-mount.spec.ts`, next to the navigation it accompanies.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React from 'react'

import { redirectSystemPath } from '../../../app/+native-intent.js'
import { routeNotificationUrl } from '../../notifications/response-routing.js'
import { CamerasScreen } from '../../screens/CamerasScreen.js'
import { CameraDetailScreen } from '../../screens/CameraDetailScreen.js'
import { GridViewScreen } from '../../screens/GridViewScreen.js'
import { useGridStore } from '../../store/grid-store.js'
import { log } from '../../lib/logger.js'
import i18n from '../../app/i18n.js'
import { emitWebViewMessage } from '../../testing/webview-control.js'
import { mountScreen, TEST_SERVER_ID } from '../../testing/mount.js'
import { noteLiveOpen, takeLiveOpen } from '../live-open-intent.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const wall = vi.hoisted(() => ({ open: (_id: number): void => undefined }))
vi.mock('../../grid-embed/GridLiveEmbed.js', () => ({
  GridLiveEmbed: (props: { onTileOpen: (id: number) => void }) => {
    wall.open = props.onTileOpen
    return null
  },
}))

/** Whether the waiting press is gone; one still there is put back as it was. */
function takeLiveOpenIsEmpty(): boolean {
  const waiting = takeLiveOpen(7)
  if (waiting !== null) noteLiveOpen(waiting.deviceId, waiting.origin, waiting.atMs)
  return waiting === null
}

const liveOpenLines = (info: { mock: { calls: unknown[][] } }): unknown[] =>
  info.mock.calls.filter((call) => call[0] === 'live:open').map((call) => call[2])

const CAMERA = { id: 7, name: 'Front gate', type: 'camera', isCamera: true, online: true, disabled: false }

beforeEach(() => void takeLiveOpen(7))
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('where an opening came from', () => {
  it('a link the system opened the app with', () => {
    redirectSystemPath({ path: 'https://viewer.dominevo.app/camera/7', initial: true })
    expect(takeLiveOpen(7)?.origin).toBe('link')
  })

  it('a tapped notification, noted before the screen is asked for', () => {
    const seen: Array<string | undefined> = []
    routeNotificationUrl('https://viewer.dominevo.app/camera/7', {
      applyIncomingLink: () => undefined,
      navigate: () => void seen.push(takeLiveOpen(7)?.origin),
      openExternal: () => undefined,
    })
    expect(seen).toEqual(['notification'])
  })

  it('a card in the camera list', async () => {
    mountScreen(React.createElement(CamerasScreen), {
      hub: { 'deviceManager.listAll': [{ ...CAMERA, features: [] }] },
    })
    const name = (await screen.findAllByText('Front gate'))[0]
    if (name === undefined) throw new Error('no card on screen')
    act(() => void fireEvent.click(name))
    expect(takeLiveOpen(7)?.origin).toBe('list')
  })

  it('a tile of a wall', async () => {
    useGridStore.setState({ grids: [{ id: 'g1', name: 'Wall', serverId: TEST_SERVER_ID, cameraIds: [7] }], hydrated: true })
    mountScreen(React.createElement(GridViewScreen, { gridId: 'g1', tab: { fullscreen: false, onToggleFullscreen: () => undefined } }), {
      hub: { 'deviceManager.listAll': [{ ...CAMERA, features: [] }] },
    })
    await act(async () => undefined)
    await act(async () => undefined)
    act(() => wall.open(7))
    expect(takeLiveOpen(7)?.origin).toBe('grid')
  })
})

describe('a sleeping camera, held on its poster', () => {
  it('ends the press that opened the screen; play is a press of its own', async () => {
    const info = vi.spyOn(log, 'info')
    noteLiveOpen(7, 'list')
    const { container } = mountScreen(React.createElement(CameraDetailScreen, { deviceId: 7 }), {
      hub: {
        'deviceManager.listAll': [{ ...CAMERA, features: ['battery-operated'] }],
        'battery.getStatus': { percentage: 80, charging: 'none', sleeping: true, lastUpdated: Date.now() },
      },
    })
    await waitFor(() => expect(takeLiveOpenIsEmpty()).toBe(true))
    expect(container.querySelector('[data-testid="stub-WebView"]')).toBeNull()
    act(() => void fireEvent.click(screen.getAllByLabelText('Play')[0] ?? container))
    await waitFor(() => expect(container.querySelector('[data-testid="stub-WebView"]')).not.toBeNull())
    cleanup()
    expect(liveOpenLines(info)).toMatchObject([{ deviceId: 7, origin: 'play', clock: 'tap', power: 'battery', outcome: 'closed' }])
  })
})

it('a notification for the camera already open is not charged for the go-live that comes later', async () => {
  const info = vi.spyOn(log, 'info')
  mountScreen(React.createElement(CameraDetailScreen, { deviceId: 7, initialSeekMs: Date.now() - 600_000 }), {
    hub: { 'deviceManager.listAll': [{ ...CAMERA, features: [] }] },
  })
  await act(async () => undefined)
  act(() => emitWebViewMessage({ type: 'state', state: 'playing', deviceId: 7 }))
  act(() => emitWebViewMessage({ type: 'recState', state: 'playing' }))
  noteLiveOpen(7, 'notification')
  act(() => void fireEvent.click(screen.getByLabelText(i18n.t('v2.theater.goToLive'))))
  await act(async () => undefined)
  cleanup()
  expect(liveOpenLines(info)).toMatchObject([
    { origin: 'unknown', view: 'recorded', outcome: 'playing' },
    { origin: 'unknown', clock: 'mount', view: 'live' },
  ])
})
