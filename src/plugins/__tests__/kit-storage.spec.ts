import { describe, expect, it } from 'vitest'

import type { KvStore } from '../../connection/server-store.js'
import { createKitStorage, kitStorageKey, KIT_STORAGE_KEY_PREFIX } from '../kit-storage-model.js'
import { storageLevelOf } from '../../store/storage-levels.js'

function memory(): KvStore & { readonly data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: async (k) => data.get(k) ?? null,
    setItem: async (k, v) => void data.set(k, v),
    removeItem: async (k) => void data.delete(k),
  }
}

describe('useKitStorage model', () => {
  it('keeps two hubs and two users apart for the same namespace and key', async () => {
    const kv = memory()
    const a = createKitStorage(kv, { serverId: 'hub-a', userId: 'u1' }, 'net')
    const otherHub = createKitStorage(kv, { serverId: 'hub-b', userId: 'u1' }, 'net')
    const otherUser = createKitStorage(kv, { serverId: 'hub-a', userId: 'u2' }, 'net')
    await a.setItem('sessions', 'mine')
    expect(await otherHub.getItem('sessions')).toBeNull()
    expect(await otherUser.getItem('sessions')).toBeNull()
    expect(await a.getItem('sessions')).toBe('mine')
    expect(kv.data.size).toBe(1)
  })

  it('cannot confuse a separator inside a part with the next part', () => {
    const scope = { serverId: 's', userId: 'u' }
    expect(kitStorageKey(scope, 'a:b', 'c')).not.toBe(kitStorageKey(scope, 'a', 'b:c'))
  })

  it('removes an entry and stays inside the declared key family', async () => {
    const kv = memory()
    const store = createKitStorage(kv, { serverId: 's', userId: 'u' }, 'n')
    await store.setItem('k', 'v')
    expect([...kv.data.keys()].every((k) => k.startsWith(KIT_STORAGE_KEY_PREFIX) && storageLevelOf(k) !== undefined)).toBe(true)
    await store.removeItem('k')
    expect(await store.getItem('k')).toBeNull()
  })

  it('is not ready, and every call rejects, until the hub and the user are known', async () => {
    const store = createKitStorage(memory(), null, 'n')
    expect(store.ready).toBe(false)
    await expect(store.getItem('k')).rejects.toThrow(/not ready/)
    await expect(store.setItem('k', 'v')).rejects.toThrow(/not ready/)
  })
})
