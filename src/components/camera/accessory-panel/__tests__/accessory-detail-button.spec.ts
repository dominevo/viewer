// @vitest-environment jsdom
/** The detail button on a device row opens the full-screen device detail. */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'

import { mountScreen } from '../../../../testing/mount.js'
import { routerCalls } from '../../../../testing/native-stubs/expo-router.js'
import { measureRowLists } from '../../../../testing/row-list-layout.js'
import { AccessoryDeviceList } from '../AccessoryDeviceList.js'

// The stand-in hub has no designs endpoint: fail fast so the present row draws at once.
vi.mock('../../../../device-levels/level-retry.js', () => ({ LEVEL_RETRY: { retry: false } }))
vi.mock('../../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../../testing/connection-stub.js')).connectionStubModule(),
)

const HUB = {
  'deviceManager.listAll': (input?: unknown) =>
    typeof input === 'object' && input !== null && (input as { isCamera?: boolean }).isCamera === true
      ? [{ id: 101, name: 'Front door', type: 'camera', online: true, isCamera: true, features: [] }]
      : [{ id: 900, type: 'light', online: true }],
  'deviceManager.getLinkedDevices': {
    mode: 'manual',
    devices: [{ deviceId: 900, name: 'Faretto', location: null, features: ['on'] }],
  },
}

afterEach(() => cleanup())

describe('the row opens the device detail', () => {
  it('with no host panel, pushes /device/<id> with the name and type', async () => {
    mountScreen(
      React.createElement(AccessoryDeviceList, { deviceId: 101, cameraName: 'Front door', editing: false}),
      { hub: HUB },
    )
    await measureRowLists()
    fireEvent.click((await screen.findAllByLabelText('Details of Faretto'))[0]!)
    await waitFor(() => expect(routerCalls().some((c) => c.kind === 'push')).toBe(true))
    expect(routerCalls().find((c) => c.kind === 'push')?.target).toBe('/device/900?name=Faretto&type=light')
  })

  it('inside a panel, hands the row to the host: no route, no close', async () => {
    const opened: number[] = []
    mountScreen(
      React.createElement(AccessoryDeviceList, {
        deviceId: 101,
        cameraName: 'Front door',
        editing: false,
        onOpenDetails: (row) => { opened.push(row.device.id) },
      }),
      { hub: HUB },
    )
    await measureRowLists()
    fireEvent.click((await screen.findAllByLabelText('Details of Faretto'))[0]!)
    await waitFor(() => expect(opened).toEqual([900]))
    expect(routerCalls().some((c) => c.kind === 'push')).toBe(false)
  })

  it('is not offered while editing the list', async () => {
    mountScreen(
      React.createElement(AccessoryDeviceList, { deviceId: 101, cameraName: 'Front door', editing: true }),
      { hub: HUB },
    )
    await screen.findByLabelText(/^Customise Faretto/)
    expect(screen.queryAllByLabelText('Details of Faretto')).toHaveLength(0)
  })
})
