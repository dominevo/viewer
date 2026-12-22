/**
 * @vitest-environment jsdom
 *
 * `useKitFeatureRetry` over the REAL `auth.me` query: it joins a read in flight, stays quiet while the hub is not
 * connected, and asks again after a failure.
 */
import { act, cleanup } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { hubCalls } from '../../testing/hub-stub.js'
import { resetStubConnection, setStubConnection } from '../../testing/connection-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { useKitFeature, useKitFeatureRetry } from '../kit-feature.js'

vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

const seen: { state: string; retry: () => void } = { state: '', retry: () => undefined }
function Probe(): null {
  seen.state = useKitFeature('calendars.edit')
  seen.retry = useKitFeatureRetry()
  return null
}
const meCalls = (): number => hubCalls().filter((c) => c.path === 'auth.me').length
const ME = { id: 'u1', username: 'op', isAdmin: true }

afterEach(() => {
  cleanup()
  resetStubConnection()
})

describe('useKitFeatureRetry', () => {
  it('two retries during a slow re-read make one request (the answer already cached, so a cancelling refetch would show)', async () => {
    let slow = false
    let release: (v: unknown) => void = () => undefined
    mountScreen(React.createElement(Probe), { hub: { 'auth.me': () => (slow ? new Promise((resolve) => { release = resolve }) : ME) } })
    await vi.waitFor(() => expect(seen.state).toBe('granted'))
    expect(meCalls()).toBe(1)
    slow = true
    act(() => seen.retry())
    await vi.waitFor(() => expect(meCalls()).toBe(2))
    act(() => { seen.retry(); seen.retry() })
    expect(meCalls()).toBe(2)
    await act(async () => { release(ME) })
  })

  it('while the hub is disconnected it asks nothing and leaves no error', async () => {
    setStubConnection({ state: 'disconnected' })
    mountScreen(React.createElement(Probe), { hub: { 'auth.me': ME } })
    act(() => seen.retry())
    await act(async () => { await Promise.resolve() })
    expect(meCalls()).toBe(0)
    expect(seen.state).toBe('unavailable')
    setStubConnection({ state: 'connected' })
  })

  it('after a failure it asks again and recovers', async () => {
    let fail = true
    mountScreen(React.createElement(Probe), { hub: { 'auth.me': () => { if (fail) throw new Error('boom'); return ME } } })
    await vi.waitFor(() => expect(seen.state).toBe('unavailable'))
    const before = meCalls()
    fail = false
    act(() => seen.retry())
    await vi.waitFor(() => expect(seen.state).toBe('granted'))
    expect(meCalls()).toBe(before + 1)
  })
})
