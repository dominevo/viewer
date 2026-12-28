/**
 * @vitest-environment jsdom
 *
 * The person's own stop of one camera, over the real hook with only the wire faked (planning#1504).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import React from 'react'

import { emitFocus } from '../../testing/focus-control.js'
import { hubCalls } from '../../testing/hub-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { useMyDeviceStopSwitch } from '../use-my-device-stop.js'

vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

const LIST = 'notificationRules.listMyDeviceStops'
const SET = 'notificationRules.setMyDeviceStop'

function Probe(): React.JSX.Element {
  const stop = useMyDeviceStopSwitch(7)
  return React.createElement(
    'button',
    { 'data-testid': 'probe', onClick: () => stop.setStopped(true) },
    JSON.stringify({ ...stop.state, asked: stop.asked, error: stop.error?.message }),
  )
}
const settle = (): Promise<void> => act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
const shown = (): Record<string, unknown> => JSON.parse(screen.getByTestId('probe').textContent ?? '{}')
async function open(hub: Readonly<Record<string, unknown>>): Promise<void> {
  mountScreen(React.createElement(Probe), { hub })
  await settle()
}
const reads = (): number => hubCalls().filter((call) => call.path === LIST).length

afterEach(cleanup)

describe('what is known of the stop', () => {
  it('a hub without the method is unsupported, whichever way it says so', async () => {
    await open({})
    expect(shown()).toEqual({ kind: 'unsupported' })
    cleanup()
    await open({ [LIST]: () => { throw new Error('provider does not implement "listMyDeviceStops"') } })
    expect(shown()).toEqual({ kind: 'unsupported' })
  })

  it('an addon that is not running, or an answer nobody can read, is a failure: neither on, nor off, nor "older hub"', async () => {
    await open({ [LIST]: () => { throw new Error('Capability "notification-rules" provider not available') } })
    expect(shown()).toEqual({ kind: 'failed' })
    cleanup()
    await open({ [LIST]: { stoppedDeviceIds: 'all' } })
    expect(shown()).toEqual({ kind: 'failed' })
  })

  it('tells the own stop from the switch of an administrator', async () => {
    await open({ [LIST]: { stoppedDeviceIds: [], mutedForAllDeviceIds: [7] } })
    expect(shown()).toEqual({ kind: 'known', stopped: false, mutedForAll: true })
  })

  it('is read again when the screen comes back in front', async () => {
    let stopped: readonly number[] = []
    await open({ [LIST]: () => ({ stoppedDeviceIds: stopped, mutedForAllDeviceIds: [] }) })
    expect(shown()).toMatchObject({ stopped: false })
    stopped = [7]
    act(() => emitFocus())
    await settle()
    expect(shown()).toMatchObject({ stopped: true })
  })
})

describe('the switch', () => {
  it('asks for this camera, reads again, and ends on what the hub holds', async () => {
    let stopped: readonly number[] = []
    await open({
      [LIST]: () => ({ stoppedDeviceIds: stopped, mutedForAllDeviceIds: [] }),
      [SET]: () => { stopped = [7]; return { success: true } },
    })
    const before = reads()
    fireEvent.click(screen.getByTestId('probe'))
    expect(shown()).toMatchObject({ asked: true })
    await settle()
    expect(hubCalls().filter((call) => call.path === SET).map((call) => call.input)).toEqual([{ deviceId: 7, stopped: true }])
    expect(reads()).toBeGreaterThan(before)
    expect(shown()).toEqual({ kind: 'known', stopped: true, mutedForAll: false })
  })

  it('a refused write goes back to the real state and keeps the reason', async () => {
    await open({
      [LIST]: { stoppedDeviceIds: [], mutedForAllDeviceIds: [] },
      [SET]: () => { throw new Error('refused') },
    })
    fireEvent.click(screen.getByTestId('probe'))
    await settle()
    expect(shown()).toEqual({ kind: 'known', stopped: false, mutedForAll: false, error: 'refused' })
  })
})
