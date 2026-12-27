/**
 * @vitest-environment jsdom
 *
 * A kept (hidden) `PluginAppFrame` must not take the shell strip's reload or the Back from the app on
 * screen: `FrameControls` (web strip publish, `frameController.attachReload`, `frameController.attach`)
 * is mounted only while the frame is visible (planning#1247). Rendered for real — only the plugin
 * loader and the hub-facing providers are faked.
 */
import { act, cleanup } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { frameController } from '../../apps/frame-controller.js'
import { useWebStripStore } from '../../apps/web-strip-store.js'
import { mountScreen } from '../../testing/mount.js'
import { registerHostBack } from '../host-back.js'
import type { PluginLoad } from '../plugin-loader.js'

const load = vi.hoisted(() => ({ calls: 0, result: { status: 'network' } as PluginLoad }))

vi.mock('../plugin-ref.js', () => ({ pluginRefOf: () => ({}) }))
vi.mock('../plugin-loader.js', () => ({
  loadPlugin: async () => {
    load.calls += 1
    return load.result
  },
}))
vi.mock('@react-navigation/native', () => ({ NavigationIndependentTree: ({ children }: { children: unknown }) => children }))
vi.mock('../plugin-cache.js', () => ({ pluginCache: () => ({}) }))
vi.mock('../host-modules.js', () => ({ hostRequire: () => () => null }))
vi.mock('../../data/use-thumb-auth.js', () => ({ useThumbAuth: () => ({ serverUrl: 'http://hub' }) }))
vi.mock('../../app/ServerProvider.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  useServer: () => ({ token: 't', sessionToken: 't', server: { id: 'hub-1' } }),
}))
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

import { PluginAppFrame } from '../PluginAppFrame.js'

const info = (id: string) =>
  ({ addonId: `addon-${id}`, app: { id, label: { key: `apps.${id}`, fallback: id }, entry: { kind: 'rn-plugin', version: '1' } } }) as never

async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
  })
}

beforeEach(() => {
  load.calls = 0
})
afterEach(() => {
  cleanup()
  useWebStripStore.setState({ reloadable: false })
})

describe('PluginAppFrame visible=false', () => {
  it('publishes no strip and attaches neither reload nor Back', async () => {
    mountScreen(React.createElement(PluginAppFrame, { info: info('kept'), title: 'Kept', visible: false }))
    await settle()
    expect(useWebStripStore.getState().reloadable).toBe(false)
    expect(frameController.reload()).toBe(false)
    expect(await frameController.back()).toBe(false)
  })

  it('a visible frame does publish and attach (the control that proves the hidden one differs)', async () => {
    const inner = vi.fn(() => true)
    const unregister = registerHostBack(inner)
    mountScreen(React.createElement(PluginAppFrame, { info: info('shown'), title: 'Shown' }))
    await settle()
    expect(useWebStripStore.getState().reloadable).toBe(true)
    expect(frameController.reload()).toBe(true)
    expect(await frameController.back()).toBe(true)
    unregister()
  })

  it('beside a visible frame, reload reaches only the visible one', async () => {
    mountScreen(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(PluginAppFrame, { info: info('kept'), title: 'Kept', visible: false }),
        React.createElement(PluginAppFrame, { info: info('shown'), title: 'Shown' }),
      ),
    )
    await settle()
    const before = load.calls
    await act(async () => {
      expect(frameController.reload()).toBe(true)
    })
    await settle()
    expect(load.calls - before).toBe(1)
  })
})
