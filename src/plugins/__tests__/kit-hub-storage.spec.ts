/**
 * @vitest-environment jsdom
 */
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { KvStore } from '../../connection/server-store.js'
import { KIT_HUB_STORAGE_KEY_PREFIX, createKitHubStorage, kitHubStorageKey } from '../kit-storage-model.js'
import { useKitHubStorage } from '../kit-hub-storage.js'

function memory(): KvStore & { readonly data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: async (k) => data.get(k) ?? null,
    setItem: async (k, v) => void data.set(k, v),
    removeItem: async (k) => void data.delete(k),
  }
}

/** A store whose reads and writes finish later, in the order they were asked but with time to interleave. */
function slow(kv: KvStore): KvStore {
  const later = <T,>(value: () => Promise<T>): Promise<T> => new Promise((resolve, reject) => setTimeout(() => value().then(resolve, reject), 5))
  return { getItem: (k) => later(() => kv.getItem(k)), setItem: (k, v) => later(() => kv.setItem(k, v)), removeItem: (k) => later(() => kv.removeItem(k)) }
}

describe('hub-level kit storage', () => {
  it('keys by hub and namespace only, percent-encoded so a colon cannot move a boundary', () => {
    expect(kitHubStorageKey('hub-a', 'calendar', 'prefs')).toBe(`${KIT_HUB_STORAGE_KEY_PREFIX}hub-a:calendar:prefs`)
    expect(kitHubStorageKey('a:b', 'c', 'd')).not.toBe(kitHubStorageKey('a', 'b:c', 'd'))
  })

  it('is not ready without a hub, and rejects every call', async () => {
    const store = createKitHubStorage(memory(), null, 'calendar')
    expect(store.ready).toBe(false)
    await expect(store.getItem('prefs')).rejects.toThrow(/not ready/)
    await expect(store.setItem('prefs', '{}')).rejects.toThrow(/not ready/)
  })

  it('keeps two hubs and two namespaces apart', async () => {
    const kv = memory()
    await createKitHubStorage(kv, 'hub-a', 'calendar').setItem('prefs', 'A')
    expect(await createKitHubStorage(kv, 'hub-b', 'calendar').getItem('prefs')).toBeNull()
    expect(await createKitHubStorage(kv, 'hub-a', 'other').getItem('prefs')).toBeNull()
    expect(await createKitHubStorage(kv, 'hub-a', 'calendar').getItem('prefs')).toBe('A')
  })

  const legacy = [{ namespace: 'calendar', key: 'prefs', legacyKeyOf: (serverId: string) => `old.prefs@${serverId}` }]

  it('adopts the legacy value once: removed stays removed, the legacy copy is left for the built-in screen', async () => {
    const kv = memory()
    kv.data.set('old.prefs@hub-a', 'LEGACY')
    const store = createKitHubStorage(kv, 'hub-a', 'calendar', legacy)
    expect(await store.getItem('prefs')).toBe('LEGACY')
    await store.removeItem('prefs')
    expect(await store.getItem('prefs')).toBeNull()
    expect(await createKitHubStorage(kv, 'hub-a', 'calendar', legacy).getItem('prefs')).toBeNull()
    expect(kv.data.get('old.prefs@hub-a')).toBe('LEGACY')
  })

  it('a remove that is never followed by a read (the app is killed) still keeps the legacy copy from coming back', async () => {
    const kv = memory()
    kv.data.set('old.prefs@hub-a', 'LEGACY')
    await createKitHubStorage(kv, 'hub-a', 'calendar', legacy).removeItem('prefs')
    expect(await createKitHubStorage(kv, 'hub-a', 'calendar', legacy).getItem('prefs')).toBeNull()
  })

  it('a kill between the adoption copy and its marker keeps the adopted value', async () => {
    const kv = memory()
    kv.data.set('old.prefs@hub-a', 'LEGACY')
    const dying: KvStore = { ...kv, setItem: (k, v) => (k.includes('legacy-adopted') ? Promise.reject(new Error('killed')) : kv.setItem(k, v)) }
    await expect(createKitHubStorage(dying, 'hub-a', 'calendar', legacy).getItem('prefs')).rejects.toThrow('killed')
    expect(await createKitHubStorage(kv, 'hub-a', 'calendar', legacy).getItem('prefs')).toBe('LEGACY')
  })

  it('a queued call that rejects fails only its caller, and the next call on the same key still runs', async () => {
    const kv = memory()
    let failNext = true
    const flaky: KvStore = {
      ...kv,
      setItem: async (k, v) => {
        if (failNext) {
          failNext = false
          throw new Error('disk full')
        }
        await kv.setItem(k, v)
      },
    }
    const store = createKitHubStorage(slow(flaky), 'hub-a', 'calendar', legacy)
    const failed = store.setItem('prefs', 'ONE')
    const next = store.setItem('prefs', 'TWO')
    await expect(failed).rejects.toThrow('disk full')
    await next
    expect(await store.getItem('prefs')).toBe('TWO')
  })

  it('a write that lands while the first read is adopting wins, and a remove does too', async () => {
    const kv = memory()
    kv.data.set('old.prefs@hub-a', 'LEGACY')
    const store = createKitHubStorage(slow(kv), 'hub-a', 'calendar', legacy)
    const first = store.getItem('prefs')
    await store.setItem('prefs', 'NEW')
    await first
    expect(await store.getItem('prefs')).toBe('NEW')

    kv.data.clear()
    kv.data.set('old.prefs@hub-a', 'LEGACY')
    const second = createKitHubStorage(slow(kv), 'hub-a', 'calendar', legacy)
    const read = second.getItem('prefs')
    await second.removeItem('prefs')
    await read
    expect(await second.getItem('prefs')).toBeNull()
  })

  it('falls back to the key the built-in screen used, per hub, until the kit key holds a value', async () => {
    const kv = memory()
    kv.data.set('old.prefs@hub-a', 'LEGACY-A')
    const a = createKitHubStorage(kv, 'hub-a', 'calendar', legacy)
    expect(await a.getItem('prefs')).toBe('LEGACY-A')
    expect(await createKitHubStorage(kv, 'hub-b', 'calendar', legacy).getItem('prefs')).toBeNull()
    expect(await createKitHubStorage(kv, 'hub-a', 'calendar', legacy).getItem('other')).toBeNull()
    await a.setItem('prefs', 'NEW')
    expect(await a.getItem('prefs')).toBe('NEW')
    expect(kv.data.get('old.prefs@hub-a')).toBe('LEGACY-A')
  })
})

