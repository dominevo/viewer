/**
 * @vitest-environment jsdom
 *
 * Planning#915 S7: what the web strip shows is published by the host that is mounted — its route
 * badge and whether it can reload — and gone when that host is. The app host starts its overlay
 * right below the strip the frame draws.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../testing/mount.js'
import { resetRouterStub, setTestPathname } from '../../testing/native-stubs/expo-router.js'
import { ShellFrame } from '../../shell/ShellFrame.js'
import { useAppStore } from '../app-store.js'
import { SHELL_STRIP_HEIGHT, webStripHeight } from '../shell-model.js'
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
vi.mock('../ShellAvatarButton.js', () => ({ ShellAvatarButton: () => null }))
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

const IDLE: WebStripState = { local: null, reloadable: false }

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
    expect(overlay.style.top).toBe(`${webStripHeight({ topInset: TOP })}px`)
    expect(webStripHeight({ topInset: TOP })).toBe(SHELL_STRIP_HEIGHT + TOP)
  })
})

describe('usePublishWebStrip', () => {
  it('publishes while mounted and returns the store to idle on unmount', () => {
    const view = mountScreen(React.createElement(Host, { strip: { local: true, reloadable: true } }))
    expect(useWebStripStore.getState()).toMatchObject({ local: true, reloadable: true })
    view.unmount()
    expect(useWebStripStore.getState()).toMatchObject(IDLE)
  })

  it('switching from app A to app B shows B (no badge, no reload), not A', () => {
    let switchTo: (key: string) => void = () => undefined
    const Switcher = (): React.JSX.Element => {
      const [key, setKey] = React.useState('a')
      switchTo = setKey
      return React.createElement(Host, { key, strip: key === 'a' ? { local: true, reloadable: true } : IDLE })
    }
    const view = frame(React.createElement(Switcher))
    expect(view.getByText('LOCAL')).toBeTruthy()
    expect(view.getByTestId('app-strip-reload')).toBeTruthy()
    act(() => switchTo('b'))
    expect(view.queryByText('LOCAL')).toBeNull()
    expect(view.queryByTestId('app-strip-reload')).toBeNull()
  })
})

describe('the route badge through the frame', () => {
  it.each([
    [true, 'LOCAL'],
    [false, 'REMOTE'],
    [null, null],
  ])('local %s', (local, label) => {
    const view = frame(React.createElement(Host, { strip: { local, reloadable: true } }))
    for (const text of ['LOCAL', 'REMOTE']) {
      if (text === label) expect(view.getByText(text)).toBeTruthy()
      else expect(view.queryByText(text)).toBeNull()
    }
  })
})

describe('EmbeddedApp publishes what its plan allows', () => {
  it('a new-tab plan is not reloadable and carries the live route', async () => {
    vi.doUnmock('../EmbeddedApp.js')
    const { EmbeddedApp: Real } = await vi.importActual<typeof import('../EmbeddedApp.js')>('../EmbeddedApp.js')
    const info = { addonId: 'a', app: { id: 'admin', label: { key: 'apps.admin', fallback: 'Admin' }, entry: { kind: 'web', path: '/admin', auth: 'session-cookie' } } } as never
    mountScreen(React.createElement(Real, { info, title: 'Admin' }), { hub: {} })
    await vi.waitFor(() => expect(useWebStripStore.getState().local).not.toBeNull())
    expect(useWebStripStore.getState().reloadable).toBe(false)
  })
})
