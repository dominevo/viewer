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
    expect(result.current?.[0]?.text).toBe('21 °C')
  })

  it('refetches when the change event names this camera, and only then', async () => {
    let text = 'one'
    const query = vi.fn(async () => ({ lines: [{ id: 'a', text, position: 'top-left' }] }))
    const system = systemWith(query)
    const { result } = renderHook(() => useVirtualOsd(system, 7))
    await waitFor(() => expect(result.current?.[0]?.text).toBe('one'))
    text = 'two'
    act(() => listeners.get(VIRTUAL_OSD_CHANGED_EVENT)?.({ data: { deviceId: 8 } }))
    expect(query).toHaveBeenCalledTimes(1)
    act(() => listeners.get(VIRTUAL_OSD_CHANGED_EVENT)?.({ data: { deviceId: 7 } }))
    await waitFor(() => expect(result.current?.[0]?.text).toBe('two'))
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
    expect(result.current?.[0]?.text).toBe('kept')
  })

  it('is null until the hub answers, and stays null when the first read fails (D315)', async () => {
    const query = vi.fn(async () => {
      throw new Error('down')
    })
    const system = systemWith(query)
    const { result } = renderHook(() => useVirtualOsd(system, 7))
    expect(result.current).toBeNull()
    await waitFor(() => expect(query).toHaveBeenCalled())
    expect(result.current).toBeNull()
  })

  it('is null while the first read never answers, and [] once the hub answers empty', async () => {
    let answer: (v: unknown) => void = () => undefined
    const query = vi.fn(() => new Promise<unknown>((r) => (answer = r)))
    const system = systemWith(query)
    const { result } = renderHook(() => useVirtualOsd(system, 7))
    expect(result.current).toBeNull()
    act(() => answer({ lines: [] }))
    await waitFor(() => expect(result.current).toEqual([]))
  })

  it('a stale camera answer never overwrites the current camera (deviceId switch)', async () => {
    const pending = new Map<number, (v: unknown) => void>()
    const query = vi.fn(
      (input: unknown) =>
        new Promise<unknown>((r) => {
          const id = typeof input === 'object' && input !== null ? Reflect.get(input, 'deviceId') : undefined
          if (typeof id === 'number') pending.set(id, r)
        }),
    )
    const system = systemWith(query)
    const { result, rerender } = renderHook(({ id }) => useVirtualOsd(system, id), { initialProps: { id: 1 } })
    rerender({ id: 2 })
    await act(async () => pending.get(2)?.({ lines: [{ id: 'b', text: 'two', position: 'top-left' }] }))
    await act(async () => pending.get(1)?.({ lines: [{ id: 'a', text: 'one', position: 'top-left' }] }))
    expect(result.current?.[0]?.text).toBe('two')
  })

  it('an older overlapping read (event vs timer) never overwrites the newer one', async () => {
    const resolvers: Array<(v: unknown) => void> = []
    const query = vi.fn(() => new Promise<unknown>((r) => resolvers.push(r)))
    const system = systemWith(query)
    const { result } = renderHook(() => useVirtualOsd(system, 7))
    act(() => listeners.get(VIRTUAL_OSD_CHANGED_EVENT)?.({ data: { deviceId: 7 } }))
    expect(resolvers).toHaveLength(2)
    act(() => resolvers[1]?.({ lines: [{ id: 'a', text: 'new', position: 'top-left' }] }))
    await waitFor(() => expect(result.current?.[0]?.text).toBe('new'))
    act(() => resolvers[0]?.({ lines: [{ id: 'a', text: 'old', position: 'top-left' }] }))
    await new Promise((r) => setTimeout(r, 20))
    expect(result.current?.[0]?.text).toBe('new')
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
