/**
 * @vitest-environment jsdom
 *
 * `useKitStorage` wiring: the scope is the hub's `server.id` plus the signed-in `me.id`, and it is
 * unknown (nothing readable, nothing written) until both are. A scope built from the hub URL, or
 * without the user, would share one namespace between two accounts or two hubs.
 */
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { KIT_STORAGE_KEY_PREFIX } from '../kit-storage-model.js'
import { useKitStorage } from '../kit-storage.js'

const ctl = vi.hoisted(() => ({
  server: null as { id: string; url: string } | null,
  me: undefined as { id: string } | undefined,
  data: new Map<string, string>(),
}))

vi.mock('../../app/ServerProvider.js', () => ({ useServer: () => ({ server: ctl.server }) }))
vi.mock('../../data/use-me.js', () => ({ useMe: () => ({ data: ctl.me }) }))
vi.mock('../../app/kv-async-storage.js', () => ({
  asyncKvStore: {
    getItem: async (k: string) => ctl.data.get(k) ?? null,
    setItem: async (k: string, v: string) => void ctl.data.set(k, v),
    removeItem: async (k: string) => void ctl.data.delete(k),
  },
}))

afterEach(() => {
  cleanup()
  ctl.server = null
  ctl.me = undefined
  ctl.data.clear()
})

describe('useKitStorage hook', () => {
  it('is not ready until BOTH the hub and the user are known', async () => {
    ctl.server = { id: 'hub-a', url: 'https://one.test' }
    const view = renderHook(() => useKitStorage('net'))
    expect(view.result.current.ready).toBe(false)
    await expect(view.result.current.setItem('k', 'v')).rejects.toThrow(/not ready/)
    ctl.server = null
    ctl.me = { id: 'u1' }
    view.rerender()
    expect(view.result.current.ready).toBe(false)
    expect(ctl.data.size).toBe(0)
  })

  it('keys by server.id and me.id: another user on the same hub URL is another store', async () => {
    ctl.server = { id: 'hub-a', url: 'https://same.test' }
    ctl.me = { id: 'u1' }
    const view = renderHook(() => useKitStorage('net'))
    await view.result.current.setItem('k', 'one')
    ctl.me = { id: 'u2' }
    view.rerender()
    expect(view.result.current.ready).toBe(true)
    expect(await view.result.current.getItem('k')).toBeNull()
    expect([...ctl.data.keys()]).toEqual([`${KIT_STORAGE_KEY_PREFIX}hub-a:u1:net:k`])
  })

  it('keys by server.id: another hub id on the same URL is another store', async () => {
    ctl.server = { id: 'hub-a', url: 'https://same.test' }
    ctl.me = { id: 'u1' }
    const view = renderHook(() => useKitStorage('net'))
    await view.result.current.setItem('k', 'one')
    ctl.server = { id: 'hub-b', url: 'https://same.test' }
    view.rerender()
    expect(await view.result.current.getItem('k')).toBeNull()
  })
})
