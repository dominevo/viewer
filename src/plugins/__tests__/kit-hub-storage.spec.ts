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
vi.mock('../../app/kv-async-storage.js', () => ({ asyncKvStore: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined } }))

afterEach(() => {
  cleanup()
  ctl.server = null
})

describe('useKitHubStorage', () => {
  it('is ready as soon as a hub is bound, with no signed-in user', () => {
    const view = renderHook(() => useKitHubStorage('calendar'))
    expect(view.result.current.ready).toBe(false)
    ctl.server = { id: 'hub-a' }
    view.rerender()
    expect(view.result.current.ready).toBe(true)
  })
})
