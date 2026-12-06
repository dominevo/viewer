/**
 * @vitest-environment jsdom
 *
 * #942 — switching app and coming back reopens the plugin where the operator was, not on its home.
 * The shell keeps one frame in one slot, so the memory lives outside it: the container the host hands
 * the plugin records every state change and starts from the stored state on the next mount.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, waitFor } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../testing/mount.js'
import { useAppStore } from '../../apps/app-store.js'
import type { PluginLoad } from '../plugin-loader.js'
import { forgetNavState, pluginNavKey, recalledNavState, rememberNavState, restorableNavState } from '../plugin-nav-memory.js'

const nav = vi.hoisted(() => ({ props: [] as Array<{ initialState?: unknown; onStateChange?: (s: unknown) => void }> }))
const load = vi.hoisted(() => ({ result: { status: 'network' } as PluginLoad }))

vi.mock('../plugin-loader.js', () => ({
  loadPlugin: async () => load.result,
  fetchPluginText: async () => '',
  pluginRefOf: () => ({}),
}))
vi.mock('@react-navigation/native', () => ({
  NavigationIndependentTree: ({ children }: { children: unknown }) => children,
  NavigationContainer: (props: { initialState?: unknown; onStateChange?: (s: unknown) => void }) => {
    nav.props.push(props)
    return null
  },
}))
vi.mock('../plugin-cache.js', () => ({ pluginCache: () => ({}) }))
vi.mock('../host-modules.js', () => ({ hostRequire: () => () => null }))
vi.mock('../../data/use-thumb-auth.js', () => ({ useThumbAuth: () => ({ serverUrl: 'http://hub' }) }))
vi.mock('../../app/ServerProvider.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  useServer: () => ({ token: 't', server: { id: 'hub-1' } }),
}))

import { PluginAppFrame } from '../PluginAppFrame.js'
import { RememberingNavigationContainer } from '../remembering-navigation.js'

const info = {
  addonId: 'addon-media',
  app: { id: 'media', label: { key: 'apps.media', fallback: 'Media' }, entry: { kind: 'rn-plugin', version: '1' } },
} as never

const HOME = { routes: [{ name: 'Browse' }] }
const SEARCH = { index: 1, routes: [{ name: 'Browse' }, { name: 'Search' }] }

/** What the media plugin does: builds its container from the entry path. */
const Root = (): React.JSX.Element => React.createElement(RememberingNavigationContainer, { initialState: HOME, children: null })

function open(initialPath?: string) {
  load.result = { status: 'ok', component: Root } as unknown as PluginLoad
  return mountScreen(React.createElement(PluginAppFrame, { info, title: 'Media', ...(initialPath === undefined ? {} : { initialPath }) }), { hub: {} })
}

beforeEach(() => {
  nav.props.length = 0
  forgetNavState(pluginNavKey('hub-1', 'media'))
  useAppStore.setState({ active: { appId: 'media' }, lastApp: 'media', lastAppByServer: {}, serverId: null, carried: null, failedApp: null })
})
afterEach(cleanup)

describe('plugin navigation survives an app switch', () => {
  it('reopens on the stored state after the frame was unmounted and mounted again', async () => {
    const first = open()
    await waitFor(() => expect(nav.props.length).toBeGreaterThan(0))
    expect(nav.props.at(-1)?.initialState).toEqual(HOME)
    nav.props.at(-1)?.onStateChange?.(SEARCH)
    first.unmount()

    nav.props.length = 0
    open()
    await waitFor(() => expect(nav.props.length).toBeGreaterThan(0))
    expect(nav.props.at(-1)?.initialState).toEqual(SEARCH)
  })

  it('an explicit entry path (a deep link) wins over the memory and replaces it', async () => {
    rememberNavState(pluginNavKey('hub-1', 'media'), SEARCH)
    const view = open('/series/7')
    await waitFor(() => expect(nav.props.length).toBeGreaterThan(0))
    expect(nav.props.at(-1)?.initialState).toEqual(HOME)
    view.unmount()
    // the deep link is what a later round trip returns to
    nav.props.length = 0
    open()
    await waitFor(() => expect(nav.props.length).toBeGreaterThan(0))
    expect(nav.props.at(-1)?.initialState).toEqual(HOME)
  })
})

describe('restorableNavState', () => {
  it('drops a trailing player route so coming back never resumes playback by itself', () => {
    const state = { index: 2, routes: [{ name: 'Browse' }, { name: 'Movie' }, { name: 'Play' }] }
    expect(restorableNavState(state)).toEqual({ index: 1, routes: [{ name: 'Browse' }, { name: 'Movie' }] })
    rememberNavState('k', state)
    expect(recalledNavState('k')).toEqual({ index: 1, routes: [{ name: 'Browse' }, { name: 'Movie' }] })
    forgetNavState('k')
    expect(recalledNavState('k')).toBeUndefined()
  })

  it('leaves a state without a player route untouched', () => {
    expect(restorableNavState(SEARCH)).toBe(SEARCH)
  })
})

describe('host wiring', () => {
  it('hands plugins the remembering container as their NavigationContainer', async () => {
    const { readFileSync } = await import('node:fs')
    const src = readFileSync('src/plugins/host-modules.ts', 'utf8')
    expect(src).toContain('NavigationContainer: RememberingNavigationContainer')
  })
})