const ctl = vi.hoisted(() => ({ server: null as { id: string } | null }))
vi.mock('../../app/ServerProvider.js', () => ({ useServer: () => ({ server: ctl.server }) }))
const kvLog = vi.hoisted((): string[] => [])
vi.mock('../../app/kv-async-storage.js', () => ({ asyncKvStore: { getItem: async () => null, setItem: async (k: string) => void kvLog.push(k), removeItem: async () => undefined } }))

afterEach(() => {
  cleanup()
  ctl.server = null
})

describe('useKitHubStorage', () => {
  it('a hub switch is another store: the new hub never reads or writes the old hub\'s entries', async () => {
    ctl.server = { id: 'hub-a' }
    const view = renderHook(() => useKitHubStorage('calendar'))
    const a = view.result.current
    ctl.server = { id: 'hub-b' }
    view.rerender()
    expect(view.result.current).not.toBe(a)
    await view.result.current.setItem('prefs', 'B')
    expect(kvLog).toContain(kitHubStorageKey('hub-b', 'calendar', 'prefs'))
    expect(kvLog).not.toContain(kitHubStorageKey('hub-a', 'calendar', 'prefs'))
    ctl.server = null
    view.rerender()
    expect(view.result.current.ready).toBe(false)
  })

  it('is ready as soon as a hub is bound, with no signed-in user', () => {
    const view = renderHook(() => useKitHubStorage('calendar'))
    expect(view.result.current.ready).toBe(false)
    ctl.server = { id: 'hub-a' }
    view.rerender()
    expect(view.result.current.ready).toBe(true)
  })
})
