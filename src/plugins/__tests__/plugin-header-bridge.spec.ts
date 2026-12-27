/**
 * @vitest-environment jsdom
 *
 * The plugin path end to end: ShellFrame > PluginAppFrame > a plugin root that declares through the
 * kit bridge (the way a deployed plugin does). The declaration must reach the ONE bar over the plugin (planning#964).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, waitFor } from '@testing-library/react'
import React from 'react'
import { mountScreen } from '../../testing/mount.js'
import { IPHONE_PORTRAIT, setTestViewport } from '../../testing/viewport-control.js'
import { useAppStore } from '../../apps/app-store.js'
import { setTestPathname } from '../../testing/native-stubs/expo-router.js'
import { useKitShellHeader } from '../kit-shell.js'
import { registerHostBack } from '../host-back.js'
import { fireEvent } from '@testing-library/react'
import type { PluginLoad, PluginRootProps } from '../plugin-loader.js'
const load = vi.hoisted(() => ({ result: { status: 'network' } as PluginLoad }))
vi.mock('../plugin-ref.js', () => ({ pluginRefOf: () => ({}) }))
vi.mock('../plugin-loader.js', () => ({ loadPlugin: async () => load.result }))
vi.mock('@react-navigation/native', () => ({ NavigationIndependentTree: ({ children }: { children: unknown }) => children }))
vi.mock('../plugin-cache.js', () => ({ pluginCache: () => ({}) }))
vi.mock('../host-modules.js', () => ({ hostRequire: () => () => null }))
vi.mock('../../app/ServerProvider.js', async (orig) => { const m = await orig<typeof import('../../app/ServerProvider.js')>(); return { ...m, useServer: () => ({ ...m.useServer(), token: 't', server: { id: 'h1' } as never }) } })
vi.mock('../../data/use-thumb-auth.js', () => ({ useThumbAuth: () => ({ serverUrl: 'http://hub' }) }))
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())
vi.mock('../../data/use-apps.js', () => ({ useAppCatalog: () => ({ refetch: () => undefined, catalog: { status: 'answered', apps: [
  { addonId: 'addon-media', app: { id: 'media', label: { key: 'apps.media', fallback: 'Media' }, icon: { kind: 'glyph', name: 'monitor' }, entry: { kind: 'rn-plugin', version: '1' } } } ] } }) }))
import { PluginAppFrame } from '../PluginAppFrame.js'
import { ShellFrame } from '../../shell/ShellFrame.js'
const info = { addonId: 'addon-media', app: { id: 'media', label: { key: 'apps.media', fallback: 'Media' }, icon: { kind: 'glyph', name: 'monitor' }, entry: { kind: 'rn-plugin', version: '1' } } } as never
function Root(_p: PluginRootProps): null { useKitShellHeader({ title: 'Home', form: 'root', actions: [{ id: 's', icon: 'search', label: 'Search', onPress: () => undefined }] }); return null }
beforeEach(() => setTestViewport(IPHONE_PORTRAIT))
afterEach(cleanup)
describe('a deployed plugin declaring through useKitShellHeader', () => { it('is drawn IN the one shell bar, with no toolbar row under it', async () => {
  load.result = { status: 'ok', component: Root, from: 'network', build: '1', version: '1', cost: { bytes: 1, readMs: 0, evalMs: 0 } }
  useAppStore.setState({ active: { appId: 'media' }, immersiveOwners: [] })
  setTestPathname('/media')
  const v = mountScreen(React.createElement(ShellFrame, null, React.createElement(PluginAppFrame, { info, title: 'Media' })), { hub: {}, pathname: '/media' })
  await waitFor(() => v.getByTestId('plugin-app-frame'))
  await new Promise((r) => setTimeout(r, 50))
  expect(v.queryByTestId('screen-toolbar')).toBeNull()
  expect(v.getByTestId('shell-strip').textContent).toContain('Home')
  expect(v.queryByLabelText('Search')).not.toBeNull()
}) })

function Inner(_p: PluginRootProps): null { useKitShellHeader({ title: 'Settings', form: 'inner' }); return null }
describe('an inner plugin page declaring through useKitShellHeader', () => {
  async function mountInner() {
    load.result = { status: 'ok', component: Inner, from: 'network', build: '1', version: '1', cost: { bytes: 1, readMs: 0, evalMs: 0 } }
    useAppStore.setState({ active: { appId: 'media' }, immersiveOwners: [] })
    setTestPathname('/media')
    const v = mountScreen(React.createElement(ShellFrame, null, React.createElement(PluginAppFrame, { info, title: 'Media' })), { hub: {}, pathname: '/media' })
    await waitFor(() => v.getByTestId('plugin-app-frame'))
    await new Promise((r) => setTimeout(r, 50))
    return v
  }
  it('Back runs the plugin handler first', async () => {
    const handler = vi.fn(() => true)
    const off = registerHostBack(handler)
    const v = await mountInner()
    fireEvent.click(v.getByTestId('toolbar-back'))
    off()
    expect(handler).toHaveBeenCalledTimes(1)
    expect(useAppStore.getState().active.appId).toBe('media')
  })
  it('and leaves the app when the plugin has nothing to go back to', async () => {
    const off = registerHostBack(() => false)
    const v = await mountInner()
    fireEvent.click(v.getByTestId('toolbar-back'))
    off()
    expect(useAppStore.getState().active.appId).toBeNull()
  })
})
