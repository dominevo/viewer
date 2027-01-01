/**
 * @vitest-environment jsdom
 *
 * The camera the person has not closed, followed by the real watcher in the real tree.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup } from '@testing-library/react'
import React from 'react'

import AsyncStorage from '@react-native-async-storage/async-storage'
import { mountScreen, TEST_SERVER_ID } from '../../testing/mount.js'
import { scopedStorageKey } from '../../store/server-scope.js'
import { useLastCameraStore } from '../../store/last-camera-store.js'
import { LAST_CAMERA_STORAGE_KEY } from '../last-camera.js'

import { LastCameraWatcher } from '../LastCameraBridge.js'

/** The mounted harness's hub copy of the remembered camera (`server-scope.ts`). */
const KEY = scopedStorageKey(LAST_CAMERA_STORAGE_KEY, TEST_SERVER_ID)

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

beforeEach(async () => {
  await AsyncStorage.clear()
})

afterEach(() => {
  cleanup()
  useLastCameraStore.setState({ current: null, hydrated: false, serverId: TEST_SERVER_ID })
})

/** Microtask flushes, for the cases where there is nothing to wait FOR. */
async function settle(): Promise<void> {
  for (let i = 0; i < 12; i += 1) {
    await act(async () => undefined)
  }
}

describe('the memory follows the operator', () => {
  async function navigateTo(pathname: string): Promise<void> {
    mountScreen(React.createElement(LastCameraWatcher), { hub: {}, pathname })
    await settle()
  }

  it('opening a single stream stores that camera', async () => {
    useLastCameraStore.setState({ current: null, hydrated: true, serverId: TEST_SERVER_ID })
    await navigateTo('/camera/5')
    expect(await AsyncStorage.getItem(KEY)).toBe('5')
  })

  it('going to another page KEEPS it — leaving is not finishing', async () => {
    // Revised 2026-09-04. This asserted CLEAR and called it "the whole
    // semantics"; it was also why pressing Cameras from Grids could never
    // return the operator to the camera they had been watching — the value was
    // gone the moment they navigated away.
    await AsyncStorage.setItem(KEY, '5')
    useLastCameraStore.setState({ current: 5, hydrated: true, serverId: TEST_SERVER_ID })
    await navigateTo('/events')
    expect(await AsyncStorage.getItem(KEY)).toBe('5')
  })

  it('and an explicit forget() is what clears it', async () => {
    // The two gestures that mean "done with this camera": backing out, and
    // pressing Cameras while already on one.
    await AsyncStorage.setItem(KEY, '5')
    useLastCameraStore.setState({ current: 5, hydrated: true, serverId: TEST_SERVER_ID })
    useLastCameraStore.getState().forget()
    await vi.waitFor(async () => {
      expect(await AsyncStorage.getItem(KEY)).toBeNull()
    })
  })

  it('and it writes NOTHING before the previous session has been read back', async () => {
    // The load-bearing gate. Until hydrate has captured the previous session's
    // value, ANY write is a write over something nobody has read yet — and the
    // feature would then work only when the disk read happened to win the race.
    //
    // Exercised with a navigation that WOULD write (a camera, not a page):
    // asserting on a page here proves nothing, because clearing an
    // already-empty memory is deduped away and looks identical to the gate
    // holding.
    await AsyncStorage.setItem(KEY, '5')
    useLastCameraStore.setState({ current: null, hydrated: false, serverId: TEST_SERVER_ID })
    await navigateTo('/camera/9')
    expect(await AsyncStorage.getItem(KEY)).toBe('5')
    expect(useLastCameraStore.getState().current).toBeNull()
  })

  it('a real hydrate then finds that value, and the list does not disturb it', async () => {
    await AsyncStorage.setItem(KEY, '5')
    useLastCameraStore.setState({ current: null, hydrated: false, serverId: TEST_SERVER_ID })
    await act(async () => {
      await useLastCameraStore.getState().hydrate()
    })
    expect(useLastCameraStore.getState().current).toBe(5)
    await navigateTo('/cameras')
    expect(await AsyncStorage.getItem(KEY)).toBe('5')
  })
})
