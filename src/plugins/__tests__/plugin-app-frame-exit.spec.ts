/**
 * @vitest-environment jsdom
 *
 * A plugin that fails to load never traps the operator: the error state offers a way out to the
 * Viewer, and the failed app is not what "Open at launch: Last used" reopens.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, waitFor } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../testing/mount.js'
import { resetStubConnection, setStubConnection } from '../../testing/connection-stub.js'
import { useAppStore } from '../../apps/app-store.js'
import { frameController } from '../../apps/frame-controller.js'
import { registerHostBack } from '../host-back.js'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { PluginLoad } from '../plugin-loader.js'

const load = vi.hoisted(() => ({ result: { status: 'network' } as PluginLoad, calls: 0, serverUrl: 'http://hub' as string | null }))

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
vi.mock('../../data/use-thumb-auth.js', () => ({ useThumbAuth: () => ({ serverUrl: load.serverUrl }) }))
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())
vi.mock('../../app/ServerProvider.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  useServer: () => ({ token: 't', sessionToken: 't', server: { id: 'hub-1' } }),
}))


import { PluginAppFrame } from '../PluginAppFrame.js'

const info = {
  addonId: 'addon-media',
  app: { id: 'media', label: { key: 'apps.media', fallback: 'Media' }, entry: { kind: 'rn-plugin', version: '1' } },
} as never

beforeEach(() => {
  load.calls = 0
  load.serverUrl = 'http://hub'
  resetStubConnection()
  useAppStore.setState({ active: { appId: 'media' }, lastApp: 'media', lastAppByServer: {}, serverId: null, carried: null, failedApp: null })
})
afterEach(cleanup)

describe.each(['network', 'eval-error', 'host-mismatch'] as const)('plugin failure: %s', (status) => {
  it('offers a way out to the Viewer and no longer counts as the last used app', async () => {
    load.result = status === 'host-mismatch' ? { status, required: 2, host: 1 } : ({ status, message: 'boom' } as PluginLoad)
    const view = mountScreen(React.createElement(PluginAppFrame, { info, title: 'Media' }), { hub: {} })
    const leave = await waitFor(() => view.getByTestId('plugin-leave'))
    // Filed by an effect after the render that shows the way out: wait for it, do not race it.
    await waitFor(() => expect(useAppStore.getState().lastApp).toBeNull())
    fireEvent.click(leave)
    expect(useAppStore.getState().active.appId).toBeNull()
  })
})

describe('plugin shell chrome', () => {
  it('draws no strip of its own: the shell frame owns it, and the plugin hosts only the area below', async () => {
    load.result = { status: 'network', message: 'x' } as PluginLoad
    const view = mountScreen(React.createElement(PluginAppFrame, { info, title: 'Media' }), { hub: {} })
    await waitFor(() => view.getByTestId('plugin-leave'))
    expect(view.queryByTestId('shell-strip')).toBeNull()
    expect(view.queryByTestId('app-strip-back')).toBeNull()
  })
})

describe('plugin shell chrome: reload, insets, back', () => {
  it('registers a reload that runs the load again', async () => {
    load.result = { status: 'network', message: 'x' } as PluginLoad
    const view = mountScreen(React.createElement(PluginAppFrame, { info, title: 'Media' }), { hub: {} })
    await waitFor(() => view.getByTestId('plugin-leave'))
    const before = load.calls
    expect(frameController.reload()).toBe(true)
    await waitFor(() => expect(load.calls).toBe(before + 1))
  })

  it('hides the top inset from the plugin: the frame strip spends it', async () => {
    let seen: { top: number; bottom: number } | null = null
    const Root = (): null => {
      const i = useSafeAreaInsets()
      seen = { top: i.top, bottom: i.bottom }
      return null
    }
    load.result = { status: 'ok', component: Root } as unknown as PluginLoad
    mountScreen(React.createElement(PluginAppFrame, { info, title: 'Media' }), { hub: {} })
    await waitFor(() => expect(seen).not.toBeNull())
    expect(seen).toMatchObject({ top: 0 })
  })

  it('Back asks the plugin first, falls through when it has no history, and detaches on unmount', async () => {
    load.result = { status: 'network', message: 'x' } as PluginLoad
    const view = mountScreen(React.createElement(PluginAppFrame, { info, title: 'Media' }), { hub: {} })
    await waitFor(() => view.getByTestId('plugin-leave'))
    let inside = true
    const off = registerHostBack(() => inside)
    expect(await frameController.back()).toBe(true)
    inside = false
    expect(await frameController.back()).toBe(false)
    off()
    view.unmount()
    expect(await frameController.back()).toBe(false)
  })
})

describe('plugin failure bookkeeping (planning#908)', () => {
  it('files the plugin as last used again once a Retry succeeds', async () => {
    load.result = { status: 'network', message: 'x' } as PluginLoad
    const view = mountScreen(React.createElement(PluginAppFrame, { info, title: 'Media' }), { hub: {} })
    await waitFor(() => view.getByTestId('plugin-leave'))
    await waitFor(() => expect(useAppStore.getState().lastApp).toBeNull())
    load.result = { status: 'ok', component: () => null } as unknown as PluginLoad
    expect(frameController.reload()).toBe(true)
    await waitFor(() => expect(view.queryByTestId('plugin-leave')).toBeNull())
    await waitFor(() => expect(useAppStore.getState().lastApp).toBe('media'))
  })

  it('a server switch while the error screen is up never files the failed plugin', async () => {
    useAppStore.getState().setServerId('hub-1')
    load.result = { status: 'network', message: 'x' } as PluginLoad
    const view = mountScreen(React.createElement(PluginAppFrame, { info, title: 'Media' }), { hub: {} })
    await waitFor(() => view.getByTestId('plugin-leave'))
    await waitFor(() => expect(useAppStore.getState().lastApp).toBeNull())
    useAppStore.getState().switchServer('hub-2')
    const s = useAppStore.getState()
    expect(s.lastAppByServer['hub-1']).toBeNull()
    expect(s.carried?.appId ?? null).toBeNull()
    expect(s.lastApp).toBeNull()
  })

  it('ends in a failure with the way out when there is no plugin reference to load', async () => {
    load.serverUrl = null
    const view = mountScreen(React.createElement(PluginAppFrame, { info, title: 'Media' }), { hub: {} })
    const leave = await waitFor(() => view.getByTestId('plugin-leave'))
    await waitFor(() => expect(useAppStore.getState().lastApp).toBeNull())
    fireEvent.click(leave)
    expect(useAppStore.getState().active.appId).toBeNull()
  })

  it('a plugin that throws while rendering offers the way out and files the Viewer as last used', async () => {
    const Crash = (): null => {
      throw new Error('render boom')
    }
    load.result = { status: 'ok', component: Crash } as unknown as PluginLoad
    const view = mountScreen(React.createElement(PluginAppFrame, { info, title: 'Media' }), { hub: {} })
    const leave = await waitFor(() => view.getByTestId('plugin-leave'))
    await waitFor(() => expect(useAppStore.getState().lastApp).toBeNull())
    fireEvent.click(leave)
    expect(useAppStore.getState().active.appId).toBeNull()
  })

  it('a hidden frame that recovers leaves the last used app and the failed app to the app on screen', async () => {
    load.result = { status: 'network', message: 'x' } as PluginLoad
    const host = { show: (_visible: boolean): void => undefined, render: (): void => undefined }
    function Host(): React.ReactElement {
      const [visible, setVisible] = React.useState(true)
      const [, setN] = React.useState(0)
      host.show = setVisible
      host.render = () => setN((n) => n + 1)
      return React.createElement(PluginAppFrame, { info, title: 'Media', visible })
    }
    const view = mountScreen(React.createElement(Host), { hub: {} })
    await waitFor(() => view.getByTestId('plugin-leave'))
    await waitFor(() => expect(useAppStore.getState().lastApp).toBeNull())
    // The person moved to another app; this frame stays mounted, hidden.
    act(() => host.show(false))
    act(() => {
      useAppStore.getState().remember('other')
      useAppStore.getState().setFailedApp('other')
    })
    load.result = { status: 'ok', component: () => null } as unknown as PluginLoad
    setStubConnection({ state: 'connecting' })
    act(() => host.render())
    setStubConnection({ state: 'connected' })
    act(() => host.render())
    await waitFor(() => expect(view.queryByTestId('plugin-leave')).toBeNull())
    expect(load.calls).toBe(2)
    expect(useAppStore.getState().lastApp).toBe('other')
    expect(useAppStore.getState().failedApp).toBe('other')
    // Back on screen, it is the app in use again.
    act(() => host.show(true))
    await waitFor(() => expect(useAppStore.getState().lastApp).toBe('media'))
  })
})
