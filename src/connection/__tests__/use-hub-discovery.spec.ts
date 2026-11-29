/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useHubDiscovery } from '../use-hub-discovery.js'
import type { HubBrowser, MdnsService } from '../hub-discovery-model.js'

const HUB: MdnsService = {
  name: 'Home hub',
  host: 'hub.local.',
  port: 443,
  addresses: ['192.168.1.9'],
  txt: { role: 'hub', hubId: 'hub-0123456789abcdef', url: 'https://hub.lan', version: '0.9.1' },
}

function fakeBrowser() {
  const log = { starts: 0, stops: 0 }
  let handlers: Parameters<HubBrowser['start']>[0] | null = null
  const create = (): HubBrowser => ({
    start: (h) => {
      log.starts += 1
      handlers = h
    },
    stop: () => {
      log.stops += 1
    },
  })
  return { log, create, emit: (s: MdnsService) => handlers?.onService(s), fail: () => handlers?.onError(new Error('denied')) }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('useHubDiscovery', () => {
  it('is searching, not "none", until the browse ends; then done and empty', () => {
    const b = fakeBrowser()
    const { result } = renderHook(() => useHubDiscovery({ createBrowser: b.create, timeoutMs: 1000 }))
    expect(result.current.status).toBe('searching')
    act(() => void vi.advanceTimersByTime(1000))
    expect(result.current).toMatchObject({ status: 'done', hubs: [] })
    expect(b.log.stops).toBe(1)
  })

  it('collects hubs while searching and de-duplicates them', () => {
    const b = fakeBrowser()
    const { result } = renderHook(() => useHubDiscovery({ createBrowser: b.create, timeoutMs: 1000 }))
    act(() => {
      b.emit(HUB)
      b.emit(HUB)
    })
    expect(result.current.status).toBe('searching')
    expect(result.current.hubs).toHaveLength(1)
  })

  it('reports a failed search as failed, but keeps hubs found before the error', () => {
    const empty = fakeBrowser()
    const a = renderHook(() => useHubDiscovery({ createBrowser: empty.create }))
    act(() => empty.fail())
    expect(a.result.current.status).toBe('failed')

    const some = fakeBrowser()
    const c = renderHook(() => useHubDiscovery({ createBrowser: some.create }))
    act(() => {
      some.emit(HUB)
      some.fail()
    })
    expect(c.result.current.status).toBe('done')
    expect(c.result.current.hubs).toHaveLength(1)
  })

  it('searchAgain restarts the browse from an empty list', () => {
    const b = fakeBrowser()
    const { result } = renderHook(() => useHubDiscovery({ createBrowser: b.create, timeoutMs: 1000 }))
    act(() => b.emit(HUB))
    act(() => void vi.advanceTimersByTime(1000))
    act(() => result.current.searchAgain())
    expect(b.log.starts).toBe(2)
    expect(result.current).toMatchObject({ status: 'searching', hubs: [] })
  })

  it('stops the browse on unmount', () => {
    const b = fakeBrowser()
    const { unmount } = renderHook(() => useHubDiscovery({ createBrowser: b.create }))
    unmount()
    expect(b.log.stops).toBe(1)
  })

  it('is unsupported where there is no browser (web) or when disabled', () => {
    expect(renderHook(() => useHubDiscovery({ createBrowser: null })).result.current.status).toBe('unsupported')
    const b = fakeBrowser()
    expect(renderHook(() => useHubDiscovery({ createBrowser: b.create, enabled: false })).result.current.status).toBe('unsupported')
    expect(b.log.starts).toBe(0)
  })
})
