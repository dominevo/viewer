/**
 * @vitest-environment jsdom
 *
 * `useKitOpenDevice` (host API 34, planning#1691): an app names a device, the shell picks the page, and only a list that
 * ANSWERED may say the device is not there.
 */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { resetStubConnection, setStubConnection } from '../../testing/connection-stub.js'
import { resetHubStub, setHubResponses } from '../../testing/hub-stub.js'
import { resetRouterStub, routerCalls } from '../../testing/native-stubs/expo-router.js'
import { useAppStore } from '../../apps/app-store.js'
import { deviceCatalogueKey } from '../../accessories/use-device-catalogue.js'
import { KitFrameContext } from '../kit-frame.js'
import { useKitOpenDevice } from '../kit-open-device.js'

vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

const CAMERA = { id: 7, name: 'Front gate', type: 'camera', isCamera: true, online: true }
const LAMP = { id: 12, name: 'Hall lamp', type: 'light', online: true }
const AT = 1_763_000_000_000

let client: QueryClient
const wrapper = ({ children }: { readonly children: React.ReactNode }): React.ReactElement =>
  React.createElement(QueryClientProvider, { client }, React.createElement(KitFrameContext.Provider, { value: { appId: 'media', visible: true } }, children))
const open = () => renderHook(() => useKitOpenDevice(), { wrapper }).result
const pushed = (): readonly unknown[] => routerCalls().filter((c) => c.kind === 'push').map((c) => c.target)
const answered = async (): Promise<void> => {
  await waitFor(() => expect(client.getQueryData(deviceCatalogueKey())).toBeDefined())
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  resetRouterStub()
  resetStubConnection()
  resetHubStub()
  setHubResponses({ 'deviceManager.listAll': [CAMERA, LAMP] })
  useAppStore.setState({ active: { appId: 'media' }, viewerVisit: null })
})
afterEach(() => {
  cleanup()
  client.clear()
})

describe('the shell picks the page', () => {
  it('a camera opens its own page, at the moment asked for', async () => {
    const result = open()
    await answered()
    expect(result.current(7)).toBe('opened')
    expect(result.current(7, { atMs: AT + 0.4 })).toBe('opened')
    expect(pushed()).toEqual(['/camera/7', `/camera/7?at=${String(AT)}`])
  })

  it.each([Number.NaN, Number.POSITIVE_INFINITY, 0, -5])('a moment that is none (%s) opens the camera live', async (atMs) => {
    const result = open()
    await answered()
    expect(result.current(7, { atMs })).toBe('opened')
    expect(pushed()).toEqual(['/camera/7'])
  })

  it('anything else opens the device page, and the moment is ignored', async () => {
    const result = open()
    await answered()
    expect(result.current(12, { atMs: AT })).toBe('opened')
    expect(pushed()).toEqual(['/device/12?name=Hall%20lamp&type=light'])
  })
})

describe('what is not known is not "not there"', () => {
  it('pending until the list answers, and nothing moves', () => {
    const result = open()
    expect(result.current(7)).toBe('pending')
    expect(pushed()).toEqual([])
  })

  it('a failed read stays pending, and the next press asks again', async () => {
    let asked = 0
    setHubResponses({ 'deviceManager.listAll': () => { asked += 1; if (asked === 1) throw new Error('down'); return [CAMERA] } })
    const result = open()
    await waitFor(() => expect(client.getQueryState(deviceCatalogueKey())?.status).toBe('error'))
    act(() => expect(result.current(7)).toBe('pending'))
    // One press is enough: nothing is pressed again until the list is there.
    await waitFor(() => expect(client.getQueryState(deviceCatalogueKey())?.status).toBe('success'))
    expect(asked).toBe(2)
    await waitFor(() => expect(result.current(7)).toBe('opened'))
  })

  it('a list read before answers, also while the hub is out of reach', async () => {
    client.setQueryData(deviceCatalogueKey(), [{ id: 7, name: 'Front gate', type: 'camera', location: null, parentDeviceId: null }])
    setStubConnection({ state: 'disconnected', hasSystem: false })
    const result = open()
    expect(result.current(7)).toBe('opened')
    expect(result.current(99)).toBe('unavailable')
  })

  it('an id the list does not hold is unavailable; an old list is read again for the next press', async () => {
    client.setQueryData(deviceCatalogueKey(), [], { updatedAt: Date.now() - 60 * 60_000 })
    setStubConnection({ state: 'disconnected', hasSystem: false })
    const { result, rerender } = renderHook(() => useKitOpenDevice(), { wrapper })
    setStubConnection({ state: 'connected', hasSystem: true })
    act(() => expect(result.current(7)).toBe('unavailable'))
    rerender()
    await waitFor(() => expect(result.current(7)).toBe('opened'))
  })

  it.each([0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])('an id that names no device (%s) is unavailable even before the list', (id) => {
    expect(open().current(id)).toBe('unavailable')
    expect(pushed()).toEqual([])
  })
})

describe('Back returns to the app', () => {
  it('a camera page is a visit of the app; a device sheet draws over it and is none', async () => {
    const result = open()
    await answered()
    result.current(12)
    expect(useAppStore.getState().viewerVisit).toBeNull()
    result.current(7)
    expect(useAppStore.getState().viewerVisit).toEqual({ appId: 'media', pages: [], opened: false })
    expect(useAppStore.getState().active.appId).toBe('media')
  })
})

describe('an app that is not the one on screen', () => {
  it('moves nothing, not even with a function of when it was, and does not say the device is missing', async () => {
    const shown = { visible: true }
    const framed = ({ children }: { readonly children: React.ReactNode }): React.ReactElement =>
      React.createElement(QueryClientProvider, { client }, React.createElement(KitFrameContext.Provider, { value: { appId: 'media', visible: shown.visible } }, children))
    const { result, rerender } = renderHook(() => useKitOpenDevice(), { wrapper: framed })
    await answered()
    await waitFor(() => expect(result.current(99)).toBe('unavailable'))
    const kept = result.current
    shown.visible = false
    rerender()
    for (const openDevice of [kept, result.current]) {
      expect(openDevice(7)).toBe('pending')
      expect(openDevice(12)).toBe('pending')
    }
    expect(pushed()).toEqual([])
    expect(useAppStore.getState().viewerVisit).toBeNull()
  })
})
