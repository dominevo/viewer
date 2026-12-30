/**
 * @vitest-environment jsdom
 *
 * `useKitDeviceChanges` (planning#1696): an app is told that its devices changed, from the events the viewer already
 * receives, and once that all may have changed when events were missed. Real connection, real SDK, faked socket.
 */
import { act, cleanup } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useKitDeviceChanges } from '../kit-device-changes.js'
import { installFakeHub, mountOnHub, type FakeHub, type Rig } from './kit-wire-rig.js'

const STATE = 'device.state-changed'

function Tile({ ids, changed }: { readonly ids: readonly number[]; readonly changed: (ids: readonly number[]) => void }): null {
  useKitDeviceChanges(ids, changed)
  return null
}
const tile = (ids: readonly number[], changed: (ids: readonly number[]) => void, key = 'tile'): React.ReactElement =>
  React.createElement(Tile, { key, ids, changed })

const wait = (ms: number): Promise<void> => act(async () => new Promise((resolve) => setTimeout(resolve, ms)))
/** Past the window events are grouped in. */
const settle = (): Promise<void> => wait(450)

let hub: FakeHub
let rig: Rig

async function mounted(child: React.ReactNode): Promise<void> {
  // Mounted once the hub answers, as a page of an app is.
  rig = mountOnHub(null)
  await vi.waitFor(() => expect(rig.connection().state).toBe('connected'))
  rig.rerender(child)
  await vi.waitFor(() => expect(hub.subscriptions(STATE)).toBe(1))
}

async function emit(category: string, data: Record<string, unknown>): Promise<void> {
  await act(async () => {
    hub.emit(category, data)
  })
}

const state = (deviceId: number, slice: Record<string, unknown>, capName = 'switch'): Record<string, unknown> => ({ deviceId, capName, slice })

beforeEach(() => {
  hub = installFakeHub()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('useKitDeviceChanges', () => {
  it('tells a burst once, with the devices of the app that changed', async () => {
    const changed = vi.fn()
    await mounted(tile([1, 2, 3], changed))
    await emit(STATE, state(2, { on: true }))
    await emit(STATE, state(1, { on: true }))
    await emit(STATE, state(9, { on: true }))
    await emit(STATE, state(2, { on: false }))
    await settle()
    expect(changed.mock.calls).toEqual([[[2, 1]]])
  })

  it('does not wait for a device that never stops', async () => {
    const changed = vi.fn()
    await mounted(tile([1], changed))
    for (let i = 0; i < 8; i += 1) {
      await emit(STATE, state(1, { level: i }))
      await wait(100)
    }
    expect(changed.mock.calls.length).toBeGreaterThanOrEqual(1)
  })

  it('hears a change of the device itself too', async () => {
    const changed = vi.fn()
    await mounted(tile([4, 5], changed))
    await vi.waitFor(() => expect(hub.subscriptions('device.disabled')).toBe(1))
    await emit('device.meta-changed', { deviceId: 4, field: 'name' })
    await emit('device.disabled', { deviceId: 5 })
    await settle()
    expect(changed.mock.calls).toEqual([[[4, 5]]])
  })

  it('says nothing for a slice that changed only in when it was read, nor for the audio meter', async () => {
    const changed = vi.fn()
    await mounted(tile([1], changed))
    await emit(STATE, state(1, { on: true, lastFetchedAt: 1 }))
    await settle()
    await emit(STATE, state(1, { on: true, lastFetchedAt: 2 }))
    await emit(STATE, state(1, { dbfs: -20 }, 'audio-metrics'))
    await settle()
    expect(changed).toHaveBeenCalledTimes(1)
  })

  it('keeps its subscription when the list is a new array, and follows a new list', async () => {
    const changed = vi.fn()
    await mounted(tile([1], changed))
    const subscribe = vi.spyOn(rig.connection().controller.getSystem()!, 'subscribeEvent')
    rig.rerender(tile([1], changed))
    rig.rerender(tile([2], changed))
    await emit(STATE, state(1, { on: true }))
    await emit(STATE, state(2, { on: true }))
    await settle()
    expect(subscribe).not.toHaveBeenCalled()
    expect(changed.mock.calls).toEqual([[[2]]])
  })

  it('does not tell of a device that left the list while its change waited', async () => {
    const changed = vi.fn()
    await mounted(tile([1, 2], changed))
    await emit(STATE, state(1, { on: true }))
    await wait(20)
    rig.rerender(tile([2], changed))
    await settle()
    expect(changed).not.toHaveBeenCalled()
  })

  it('calls the newest function', async () => {
    const first = vi.fn()
    const second = vi.fn()
    await mounted(tile([1], first))
    await emit(STATE, state(1, { on: true }))
    await wait(20)
    rig.rerender(tile([1], second))
    await settle()
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('tells two hooks of one device, over one subscription', async () => {
    const first = vi.fn()
    const second = vi.fn()
    await mounted([tile([1], first, 'a'), tile([1], second, 'b')])
    await emit(STATE, state(1, { on: true }))
    await settle()
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(1)
    expect(hub.subscriptions(STATE)).toBe(1)
  })

  it('says that all may have changed to a page mounted before the hub answered, and nothing to one mounted after', async () => {
    const early = vi.fn()
    rig = mountOnHub(tile([1, 2], early))
    await vi.waitFor(() => expect(rig.connection().state).toBe('connected'))
    await settle()
    expect(early.mock.calls).toEqual([[[1, 2]]])
    const late = vi.fn()
    rig.rerender([tile([1, 2], early), tile([1], late, 'late')])
    await settle()
    expect(late).not.toHaveBeenCalled()
  })

  it('says once that all may have changed after the app was away', async () => {
    const changed = vi.fn()
    await mounted(tile([1, 2], changed))
    await act(async () => {
      rig.connection().controller.suspendForBackground()
    })
    await wait(50)
    await act(async () => {
      await rig.connection().controller.handleForeground(60_000)
    })
    await vi.waitFor(() => expect(rig.connection().state).toBe('connected'))
    await settle()
    expect(changed.mock.calls).toEqual([[[1, 2]]])
    await vi.waitFor(() => expect(hub.subscriptions(STATE)).toBe(1))
    await emit(STATE, state(2, { on: true }))
    await settle()
    expect(changed.mock.calls).toEqual([[[1, 2]], [[2]]])
  })

  it('says once that all may have changed when the socket came back', async () => {
    const changed = vi.fn()
    await mounted(tile([1, 2], changed))
    await act(async () => {
      hub.drop()
    })
    await vi.waitFor(() => expect(rig.connection().state).not.toBe('connected'))
    await vi.waitFor(() => expect(rig.connection().state).toBe('connected'), { timeout: 8_000 })
    await settle()
    expect(changed.mock.calls).toEqual([[[1, 2]]])
  }, 15_000)

  it('says nothing after it is gone', async () => {
    const changed = vi.fn()
    await mounted(tile([1], changed))
    await emit(STATE, state(1, { on: true }))
    await wait(20)
    rig.rerender(null)
    await settle()
    expect(changed).not.toHaveBeenCalled()
  })
})
