/**
 * @vitest-environment jsdom
 *
 * Framed by the admin UI the shell opens the Viewer alone (planning#1055): the launch never settles
 * into another app, and the web-app strip never has an app to name.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import React from 'react'

import { setAdminFrameForTest } from '../../shell/admin-frame.js'
import { mountScreen } from '../../testing/mount.js'
import { resetStubConnection } from '../../testing/connection-stub.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { resetRouterStub, routerCalls, setTestPathname } from '../../testing/native-stubs/expo-router.js'
import { useAppStore } from '../app-store.js'
import { AppHost } from '../AppHost.js'
import { useActiveWebApp } from '../use-shell.js'

vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())
vi.mock('../../data/use-apps.js', () => ({
  useAppCatalog: () => ({
    refetch: () => undefined,
    catalog: {
      status: 'answered',
      apps: [
        { addonId: 'addon-viewer', app: { id: 'viewer', label: { key: 'apps.viewer', fallback: 'Dominevo' }, entry: { kind: 'web', path: '/viewer/dominevo' }, hosted: true } },
        { addonId: 'addon-admin', app: { id: 'admin', label: { key: 'apps.admin', fallback: 'Admin' }, entry: { kind: 'web', path: '/admin' } } },
        { addonId: 'addon-media', app: { id: 'media', label: { key: 'apps.media', fallback: 'Media' }, entry: { kind: 'native', route: '/media' } } },
      ],
    },
  }),
}))

function launchIntoAdmin(): void {
  useAppStore.setState({ hydrated: true, launchSettled: false, launchPreference: 'admin', lastApp: null, active: { appId: null }, carried: null })
}

beforeEach(() => {
  resetStubConnection()
  setTestPlatform('web')
})
afterEach(() => {
  cleanup()
  setAdminFrameForTest(null)
})

describe('AppHost launch', () => {
  it('outside the frame a launch preference opens that app', async () => {
    setAdminFrameForTest(false)
    launchIntoAdmin()
    mountScreen(React.createElement(AppHost))
    await vi.waitFor(() => expect(useAppStore.getState()).toMatchObject({ launchSettled: true, active: { appId: 'admin' } }))
  })

  it('in the frame the launch settles into the Viewer whatever was preferred', async () => {
    setAdminFrameForTest(true)
    launchIntoAdmin()
    mountScreen(React.createElement(AppHost))
    await vi.waitFor(() => expect(useAppStore.getState().launchSettled).toBe(true))
    expect(useAppStore.getState().active.appId).toBeNull()
  })
})

describe('AppHost restore of a native-route app', () => {
  function launchIntoMedia(): void {
    resetRouterStub()
    setTestPathname('/cameras')
    useAppStore.setState({ hydrated: true, launchSettled: false, launchPreference: 'media', lastApp: null, active: { appId: null }, carried: null })
  }
  it('outside the frame the preferred native app opens its route', async () => {
    setAdminFrameForTest(false)
    launchIntoMedia()
    mountScreen(React.createElement(AppHost), { pathname: '/cameras' })
    await vi.waitFor(() => expect(routerCalls().some((c) => c.kind === 'replace' && c.target === '/media')).toBe(true))
  })
  it('in the frame no route is replaced', async () => {
    setAdminFrameForTest(true)
    launchIntoMedia()
    mountScreen(React.createElement(AppHost), { pathname: '/cameras' })
    await vi.waitFor(() => expect(useAppStore.getState().launchSettled).toBe(true))
    await new Promise((r) => setTimeout(r, 50))
    expect(routerCalls().filter((c) => c.kind === 'replace')).toEqual([])
  })
})

describe('useActiveWebApp', () => {
  it('names the framed web app outside the mode, and nothing in it', () => {
    useAppStore.setState({ active: { appId: 'admin' } })
    setAdminFrameForTest(false)
    const out = mountHook()
    expect(out).toMatchObject({ title: 'Admin' })
    setAdminFrameForTest(true)
    expect(mountHook()).toBeNull()
  })
})

function mountHook(): ReturnType<typeof useActiveWebApp> {
  let value: ReturnType<typeof useActiveWebApp> = null
  function Probe(): null {
    value = useActiveWebApp()
    return null
  }
  const view = mountScreen(React.createElement(Probe))
  view.unmount()
  return value
}
