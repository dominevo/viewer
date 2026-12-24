/**
 * @vitest-environment jsdom
 *
 * The account copies of one hub when its person's session ends (planning#1558):
 * what the hub holds goes with its bookkeeping, what never reached a hub stays,
 * and no other hub's part is touched.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CAMERA_PREFS_STORAGE_KEY } from '../../store/camera-prefs-store.js'
import { scopedStorageKey, useServerScopeStore } from '../../store/server-scope.js'
import { WIDGET_DESIGNS_STORAGE_KEY } from '../../store/widget-designs-store.js'
import { ACCOUNT_SYNC_META_KEY, type AccountSync } from '../account-settings-sync.js'
import { useAccountSyncStore } from '../account-sync-store.js'
import { ACCOUNT_FLUSH_WAIT_MS, flushAccountEdits, forgetAccountCopies } from '../forget-account-copies.js'

const HUB = 'hub-a'
const OTHER = 'hub-b'
const metaKey = (hub: string): string => scopedStorageKey(ACCOUNT_SYNC_META_KEY, hub)
const camerasKey = (hub: string): string => scopedStorageKey(CAMERA_PREFS_STORAGE_KEY, hub)
const designsKey = (hub: string): string => scopedStorageKey(WIDGET_DESIGNS_STORAGE_KEY, hub)

function fakeSync(flush: () => Promise<void> = () => Promise.resolve()): AccountSync {
  return {
    start: () => Promise.resolve(),
    stop: vi.fn(),
    flush: vi.fn(flush),
    poll: () => Promise.resolve(),
    copyFrom: () => Promise.resolve(),
    status: () => useAccountSyncStore.getState().status,
  }
}

beforeEach(async () => {
  await AsyncStorage.clear()
  for (const hub of [HUB, OTHER]) {
    await AsyncStorage.setItem(camerasKey(hub), '{"byId":{},"order":["1"]}')
    await AsyncStorage.setItem(designsKey(hub), '{"designs":[]}')
  }
  await AsyncStorage.setItem(
    metaKey(HUB),
    JSON.stringify({ 'viewer.cameras': { revision: 4, base: {} }, 'viewer.app': { revision: 2, base: {} } }),
  )
  await AsyncStorage.setItem(metaKey(OTHER), JSON.stringify({ 'viewer.cameras': { revision: 1, base: {} } }))
})

afterEach(() => {
  useAccountSyncStore.getState().setSync(null)
  useServerScopeStore.setState({ serverId: null })
  vi.useRealTimers()
})

describe('forgetAccountCopies', () => {
  it('drops what the hub holds, with the bookkeeping', async () => {
    await forgetAccountCopies(HUB, 'synced')
    expect(await AsyncStorage.getItem(camerasKey(HUB))).toBeNull()
    expect(await AsyncStorage.getItem(metaKey(HUB))).toBeNull()
  })

  it('keeps a namespace that never reached the hub: it exists nowhere else', async () => {
    await forgetAccountCopies(HUB, 'synced')
    expect(await AsyncStorage.getItem(designsKey(HUB))).not.toBeNull()
  })

  it('drops that one too when somebody else signs in', async () => {
    await forgetAccountCopies(HUB, 'everything')
    expect(await AsyncStorage.getItem(designsKey(HUB))).toBeNull()
  })

  it('leaves another hub alone', async () => {
    await forgetAccountCopies(HUB, 'everything')
    expect(await AsyncStorage.getItem(camerasKey(OTHER))).not.toBeNull()
    expect(await AsyncStorage.getItem(metaKey(OTHER))).not.toBeNull()
  })

  it('stops the running sync of that hub, and only of that hub', async () => {
    const sync = fakeSync()
    useAccountSyncStore.getState().setSync(sync)
    useServerScopeStore.setState({ serverId: OTHER })
    await forgetAccountCopies(HUB, 'synced')
    expect(sync.stop).not.toHaveBeenCalled()
    useServerScopeStore.setState({ serverId: HUB })
    await forgetAccountCopies(HUB, 'synced')
    expect(sync.stop).toHaveBeenCalledTimes(1)
  })
})

describe('flushAccountEdits', () => {
  it('sends what is waiting', async () => {
    const sync = fakeSync()
    useAccountSyncStore.getState().setSync(sync)
    await flushAccountEdits()
    expect(sync.flush).toHaveBeenCalledTimes(1)
  })

  it('does not hold a sign-out on a hub that never answers', async () => {
    vi.useFakeTimers()
    useAccountSyncStore.getState().setSync(fakeSync(() => new Promise(() => undefined)))
    let done = false
    void flushAccountEdits().then(() => (done = true))
    await vi.advanceTimersByTimeAsync(ACCOUNT_FLUSH_WAIT_MS)
    expect(done).toBe(true)
  })
})
