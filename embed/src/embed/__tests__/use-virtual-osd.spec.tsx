import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, renderHook, waitFor, act } from '@testing-library/react'
import type { System } from '@dominevo/sdk'
import { VIRTUAL_OSD_CHANGED_EVENT, VIRTUAL_OSD_REFRESH_MS } from '../virtual-osd'

type Listener = (evt: { data?: { deviceId?: number } }) => void
const listeners = new Map<string, Listener>()
vi.mock('@dominevo/ui-library', () => ({
  useLiveEvent: (category: string, cb: Listener) => {
    listeners.set(category, cb)
  },
}))
vi.mock('../host-bridge', () => ({ emitHost: () => undefined }))

import { useVirtualOsd } from '../use-virtual-osd'

const systemWith = (query: (input: unknown) => Promise<unknown>): System =>
  Object.assign(Object.create(null), { trpcClient: { osdManager: { getVirtualOsd: { query } } } })

beforeEach(() => {
  listeners.clear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('useVirtualOsd', () => {
  it('reads the camera lines on mount', async () => {
    const query = vi.fn(async () => ({ lines: [{ id: 'a', text: '21 °C', position: 'top-left' }] }))
    const system = systemWith(query)
    const { result } = renderHook(() => useVirtualOsd(system, 7))
    await waitFor(() => expect(result.current).toHaveLength(1))
    expect(query).toHaveBeenCalledWith({ deviceId: 7 })
    expect(result.current[0]?.text).toBe('21 °C')
  })

  it('refetches when the change event names this camera, and only then', async () => {
    let text = 'one'
    const query = vi.fn(async () => ({ lines: [{ id: 'a', text, position: 'top-left' }] }))
    const system = systemWith(query)
    const { result } = renderHook(() => useVirtualOsd(system, 7))
    await waitFor(() => expect(result.current[0]?.text).toBe('one'))
    text = 'two'
    act(() => listeners.get(VIRTUAL_OSD_CHANGED_EVENT)?.({ data: { deviceId: 8 } }))
    expect(query).toHaveBeenCalledTimes(1)
    act(() => listeners.get(VIRTUAL_OSD_CHANGED_EVENT)?.({ data: { deviceId: 7 } }))
    await waitFor(() => expect(result.current[0]?.text).toBe('two'))
  })

  it('refetches on the timer, at most every 30 s, in case an event was dropped', async () => {
    expect(VIRTUAL_OSD_REFRESH_MS).toBeLessThanOrEqual(30_000)
    vi.useFakeTimers()
    const query = vi.fn(async () => ({ lines: [] }))
    const system = systemWith(query)
    renderHook(() => useVirtualOsd(system, 7))
    await vi.advanceTimersByTimeAsync(0)
    expect(query).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(VIRTUAL_OSD_REFRESH_MS)
    expect(query).toHaveBeenCalledTimes(2)
  })

  it('a failed read keeps the lines on screen', async () => {
    let fail = false
    const query = vi.fn(async () => {
      if (fail) throw new Error('boom')
      return { lines: [{ id: 'a', text: 'kept', position: 'top-left' }] }
    })
    const system = systemWith(query)
    const { result } = renderHook(() => useVirtualOsd(system, 7))
    await waitFor(() => expect(result.current).toHaveLength(1))
    fail = true
    act(() => listeners.get(VIRTUAL_OSD_CHANGED_EVENT)?.({ data: { deviceId: 7 } }))
    await waitFor(() => expect(query).toHaveBeenCalledTimes(2))
    expect(result.current[0]?.text).toBe('kept')
  })

  it('an answer with no lines clears them (the layer was removed)', async () => {
    let lines: unknown[] = [{ id: 'a', text: 'x', position: 'top-left' }]
    const query = vi.fn(async () => ({ lines }))
    const system = systemWith(query)
    const { result } = renderHook(() => useVirtualOsd(system, 7))
    await waitFor(() => expect(result.current).toHaveLength(1))
    lines = []
    act(() => listeners.get(VIRTUAL_OSD_CHANGED_EVENT)?.({ data: { deviceId: 7 } }))
    await waitFor(() => expect(result.current).toHaveLength(0))
  })
})
