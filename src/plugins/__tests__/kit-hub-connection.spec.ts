/**
 * @vitest-environment jsdom
 *
 * `useKitHubConnection` (planning#1696): whether the hub is there, and since when. Real connection, real SDK, faked
 * socket.
 */
import { act, cleanup } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useKitHubConnection, type KitHubConnection } from '../kit-hub-connection.js'
import { installFakeHub, mountOnHub, type FakeHub, type Rig } from './kit-wire-rig.js'

let hub: FakeHub
let rig: Rig
let seen: KitHubConnection[] = []

function App(): null {
  seen.push(useKitHubConnection())
  return null
}
const last = (): KitHubConnection => seen[seen.length - 1]!
const wait = (ms: number): Promise<void> => act(async () => new Promise((resolve) => setTimeout(resolve, ms)))
const connected = (): Promise<void> => vi.waitFor(() => expect(last().status).toBe('connected'), { timeout: 20_000 })

beforeEach(() => {
  hub = installFakeHub()
  seen = []
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('useKitHubConnection', () => {
  it('says connecting, then connected, each since when', async () => {
    const before = Date.now()
    rig = mountOnHub(React.createElement(App))
    expect(seen[0]?.status).toBe('connecting')
    expect(seen[0]!.since).toBeGreaterThanOrEqual(before)
    await connected()
    const at = last()
    expect(at.since).toBeGreaterThanOrEqual(seen[0]!.since)
    await wait(50)
    rig.rerender(React.createElement(App))
    expect(last()).toBe(at)
  })

  it('keeps the moment the hub was lost while it goes from connecting to offline, then says connected again', async () => {
    rig = mountOnHub(React.createElement(App))
    await connected()
    await wait(20)
    const lostAt = Date.now()
    await act(async () => {
      hub.reachable(false)
      hub.drop()
    })
    await vi.waitFor(() => expect(last().status).toBe('connecting'))
    const since = last().since
    expect(since).toBeGreaterThanOrEqual(lostAt)
    await vi.waitFor(() => expect(last().status).toBe('offline'), { timeout: 8_000 })
    expect(last().since).toBe(since)
    hub.reachable(true)
    await connected()
    expect(last().since).toBeGreaterThan(since)
  }, 60_000)

  it('follows the link through a stay in the background', async () => {
    rig = mountOnHub(React.createElement(App))
    await connected()
    const first = last().since
    await wait(20)
    await act(async () => {
      rig.connection().controller.suspendForBackground()
    })
    expect(last().status).toBe('connecting')
    const since = last().since
    expect(since).toBeGreaterThan(first)
    await wait(20)
    await act(async () => {
      await rig.connection().controller.handleForeground(60_000)
    })
    await connected()
    expect(last().since).toBeGreaterThan(since)
  })

  it('tells a part of the page mounted later the same moment', async () => {
    rig = mountOnHub(null)
    await vi.waitFor(() => expect(rig.connection().state).toBe('connected'))
    const since = rig.connection().since
    await wait(30)
    rig.rerender(React.createElement(App))
    expect(last()).toEqual({ status: 'connected', since })
  })
})
