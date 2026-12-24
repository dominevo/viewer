/**
 * @vitest-environment jsdom
 *
 * The frame host keeps ONE plugin frame mounted (hidden) when its app opted in and the user switches
 * app, and releases it on the bound, a memory warning, or another opted-in app (planning#1247).
 * Without the host change a switch unmounts the frame: the `unmounts` tally below is then 1.
 */
import { act, cleanup } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { emitMemoryWarning } from '../../testing/app-state-control.js'
import { mountScreen } from '../../testing/mount.js'
import { resetStubConnection } from '../../testing/connection-stub.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { setAdminFrameForTest } from '../../shell/admin-frame.js'
import { useAppStore } from '../app-store.js'
import { AppFrames } from '../AppFrames.js'
import { KEPT_FRAME_TTL_MS } from '../kept-frame-model.js'
import { useKeepAliveStore } from '../kept-frame-store.js'
import { resetRouterStub, setTestPathname } from '../../testing/native-stubs/expo-router.js'

const serverCtl = vi.hoisted(() => ({ id: 'hub-a' }))
vi.mock('../../app/ServerProvider.js', async (orig) => {
  const m = await orig<typeof import('../../app/ServerProvider.js')>()
  return { ...m, useServer: () => ({ ...m.useServer(), server: { id: serverCtl.id } as never }) }
})
const catalogCtl = vi.hoisted(() => ({ ids: ['p1', 'p2'] }))
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())
const plugin = (id: string) => ({
  addonId: `addon-${id}`,
  app: { id, label: { key: `apps.${id}`, fallback: id }, entry: { kind: 'rn-plugin', native: 'n.js', web: 'w.js', hostApi: 9, version: '1' } },
})
vi.mock('../../data/use-apps.js', () => ({
  useAppCatalog: () => ({ refetch: () => undefined, catalog: { status: 'answered', apps: catalogCtl.ids.map(plugin) } }),
}))

const tally = vi.hoisted(() => ({ mounts: [] as string[], unmounts: [] as string[], visible: new Map<string, boolean>() }))
vi.mock('../../plugins/PluginAppFrame.js', async () => {
  const { createElement, useEffect } = await import('react')
  return {
    PluginAppFrame: ({ info, visible = true }: { info: { app: { id: string } }; visible?: boolean }) => {
      const id = info.app.id
      tally.visible.set(id, visible)
      useEffect(() => {
        tally.mounts.push(id)
        return () => void tally.unmounts.push(id)
      }, [id])
      return createElement('div', { 'data-testid': `frame-${id}` }, id)
    },
  }
})

/** The host loads the plugin frame lazily: wait for the import before counting mounts. */
const bump = vi.hoisted(() => ({ run: () => undefined as void }))
function Host(): React.ReactElement {
  const [, setN] = React.useState(0)
  bump.run = () => setN((n) => n + 1)
  return React.createElement(AppFrames)
}
/** Re-render the host from the top, as the app does when the server or the catalog changes under it. */
function rerenderHost(): void {
  act(() => bump.run())
}

async function mountHost() {
  const view = mountScreen(React.createElement(Host))
  await act(async () => {
    await vi.dynamicImportSettled()
  })
  return view
}

function open(appId: string | null): void {
  act(() => useAppStore.getState().open({ appId }))
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  resetStubConnection()
  setTestPlatform('web')
  setAdminFrameForTest(false)
  tally.mounts.length = 0
  tally.unmounts.length = 0
  tally.visible.clear()
  serverCtl.id = 'hub-a'
  catalogCtl.ids = ['p1', 'p2']
  useKeepAliveStore.setState({ optedIn: [] })
  useAppStore.setState({ hydrated: true, launchSettled: true, launchPreference: 'last', lastApp: null, active: { appId: 'p1' }, carried: null })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  setAdminFrameForTest(null)
  useKeepAliveStore.setState({ optedIn: [] })
})

