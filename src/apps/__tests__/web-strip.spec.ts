/**
 * @vitest-environment jsdom
 *
 * Planning#915 S7: what the web strip shows is published by the host that is mounted — whether it can reload — and gone when that host is. The app host starts its overlay
 * right below the strip the frame draws.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup } from '@testing-library/react'
import React from 'react'
import { Platform } from 'react-native'

import { mountScreen } from '../../testing/mount.js'
import { IPAD_LANDSCAPE, setTestViewport } from '../../testing/viewport-control.js'
import { resetRouterStub, setTestPathname } from '../../testing/native-stubs/expo-router.js'
import { ShellFrame } from '../../shell/ShellFrame.js'
import { useAppStore } from '../app-store.js'
import { PHONE_BAR_HEIGHT, WIDE_BAR_HEIGHT } from '../../navigation/bar-kind.js'
import { webStripHeight } from '../shell-model.js'
import { useWebStripStore, usePublishWebStrip, type WebStripState } from '../web-strip-store.js'
import { AppHost } from '../AppHost.js'

const TOP = 47
const env = vi.hoisted(() => ({ rail: true }))

vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())
vi.mock('react-native-safe-area-context', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  useSafeAreaInsets: () => ({ top: 47, bottom: 0, left: 0, right: 0 }),
}))
vi.mock('../use-shell.js', async (orig) => ({ ...(await orig<typeof import('../use-shell.js')>()), useShellRailShown: () => env.rail }))
vi.mock('../ShellAppTile.js', () => ({ ShellAppTile: () => null }))
vi.mock('../EmbeddedApp.js', () => ({ EmbeddedApp: () => null }))
vi.mock('../../plugins/PluginAppFrame.js', () => ({ PluginAppFrame: () => null }))
vi.mock('../../connection/use-live-hub-url.js', () => ({ useLiveHubUrl: () => 'http://hub' }))
vi.mock('../../connection/use-route-channel.js', () => ({ useRouteChannel: () => 'local' }))
vi.mock('../../data/use-apps.js', () => ({
  useAppCatalog: () => ({
    refetch: () => undefined,
    catalog: {
      status: 'answered',
      apps: [
        { addonId: 'a', app: { id: 'admin', label: { key: 'apps.admin', fallback: 'Admin' }, entry: { kind: 'web', path: '/admin', auth: 'session-cookie' } } },
        { addonId: 'b', app: { id: 'media', label: { key: 'apps.media', fallback: 'Media' }, entry: { kind: 'rn-plugin', version: '1' } } },
      ],
    },
  }),
}))

const IDLE: WebStripState = { reloadable: false }

function Host({ strip }: { strip: WebStripState }): null {
  usePublishWebStrip(strip)
  return null
}

function frame(child: React.ReactElement): ReturnType<typeof mountScreen> {
  setTestPathname('/cameras')
  return mountScreen(React.createElement(ShellFrame, null, child), { pathname: '/cameras' })
}

beforeEach(() => {
  resetRouterStub()
  // A desktop-wide window: the strip's ⋯ (About this app) is always there, so Refresh needs the room to stay inline.
  setTestViewport(IPAD_LANDSCAPE)
  env.rail = true
  useWebStripStore.setState(IDLE)
  useAppStore.setState({ hydrated: true, launchSettled: true, launchPreference: 'last', active: { appId: 'admin' } })
})
afterEach(() => {
  cleanup()
  useAppStore.setState({ active: { appId: null } })
})

describe('the app host overlay starts below the strip', () => {
  it.each([
    ['admin', 'app-host-frame'],
    ['media', 'app-host-plugin'],
  ])('%s: top is the strip height with the inset', async (appId, testId) => {
    useAppStore.setState({ active: { appId } })
    const view = mountScreen(React.createElement(AppHost))
    const overlay = await view.findByTestId(testId)
    // The rail is shown in this suite (`env.rail = true`): the wide bar.
    expect(overlay.style.top).toBe(`${webStripHeight({ topInset: TOP, railShown: true })}px`)
    expect(webStripHeight({ topInset: TOP, railShown: true })).toBe(WIDE_BAR_HEIGHT + TOP)
    expect(webStripHeight({ topInset: TOP, railShown: false })).toBe(PHONE_BAR_HEIGHT + TOP)
  })

  it('a plugin starts right below the strip: its toolbar is IN the strip, no row under it (planning#964)', async () => {
    useAppStore.setState({ active: { appId: 'media' } })
    const view = mountScreen(React.createElement(AppHost))
    const overlay = await view.findByTestId('app-host-plugin')
    expect(overlay.style.top).toBe(`${webStripHeight({ topInset: TOP, railShown: true })}px`)
  })
})

describe('usePublishWebStrip', () => {
  it('publishes while mounted and returns the store to idle on unmount', () => {
    const view = mountScreen(React.createElement(Host, { strip: { reloadable: true } }))
    expect(useWebStripStore.getState()).toMatchObject({ reloadable: true })
    view.unmount()
    expect(useWebStripStore.getState()).toMatchObject(IDLE)
  })

  it('switching from app A to app B shows B (no reload), not A', () => {
    let switchTo: (key: string) => void = () => undefined
    const Switcher = (): React.JSX.Element => {
      const [key, setKey] = React.useState('a')
      switchTo = setKey
      return React.createElement(Host, { key, strip: key === 'a' ? { reloadable: true } : IDLE })
    }
    const view = frame(React.createElement(Switcher))
    expect(view.getByTestId('app-strip-reload')).toBeTruthy()
    act(() => switchTo('b'))
    expect(view.queryByTestId('app-strip-reload')).toBeNull()
  })
})

describe('the strip no longer carries the route badge', () => {
  it('draws neither LOCAL nor REMOTE', () => {
    const view = frame(React.createElement(Host, { strip: { reloadable: true } }))
    expect(view.queryByText('LOCAL')).toBeNull()
    expect(view.queryByText('REMOTE')).toBeNull()
  })
})

let afterEachRestore: () => void = () => undefined
describe('EmbeddedApp publishes what its plan allows', () => {
  afterEach(() => afterEachRestore())
  it('a new-tab plan is not reloadable', async () => {
    // A web viewer on another origin than the hub: the hub refuses to be framed, so the app opens in a tab.
    const spy = vi.spyOn(Platform, 'OS', 'get').mockReturnValue('web')
    afterEachRestore = () => spy.mockRestore()
    vi.doUnmock('../EmbeddedApp.js')
    const { EmbeddedApp: Real } = await vi.importActual<typeof import('../EmbeddedApp.js')>('../EmbeddedApp.js')
    const info = { addonId: 'a', app: { id: 'admin', label: { key: 'apps.admin', fallback: 'Admin' }, entry: { kind: 'web', path: '/admin', auth: 'session-cookie' } } } as never
    mountScreen(React.createElement(Real, { info, title: 'Admin' }), { hub: {} })
    await new Promise((r) => setTimeout(r, 0))
    expect(useWebStripStore.getState().reloadable).toBe(false)
  })
})
