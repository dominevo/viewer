/**
 * @vitest-environment jsdom
 *
 * The plugin path end to end: ShellFrame > PluginAppFrame > a plugin root that declares through the
 * kit bridge (the way a deployed plugin does). The declaration must reach the frame's toolbar.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, waitFor } from '@testing-library/react'
import React from 'react'
import { mountScreen } from '../../testing/mount.js'
import { useAppStore } from '../../apps/app-store.js'
import { setTestPathname } from '../../testing/native-stubs/expo-router.js'
import { useKitShellHeader } from '../kit-shell.js'
import type { PluginLoad, PluginRootProps } from '../plugin-loader.js'
const load = vi.hoisted(() => ({ result: { status: 'network' } as PluginLoad }))
vi.mock('../plugin-loader.js', () => ({ loadPlugin: async () => load.result, fetchPluginText: async () => '', pluginRefOf: () => ({}) }))
vi.mock('@react-navigation/native', () => ({ NavigationIndependentTree: ({ children }: { children: unknown }) => children }))
vi.mock('../plugin-cache.js', () => ({ pluginCache: () => ({}) }))
vi.mock('../host-modules.js', () => ({ hostRequire: () => () => null }))
vi.mock('../../app/ServerProvider.js', async (orig) => { const m = await orig<typeof import('../../app/ServerProvider.js')>(); return { ...m, useServer: () => ({ ...m.useServer(), token: 't', server: { id: 'h1' } as never }) } })
vi.mock('../../data/use-thumb-auth.js', () => ({ useThumbAuth: () => ({ serverUrl: 'http://hub' }) }))
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())
vi.mock('../../data/use-apps.js', () => ({ useAppCatalog: () => ({ refetch: () => undefined, catalog: { status: 'answered', apps: [
  { addonId: 'addon-media', app: { id: 'media', label: { key: 'apps.media', fallback: 'Media' }, entry: { kind: 'rn-plugin', version: '1' } } } ] } }) }))
import { PluginAppFrame } from '../PluginAppFrame.js'
import { ShellFrame } from '../../shell/ShellFrame.js'
const info = { addonId: 'addon-media', app: { id: 'media', label: { key: 'apps.media', fallback: 'Media' }, entry: { kind: 'rn-plugin', version: '1' } } } as never
function Root(_p: PluginRootProps): null { useKitShellHeader({ title: 'Home', form: 'root', actions: [{ id: 's', icon: 'search', label: 'Search', onPress: () => undefined }] }); return null }
afterEach(cleanup)
describe('a deployed plugin declaring through useKitShellHeader', () => { it('is drawn as the toolbar under the constant bar', async () => {
  load.result = { status: 'ok', component: Root, from: 'network' }
  useAppStore.setState({ active: { appId: 'media' }, immersiveOwners: [] })
  setTestPathname('/media')
  const v = mountScreen(React.createElement(ShellFrame, null, React.createElement(PluginAppFrame, { info, title: 'Media' })), { hub: {}, pathname: '/media' })
  await waitFor(() => v.getByTestId('plugin-app-frame'))
  await new Promise((r) => setTimeout(r, 50))
  expect(v.queryByTestId('screen-toolbar')).not.toBeNull()
  expect(v.getByText('Home')).toBeTruthy()
  expect(v.queryByLabelText('Search')).not.toBeNull()
}) })
