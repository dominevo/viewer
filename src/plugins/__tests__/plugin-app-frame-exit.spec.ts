/**
 * @vitest-environment jsdom
 *
 * A plugin that fails to load never traps the operator: the error state offers a way out to the
 * Viewer, and the failed app is not what "Open at launch: Last used" reopens.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, waitFor } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../testing/mount.js'
import { useAppStore } from '../../apps/app-store.js'
import type { PluginLoad } from '../plugin-loader.js'

const load = vi.hoisted(() => ({ result: { status: 'network' } as PluginLoad }))

vi.mock('../plugin-loader.js', () => ({
  loadPlugin: async () => load.result,
  fetchPluginText: async () => '',
  pluginRefOf: () => ({}),
}))
vi.mock('@react-navigation/native', () => ({ NavigationIndependentTree: ({ children }: { children: unknown }) => children }))
vi.mock('../plugin-cache.js', () => ({ pluginCache: () => ({}) }))
vi.mock('../host-modules.js', () => ({ hostRequire: () => () => null }))
vi.mock('../../data/use-thumb-auth.js', () => ({ useThumbAuth: () => ({ serverUrl: 'http://hub' }) }))
vi.mock('../../app/ServerProvider.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  useServer: () => ({ token: 't', server: { id: 'hub-1' } }),
}))

import { PluginAppFrame } from '../PluginAppFrame.js'

const info = {
  addonId: 'addon-media',
  app: { id: 'media', label: { key: 'apps.media', fallback: 'Media' }, entry: { kind: 'rn-plugin', version: '1' } },
} as never

beforeEach(() => {
  useAppStore.setState({ active: { appId: 'media' }, lastApp: 'media', lastAppByServer: {} })
})
afterEach(cleanup)

describe.each(['network', 'eval-error', 'host-mismatch'] as const)('plugin failure: %s', (status) => {
  it('offers a way out to the Viewer and no longer counts as the last used app', async () => {
    load.result = status === 'host-mismatch' ? { status, required: 2, host: 1 } : ({ status, message: 'boom' } as PluginLoad)
    const view = mountScreen(React.createElement(PluginAppFrame, { info, title: 'Media' }), { hub: {} })
    const leave = await waitFor(() => view.getByTestId('plugin-leave'))
    expect(useAppStore.getState().lastApp).toBeNull()
    fireEvent.click(leave)
    expect(useAppStore.getState().active.appId).toBeNull()
  })
})
