/**
 * @vitest-environment jsdom
 *
 * Planning#908 kit 2: the plugin frame draws the shell top bar for a plugin screen that declared a
 * header (root / inner / overlay) and nothing for immersive; ‹ asks the plugin first, then leaves.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, waitFor } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../testing/mount.js'
import { useAppStore } from '../../apps/app-store.js'
import { useShellHeaderStore } from '../../shell/shell-header-store.js'
import { registerHostBack } from '../host-back.js'
import { useKitShellHeader, useKitShellImmersive, useKitShellTopInset, type KitHeaderSpec } from '../kit-shell.js'
import type { PluginLoad, PluginRootProps } from '../plugin-loader.js'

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
vi.mock('../../apps/ShellAvatarButton.js', () => ({ ShellAvatarButton: () => React.createElement('div', { 'data-testid': 'shell-avatar-button' }) }))

import { PluginAppFrame } from '../PluginAppFrame.js'

// `as never`: the frame reads only id / label / entry; a full catalog declaration is noise here.
const info = {
  addonId: 'addon-media',
  app: { id: 'media', label: { key: 'apps.media', fallback: 'Media' }, entry: { kind: 'rn-plugin', version: '1' } },
} as never

const insetSeen: { top: number | null } = { top: null }
function screenWith(spec: KitHeaderSpec | null, immersive = false): React.ComponentType<PluginRootProps> {
  return function Root(_props: PluginRootProps): null {
    useKitShellHeader(spec)
    useKitShellImmersive(immersive)
    insetSeen.top = useKitShellTopInset()
    return null
  }
}

function mount(spec: KitHeaderSpec | null, immersive = false): ReturnType<typeof mountScreen> {
  load.result = { status: 'ok', component: screenWith(spec, immersive), from: 'network' }
  return mountScreen(React.createElement(PluginAppFrame, { info, title: 'Media' }), { hub: {} })
}

beforeEach(() => {
  insetSeen.top = null
  useShellHeaderStore.setState({ owners: [] })
  useAppStore.setState({ active: { appId: 'media' }, lastApp: 'media', lastAppByServer: {}, serverId: null, carried: null, failedApp: null, immersiveOwners: [] })
})
afterEach(cleanup)

describe('plugin frame: the shell top bar', () => {
  it('a declared inner header draws the bar with ‹, the title and the actions', async () => {
    const onPress = vi.fn()
    const view = mount({ title: 'Movie', form: 'inner', actions: [{ id: 'more', icon: 'more', label: 'More', onPress }] })
    await waitFor(() => view.getByTestId('shell-top-bar'))
    expect(view.getByText('Movie')).toBeTruthy()
    expect(view.getByTestId('shell-back')).toBeTruthy()
    fireEvent.click(view.getByLabelText('More'))
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('the root form has no ‹ (avatar instead)', async () => {
    const view = mount({ title: 'Home', form: 'root' })
    await waitFor(() => view.getByTestId('shell-top-bar'))
    expect(view.queryByTestId('shell-back')).toBeNull()
    expect(view.getByTestId('shell-avatar-button')).toBeTruthy()
  })

  it('a plugin that declares nothing gets no bar from the frame (the shell frame draws the strip)', async () => {
    const view = mount(null)
    await waitFor(() => expect(insetSeen.top).not.toBeNull())
    expect(view.queryByTestId('shell-top-bar')).toBeNull()
  })

  it('immersive draws no bar even with a header declared', async () => {
    const view = mount({ title: 'Player', form: 'inner' }, true)
    await waitFor(() => expect(useAppStore.getState().immersiveOwners.length).toBe(1))
    expect(view.queryByTestId('shell-top-bar')).toBeNull()
  })

  it('releases the bar when the plugin screen unmounts', async () => {
    const view = mount({ title: 'Movie', form: 'inner' })
    await waitFor(() => view.getByTestId('shell-top-bar'))
    view.unmount()
    expect(useShellHeaderStore.getState().owners).toHaveLength(0)
  })
})

describe('plugin frame: ‹ in the inner bar', () => {
  it('asks the plugin\'s own history first and stays in the app when it went back', async () => {
    const view = mount({ title: 'Movie', form: 'inner' })
    const handled = vi.fn(() => true)
    const off = registerHostBack(handled)
    fireEvent.click(await waitFor(() => view.getByTestId('shell-back')))
    expect(handled).toHaveBeenCalledTimes(1)
    expect(useAppStore.getState().active.appId).toBe('media')
    off()
  })

  it('leaves the app when the plugin has no history left', async () => {
    const view = mount({ title: 'Movie', form: 'inner' })
    fireEvent.click(await waitFor(() => view.getByTestId('shell-back')))
    await act(async () => undefined)
    expect(useAppStore.getState().active.appId).toBeNull()
  })
})
