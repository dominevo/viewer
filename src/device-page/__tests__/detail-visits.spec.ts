/**
 * @vitest-environment jsdom
 *
 * Opening, leaving and opening again: where a device's detail starts, when a link's question appears, and what a parked page
 * still asks the hub.
 */
import type { HeroModel } from '@dominevo/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React from 'react'

import { armDeviceCardConfirm, dropDeviceCard, parkDeviceCard, presentDeviceCard } from '../../device-embed/device-card-session.js'
import { DeviceDetailBody } from '../../screens/DeviceDetailBody.js'
import { hubCalls, type HubResponses } from '../../testing/hub-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { garage } from '../fixtures/device-models.js'

vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

const ASKED = 'Open: Sample garage'
const settle = (): Promise<void> => act(async () => void (await new Promise((r) => setTimeout(r, 30))))
let show: (active: boolean) => void = () => undefined
const reads = (): number => hubCalls().length

function Host(): React.JSX.Element {
  const [active, setActive] = React.useState(true)
  show = (next) => act(() => setActive(next))
  return React.createElement(DeviceDetailBody, { deviceId: garage.deviceId, deviceName: garage.name, active })
}
function open(model: HeroModel = garage, hub: HubResponses = {}): void {
  presentDeviceCard({ deviceId: garage.deviceId, deviceName: garage.name, deviceType: 'cover' })
  mountScreen(React.createElement(Host), {
    hub: {
      'auth.me': { id: 'u2', username: 'guest', isAdmin: false },
      'deviceManager.listAll': [{ id: model.deviceId, name: model.name, type: model.type, online: true, features: [] }],
      'heroLayout.getHeroModel': model,
      'deviceTransitions.listTransitions': { transitions: [], nextCursor: null },
      ...hub,
    },
  })
}
const link = (): void => act(() => armDeviceCardConfirm(garage.deviceId, 'garage-open'))

afterEach(() => {
  vi.useRealTimers()
  cleanup()
  dropDeviceCard()
})

describe('a link\'s question', () => {
  it('appears at once over a page opened from the device\'s, not after going back', async () => {
    open()
    fireEvent.click(await screen.findByTestId('device-page-open-history'))
    expect(await screen.findByTestId('device-history-page')).toBeTruthy()
    link()
    expect(await screen.findByText(ASKED)).toBeTruthy()
    expect(screen.queryByTestId('device-history-page')).toBeNull()
  })

  it('leaves with the page, and is not there on the way back', async () => {
    open(garage, { 'cover.open': {} })
    await screen.findByTestId('device-page')
    link()
    await screen.findByText(ASKED)
    act(() => parkDeviceCard())
    show(false)
    await settle()
    expect(screen.queryByText(ASKED)).toBeNull()
    act(() => presentDeviceCard({ deviceId: garage.deviceId, deviceName: garage.name, deviceType: 'cover' }))
    show(true)
    await settle()
    expect(screen.queryByText(ASKED)).toBeNull()
    expect(hubCalls().filter((c) => c.path === 'cover.open')).toEqual([])
  })
})

describe('a new opening', () => {
  it('starts at the device\'s own page', async () => {
    open()
    fireEvent.click(await screen.findByTestId('device-page-open-history'))
    await screen.findByTestId('device-history-page')
    show(false)
    show(true)
    expect(await screen.findByTestId('device-page')).toBeTruthy()
    expect(screen.queryByTestId('device-history-page')).toBeNull()
  })
})

describe('a parked page', () => {
  it('stops its clock and asks the hub nothing more, and reads again when it is back', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const started = vi.spyOn(globalThis, 'setInterval')
    const stopped = vi.spyOn(globalThis, 'clearInterval')
    const running = (): number => {
      const over = new Set<unknown>(stopped.mock.calls.map(([id]) => id))
      return started.mock.results.filter(({ value }) => !over.has(value)).length
    }
    open({ ...garage, timedRun: null })
    await screen.findByTestId('device-page')
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(running()).toBeGreaterThan(0)
    show(false)
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    const before = reads()
    expect(running()).toBe(0)
    await act(() => vi.advanceTimersByTimeAsync(10 * 60_000))
    expect(reads()).toBe(before)
    show(true)
    await waitFor(() => expect(reads()).toBeGreaterThan(before))
    expect(screen.getByTestId('device-page')).toBeTruthy()
  })
})
