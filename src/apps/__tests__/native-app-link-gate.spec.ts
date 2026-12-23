/**
 * @vitest-environment jsdom
 *
 * NativeAppLinkGate: an old `/calendar` or `/intercom` link opens the bundle the hub declares, once per link and again
 * for the same link tapped twice; the built-in screen renders for a native entry; a cold start waits for the catalog,
 * bounded and logged; and the route files wrap the gate inside the feature gate.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import React from 'react'

import { catalogOf, type AppCatalog } from '../app-catalog.js'
import { LAUNCH_COVER_MAX_MS } from '../app-launch.js'
import { useAppStore } from '../app-store.js'
import { NativeAppLinkGate } from '../NativeAppLinkGate.js'
import { useServerScopeStore } from '../../store/server-scope.js'
import { resetStubConnection, setStubConnection } from '../../testing/connection-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { resetRouterStub, routerCalls } from '../../testing/native-stubs/expo-router.js'

const env = vi.hoisted(() => ({ catalog: { status: 'pending' } as unknown, warn: vi.fn(), listeners: new Set<() => void>() }))
const setCatalog = (catalog: AppCatalog): void => {
  env.catalog = catalog
  act(() => env.listeners.forEach((listener) => listener()))
}

vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())
vi.mock('../../data/use-apps.js', async () => {
  const { useSyncExternalStore } = await import('react')
  const subscribe = (listener: () => void): (() => void) => {
    env.listeners.add(listener)
    return () => env.listeners.delete(listener)
  }
  return { useAppCatalog: () => ({ refetch: () => undefined, catalog: useSyncExternalStore(subscribe, () => env.catalog) as AppCatalog }) }
})
vi.mock('../../lib/logger.js', () => ({ log: { warn: env.warn, info: vi.fn(), debug: vi.fn(), error: vi.fn() } }))

const wire = (id: string, entry: object): object => ({ addonId: `addon-${id}`, app: { id, label: { key: `apps.${id}`, fallback: id }, entry } })
const answered = (...apps: object[]): AppCatalog => catalogOf({ status: 'success', data: apps })
const bundle = wire('calendar', { kind: 'rn-plugin', native: 'n.js', web: 'w.js', hostApi: 25, version: '1' })
const builtIn = wire('calendar', { kind: 'native', route: '/calendar' })

function mount(target?: string): ReturnType<typeof mountScreen> {
  const child = React.createElement('div', { 'data-testid': 'built-in' })
  return mountScreen(React.createElement(NativeAppLinkGate, { appId: 'calendar', children: child }), { params: target === undefined ? {} : { target } })
}

beforeEach(() => {
  vi.useFakeTimers()
  resetRouterStub()
  resetStubConnection()
  env.warn.mockClear()
  env.catalog = { status: 'pending' }
  useAppStore.setState({ active: { appId: null }, entryPath: null, launchSeq: 0 })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('NativeAppLinkGate', () => {
  it('a bundle: opens it with the target, replaces to the Viewer home, paints blank, once', () => {
    env.catalog = answered(bundle)
    const view = mount('day:2026-12-21')
    expect(useAppStore.getState().active.appId).toBe('calendar')
    expect(useAppStore.getState().entryPath).toBe('/?target=day%3A2026-12-21')
    expect(routerCalls()).toEqual([{ kind: 'replace', target: '/cameras' }])
    expect(view.queryByTestId('built-in')).toBeNull()
    setCatalog(answered(bundle))
    expect(routerCalls()).toHaveLength(1)
  })

  it('the same link tapped twice is two launches', () => {
    env.catalog = answered(bundle)
    mount('event:101').unmount()
    const first = useAppStore.getState().launchSeq
    mount('event:101')
    expect(useAppStore.getState().launchSeq).toBe(first + 1)
  })

  it('a native entry renders the built-in screen and touches nothing', () => {
    env.catalog = answered(builtIn)
    expect(mount('day:2026-12-21').getByTestId('built-in')).toBeTruthy()
    expect(routerCalls()).toHaveLength(0)
    expect(useAppStore.getState().active.appId).toBeNull()
  })

  it('cold start: waits blank, then opens the bundle when the catalog answers, target kept', () => {
    const view = mount('event:7')
    expect(view.queryByTestId('built-in')).toBeNull()
    expect(routerCalls()).toHaveLength(0)
    setCatalog(answered(bundle))
    expect(useAppStore.getState().entryPath).toBe('/?target=event%3A7')
  })

  it('a catalog that never answers: the built-in screen after the bounded wait, logged, and a late answer does not yank it', () => {
    const view = mount('day:2026-12-21')
    act(() => void vi.advanceTimersByTime(LAUNCH_COVER_MAX_MS - 1))
    expect(view.queryByTestId('built-in')).toBeNull()
    act(() => void vi.advanceTimersByTime(2))
    expect(view.getByTestId('built-in')).toBeTruthy()
    expect(env.warn).toHaveBeenCalledWith('native-app-link', expect.any(String), expect.objectContaining({ appId: 'calendar' }))
    setCatalog(answered(builtIn))
    setCatalog({ status: 'pending' })
    act(() => void vi.advanceTimersByTime(LAUNCH_COVER_MAX_MS * 2))
    expect(env.warn).toHaveBeenCalledTimes(1)
    setCatalog(answered(bundle))
    expect(view.getByTestId('built-in')).toBeTruthy()
    expect(routerCalls()).toHaveLength(0)
  })

  it('a hub switch waits for the new hub catalog and applies its own kind', () => {
    const view = mount('day:2026-12-21')
    act(() => void vi.advanceTimersByTime(LAUNCH_COVER_MAX_MS + 1))
    expect(view.getByTestId('built-in')).toBeTruthy()
    setCatalog({ status: 'pending' })
    act(() => useServerScopeStore.getState().bind('hub-b'))
    expect(view.queryByTestId('built-in')).toBeNull()
    setCatalog(answered(bundle))
    expect(useAppStore.getState().entryPath).toBe('/?target=day%3A2026-12-21')
    expect(routerCalls()).toEqual([{ kind: 'replace', target: '/cameras' }])
  })

  it('disconnected and pending: the built-in screen at once', () => {
    setStubConnection({ state: 'disconnected' })
    expect(mount().getByTestId('built-in')).toBeTruthy()
  })
})

describe('route wiring', () => {
  const read = (rel: string): string => readFileSync(path.join(process.cwd(), 'app/(app)/(active-app)/(viewer)', rel), 'utf8')
  it('the calendar layout keeps the feature gate outside the link gate', () => {
    const src = read('calendar/_layout.tsx')
    expect(src.indexOf('<FeatureRouteGate feature="calendars.view">')).toBeGreaterThan(-1)
    expect(src.indexOf('<FeatureRouteGate')).toBeLessThan(src.indexOf('<NativeAppLinkGate appId="calendar">'))
  })
  it('the intercom route is wrapped for the intercom app id', () => {
    expect(read('intercom.tsx')).toContain('<NativeAppLinkGate appId="intercom">')
  })
})