describe('AppFrames kept plugin frame', () => {
  it('a shell page over the framed app: visible=false (the page owns Back), still the same mount; visible again after (planning#1267)', async () => {
    resetRouterStub()
    setTestPathname('/cameras')
    await mountHost()
    expect(tally.visible.get('p1')).toBe(true)
    setTestPathname('/general-settings')
    rerenderHost()
    expect(useAppStore.getState().active.appId).toBe('p1')
    expect(tally.visible.get('p1')).toBe(false)
    setTestPathname('/cameras')
    rerenderHost()
    expect(tally.visible.get('p1')).toBe(true)
    expect(tally.mounts).toEqual(['p1'])
    expect(tally.unmounts).toEqual([])
  })

  it('unmounts a frame that did not opt in when the user switches away', async () => {
    await mountHost()
    expect(tally.mounts).toEqual(['p1'])
    open(null)
    expect(tally.unmounts).toEqual(['p1'])
  })

  it('keeps an opted-in frame mounted and hidden, and shows the same mount again', async () => {
    useKeepAliveStore.setState({ optedIn: ['p1'] })
    const view = await mountHost()
    open(null)
    expect(tally.unmounts).toEqual([])
    expect(view.queryByTestId('app-host-plugin-kept')).not.toBeNull()
    expect(tally.visible.get('p1')).toBe(false)
    open('p1')
    expect(tally.mounts).toEqual(['p1'])
    expect(tally.unmounts).toEqual([])
    expect(tally.visible.get('p1')).toBe(true)
    expect(view.queryByTestId('app-host-plugin-kept')).toBeNull()
  })

  it('releases the hidden frame after ten minutes', async () => {
    useKeepAliveStore.setState({ optedIn: ['p1'] })
    await mountHost()
    open(null)
    expect(tally.unmounts).toEqual([])
    act(() => void vi.advanceTimersByTime(KEPT_FRAME_TTL_MS))
    expect(tally.unmounts).toEqual(['p1'])
  })

  it('releases the hidden frame on a memory warning', async () => {
    // Only a phone sends one; a browser has no such signal.
    setTestPlatform('ios')
    useKeepAliveStore.setState({ optedIn: ['p1'] })
    await mountHost()
    open(null)
    expect(tally.unmounts).toEqual([])
    act(() => emitMemoryWarning())
    expect(tally.unmounts).toEqual(['p1'])
  })

  it('releases it when another opted-in app takes the slot', async () => {
    useKeepAliveStore.setState({ optedIn: ['p1', 'p2'] })
    await mountHost()
    open('p2')
    expect(tally.unmounts).toEqual([])
    open(null)
    expect(tally.unmounts).toEqual(['p1'])
    expect(tally.visible.get('p2')).toBe(false)
  })

  it('releases it in the same commit the server changes: the old hub frame is never drawn again', async () => {
    useKeepAliveStore.setState({ optedIn: ['p1'] })
    const view = await mountHost()
    open(null)
    expect(view.queryByTestId('app-host-plugin-kept')).not.toBeNull()
    tally.visible.clear()
    serverCtl.id = 'hub-b'
    rerenderHost()
    // No render of the hidden old-hub frame at all after the switch (an effect-based release draws it once more).
    expect(tally.visible.has('p1')).toBe(false)
    expect(view.queryByTestId('app-host-plugin-kept')).toBeNull()
    expect(tally.unmounts).toEqual(['p1'])
  })

  it('releases it when its app leaves the catalog', async () => {
    useKeepAliveStore.setState({ optedIn: ['p1'] })
    const view = await mountHost()
    open(null)
    expect(tally.unmounts).toEqual([])
    catalogCtl.ids = ['p2']
    rerenderHost()
    expect(tally.unmounts).toEqual(['p1'])
    expect(view.queryByTestId('app-host-plugin-kept')).toBeNull()
  })
})
