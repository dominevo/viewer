/**
 * @vitest-environment jsdom
 *
 * LandingRoute: the native branch replaces to the route with the target, the plugin branch opens through the store and
 * lands on the home, a refusal is logged, and every landing runs once.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, waitFor } from '@testing-library/react'
import React from 'react'

import { catalogOf, type AppCatalog } from '../app-catalog.js'
import { resetStubConnection } from '../../testing/connection-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { routerCalls } from '../../testing/native-stubs/expo-router.js'
import { useAppStore } from '../app-store.js'
import { LandingRoute } from '../LandingRoute.js'

const env = vi.hoisted(() => ({ catalog: { status: 'pending' } as AppCatalog, warn: vi.fn() }))

vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())
vi.mock('../../data/use-apps.js', () => ({ useAppCatalog: () => ({ catalog: env.catalog, refetch: () => undefined }) }))
vi.mock('../../lib/logger.js', () => ({ log: { warn: env.warn, info: vi.fn(), debug: vi.fn(), error: vi.fn() } }))

/** The hub's shape: `acceptsTargets` sits beside `entry`, not inside it. */
const wire = (id: string, entry: object, acceptsTargets?: readonly string[]): object => ({ addonId: `addon-${id}`, app: { id, label: { key: `apps.${id}`, fallback: id }, entry, ...(acceptsTargets !== undefined ? { acceptsTargets } : {}) } })
const answered = (...apps: object[]): AppCatalog => catalogOf({ status: 'success', data: apps })
const calendar = wire('calendar', { kind: 'native', route: '/calendar' }, ['day', 'event'])
const notes = wire('notes', { kind: 'rn-plugin', native: 'n.js', web: 'w.js', hostApi: 10, version: '1' }, ['note'])

const replaces = (): unknown[] => routerCalls().filter((c) => c.kind === 'replace').map((c) => c.target)

beforeEach(() => {
  resetStubConnection()
  env.warn.mockClear()
})
afterEach(cleanup)

describe('LandingRoute', () => {
  it('a native app is replaced to its route with the target, once', async () => {
    env.catalog = answered(calendar)
    mountScreen(React.createElement(LandingRoute), { params: { appId: 'calendar', t: 'day:2026-12-21' } })
    await waitFor(() => expect(replaces()).toEqual(['/calendar?target=day%3A2026-12-21']))
    await new Promise((r) => setTimeout(r, 30))
    expect(replaces()).toHaveLength(1)
    expect(env.warn).not.toHaveBeenCalled()
  })

  it('a plugin is opened through the store at the target, then the home', async () => {
    env.catalog = answered(notes)
    const open = vi.spyOn(useAppStore.getState(), 'open')
    mountScreen(React.createElement(LandingRoute), { params: { appId: 'notes', t: 'note:7' } })
    await waitFor(() => expect(replaces()).toEqual(['/cameras']))
    expect(open).toHaveBeenCalledWith({ appId: 'notes' }, '/?target=note%3A7')
    open.mockRestore()
  })

  it('a refused kind logs a warning and still opens the app without the target', async () => {
    env.catalog = answered(calendar)
    mountScreen(React.createElement(LandingRoute), { params: { appId: 'calendar', t: 'week:3' } })
    await waitFor(() => expect(replaces()).toEqual(['/calendar']))
    expect(env.warn).toHaveBeenCalledWith('landing', expect.any(String), expect.objectContaining({ reason: 'kind-not-accepted' }))
  })

  it('an app the hub does not list lands on the home and logs', async () => {
    env.catalog = answered(calendar)
    mountScreen(React.createElement(LandingRoute), { params: { appId: 'ghost', t: 'day:2026-12-21' } })
    await waitFor(() => expect(replaces()).toEqual(['/cameras']))
    expect(env.warn).toHaveBeenCalledWith('landing', expect.any(String), expect.objectContaining({ reason: 'app-not-found' }))
  })

  it('waits while the catalog is pending', async () => {
    env.catalog = { status: 'pending' }
    mountScreen(React.createElement(LandingRoute), { params: { appId: 'calendar', t: 'day:2026-12-21' } })
    await new Promise((r) => setTimeout(r, 30))
    expect(replaces()).toEqual([])
  })
})
