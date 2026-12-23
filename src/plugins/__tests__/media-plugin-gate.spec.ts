/**
 * @vitest-environment jsdom
 *
 * MediaPluginGate: a /media link opens the plugin once and leaves the Viewer on its home; it paints
 * blank only while a catalog that is coming has not answered, never offline; and the feature gate
 * wraps it, so a user without `media` never reaches it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import React from 'react'

import { useAppStore } from '../../apps/app-store.js'
import { LAUNCH_COVER_MAX_MS } from '../../apps/app-launch.js'
import type { AppCatalog } from '../../apps/app-catalog.js'
import { resetStubConnection, setStubConnection } from '../../testing/connection-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { resetRouterStub, routerCalls, setTestPathname } from '../../testing/native-stubs/expo-router.js'
import { MediaPluginGate } from '../MediaPluginGate.js'

const env = vi.hoisted(() => ({ catalog: { status: 'pending' } as unknown }))

vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())
vi.mock('../../data/use-apps.js', () => ({ useAppCatalog: () => ({ refetch: () => undefined, catalog: env.catalog }) }))

// `as never`: the gate reads only id and entry kind; a full catalog declaration is noise here.
const answered = (entry: unknown): AppCatalog =>
  ({ status: 'answered', apps: [{ addonId: 'addon-media', app: { id: 'media', label: { key: 'k', fallback: 'Media' }, entry } }] }) as never
const plugin = { kind: 'rn-plugin', native: 'n', web: 'w', hostApi: 2, version: '1' }

function mount(): ReturnType<typeof mountScreen> {
  setTestPathname('/media/movie/m1')
  return mountScreen(React.createElement(MediaPluginGate, null, React.createElement('div', { 'data-testid': 'native-media' })), { pathname: '/media/movie/m1' })
}

beforeEach(() => {
  vi.useFakeTimers()
  resetRouterStub()
  resetStubConnection()
  env.catalog = { status: 'pending' }
  useAppStore.setState({ active: { appId: null }, entryPath: null })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('MediaPluginGate', () => {
  it('opens the plugin once on the mapped path, replaces the route with the Viewer home, and paints blank', () => {
    env.catalog = answered(plugin)
    const view = mount()
    expect(useAppStore.getState().active.appId).toBe('media')
    expect(useAppStore.getState().entryPath).toBe('/movie/m1')
    expect(routerCalls()).toEqual([{ kind: 'replace', target: '/cameras' }])
    expect(view.queryByTestId('native-media')).toBeNull()
    act(() => void vi.advanceTimersByTime(LAUNCH_COVER_MAX_MS * 2))
    expect(routerCalls()).toHaveLength(1)
  })

  it('renders the native route when media is a native entry', () => {
    env.catalog = answered({ kind: 'native', route: '/media' })
    expect(mount().getByTestId('native-media')).toBeTruthy()
    expect(routerCalls()).toHaveLength(0)
  })

  it('pending and disconnected: the native route at once, never a blank page', () => {
    setStubConnection({ state: 'disconnected' })
    expect(mount().getByTestId('native-media')).toBeTruthy()
  })

  it('pending and connected: waits, then renders the native route after the bounded wait', () => {
    const view = mount()
    expect(view.queryByTestId('native-media')).toBeNull()
    act(() => void vi.advanceTimersByTime(LAUNCH_COVER_MAX_MS - 1))
    expect(view.queryByTestId('native-media')).toBeNull()
    act(() => void vi.advanceTimersByTime(2))
    expect(view.getByTestId('native-media')).toBeTruthy()
  })
})

describe('the route group wraps the gate in the feature gate', () => {
  it('FeatureRouteGate is outside MediaPluginGate: a user without media never reaches it', () => {
    const layout = readFileSync(path.join(process.cwd(), 'app/(app)/(active-app)/(viewer)/media/_layout.tsx'), 'utf8')
    expect(layout).toMatch(/<FeatureRouteGate feature="media\.library">\s*<MediaPluginGate>/)
  })
})
