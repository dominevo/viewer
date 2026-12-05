/**
 * @vitest-environment jsdom
 *
 * Planning#908 kit 2 / planning#956: the plugin frame draws NO bar of its own (the shell frame's
 * one bar names the app); a plugin screen draws its section toolbar with the kit's `ScreenToolbar`;
 * its immersive request is still honoured (the whole window) and `useKitShellTopInset` is 0
 * (the shell bar already spent the inset).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, waitFor } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../testing/mount.js'
import { useAppStore } from '../../apps/app-store.js'
import { useShellHeaderStore } from '../../shell/shell-header-store.js'
import { useKitShellImmersive, useKitShellTopInset } from '../kit-shell.js'
import { ScreenToolbar } from '../kit-toolbar.js'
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
function screenWith(toolbar: { title: string; back: boolean } | null, immersive = false): React.ComponentType<PluginRootProps> {
  return function Root(_props: PluginRootProps): React.JSX.Element | null {
    useKitShellImmersive(immersive)
    insetSeen.top = useKitShellTopInset()
    if (toolbar === null) return null
    return React.createElement(ScreenToolbar, {
      title: toolbar.title,
      subtitle: 'Sub',
      onBack: toolbar.back ? () => undefined : undefined,
      actions: [{ id: 'more', icon: 'more', label: 'More', onPress: moreSpy }],
    })
  }
}
const moreSpy = vi.fn()

function mount(toolbar: { title: string; back: boolean } | null, immersive = false): ReturnType<typeof mountScreen> {
  load.result = { status: 'ok', component: screenWith(toolbar, immersive), from: 'network' }
  return mountScreen(React.createElement(PluginAppFrame, { info, title: 'Media' }), { hub: {} })
}

beforeEach(() => {
  insetSeen.top = null
  moreSpy.mockClear()
  useShellHeaderStore.setState({ owners: [] })
  useAppStore.setState({ active: { appId: 'media' }, lastApp: 'media', lastAppByServer: {}, serverId: null, carried: null, failedApp: null, immersiveOwners: [] })
})
afterEach(cleanup)

describe('plugin frame: one bar, the section toolbar in the page', () => {
  it('draws no shell bar of its own, whatever the plugin shows', async () => {
    const view = mount({ title: 'Movie', back: true })
    await waitFor(() => view.getByTestId('screen-toolbar'))
    expect(view.queryByTestId('shell-top-bar')).toBeNull()
    expect(view.queryByTestId('shell-avatar-button')).toBeNull()
  })

  it('the toolbar carries ‹, the title, its subtitle and the actions', async () => {
    const view = mount({ title: 'Movie', back: true })
    await waitFor(() => view.getByTestId('screen-toolbar'))
    expect(view.getByText('Movie')).toBeTruthy()
    expect(view.getByText('Sub')).toBeTruthy()
    expect(view.getByTestId('toolbar-back')).toBeTruthy()
    fireEvent.click(view.getByLabelText('More'))
    expect(moreSpy).toHaveBeenCalledTimes(1)
  })

  it('a section root has no ‹', async () => {
    const view = mount({ title: 'Home', back: false })
    await waitFor(() => view.getByTestId('screen-toolbar'))
    expect(view.queryByTestId('toolbar-back')).toBeNull()
  })

  it('the shell bar spent the inset: the kit reports 0', async () => {
    mount(null)
    await waitFor(() => expect(insetSeen.top).not.toBeNull())
    expect(insetSeen.top).toBe(0)
  })

  it('immersive is still the whole window', async () => {
    mount(null, true)
    await waitFor(() => expect(useAppStore.getState().immersiveOwners.length).toBe(1))
  })

  it('claims nothing in the shell bar', async () => {
    const view = mount({ title: 'Movie', back: true })
    await waitFor(() => view.getByTestId('screen-toolbar'))
    expect(useShellHeaderStore.getState().owners).toHaveLength(0)
  })
})
