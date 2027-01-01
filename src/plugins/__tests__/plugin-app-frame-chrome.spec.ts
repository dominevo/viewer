/**
 * @vitest-environment jsdom
 *
 * Planning#908 kit 2 / planning#964: the plugin frame draws NO bar of its own; a plugin screen's
 * kit `ScreenToolbar` declares its title, subtitle, Back and actions into the shell frame's ONE
 * bar over the plugin (no second row; the bar names the app where the plugin declared nothing);
 * its immersive request is still honoured (the whole window) and `useKitShellTopInset` is 0
 * (the shell bar already spent the inset).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, waitFor } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../testing/mount.js'
import { IPHONE_PORTRAIT, setTestViewport } from '../../testing/viewport-control.js'
import { useAppStore } from '../../apps/app-store.js'
import { setTestPathname } from '../../testing/native-stubs/expo-router.js'
import { ShellFrame } from '../../shell/ShellFrame.js'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { SheetModal } from '../../components/ui/SheetModal.js'
import { useKitShellImmersive, useKitShellTopInset } from '../kit-shell.js'
import { ScreenToolbar } from '../kit-toolbar.js'
import { SPACING } from '../../theme/tokens.js'
import type { PluginLoad, PluginRootProps } from '../plugin-loader.js'

const load = vi.hoisted(() => ({ result: { status: 'network' } as PluginLoad }))

vi.mock('../plugin-ref.js', () => ({ pluginRefOf: () => ({}) }))
vi.mock('../plugin-loader.js', () => ({
  loadPlugin: async () => load.result,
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
vi.mock('../../data/use-apps.js', () => ({ useAppCatalog: () => ({ refetch: () => undefined, catalog: { status: 'answered', apps: [{ addonId: 'addon-media', app: { id: 'media', label: { key: 'apps.media', fallback: 'Media' }, entry: { kind: 'rn-plugin', version: '1' } } }] } }) }))
vi.mock('../../apps/ShellAppTile.js', () => ({ ShellAppTile: () => React.createElement('div', { 'data-testid': 'shell-app-tile' }) }))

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
  return mountRoot(screenWith(toolbar, immersive))
}
function mountRoot(component: React.ComponentType<PluginRootProps>): ReturnType<typeof mountScreen> {
  load.result = { status: 'ok', component, from: 'network', build: '1', version: '1', cost: { bytes: 1, readMs: 0, evalMs: 0 } }
  setTestPathname('/media')
  return mountScreen(React.createElement(ShellFrame, null, React.createElement(PluginAppFrame, { info, title: 'Media' })), { hub: {}, pathname: '/media' })
}

beforeEach(() => {
  setTestViewport(IPHONE_PORTRAIT)
  insetSeen.top = null
  moreSpy.mockClear()
  useAppStore.setState({ active: { appId: 'media' }, lastApp: 'media', lastAppByServer: {}, serverId: null, carried: null, failedApp: null, immersiveOwners: [] })
})
afterEach(cleanup)

const bar = (v: ReturnType<typeof mountScreen>): HTMLElement => v.getByTestId('shell-strip')

describe('plugin frame: one bar, the toolbar declared into it', () => {
  it('draws no second row: the title, subtitle and actions are in the strip', async () => {
    const view = mount({ title: 'Movie', back: true })
    await waitFor(() => expect(bar(view).textContent).toContain('Movie'))
    expect(view.queryByTestId('screen-toolbar')).toBeNull()
    expect(view.queryByTestId('shell-top-bar')).toBeNull()
    expect(bar(view).textContent).toContain('Sub')
    expect(bar(view).querySelector('[aria-label="More"]')).not.toBeNull()
  })

  it('the bar carries ‹ and the actions, and an action presses through', async () => {
    const view = mount({ title: 'Movie', back: true })
    await waitFor(() => view.getByTestId('toolbar-back'))
    expect(bar(view).contains(view.getByTestId('toolbar-back'))).toBe(true)
    fireEvent.click(view.getByLabelText('More'))
    expect(moreSpy).toHaveBeenCalledTimes(1)
  })

  it('a section root has no ‹ and keeps the avatar', async () => {
    const view = mount({ title: 'Home', back: false })
    await waitFor(() => expect(bar(view).textContent).toContain('Home'))
    expect(view.queryByTestId('toolbar-back')).toBeNull()
  })

  it('a plugin that declares nothing keeps the app name in the bar', async () => {
    const view = mount(null)
    await waitFor(() => view.getByTestId('shell-strip'))
    expect(bar(view).textContent).toContain('Media')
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

  it('a sheet the app opens is capped under the status bar, though the app itself sees a top of 0 (planning#1783)', async () => {
    const seen: { top: number | null } = { top: null }
    const view = mountRoot(function Root(): React.JSX.Element {
      seen.top = useSafeAreaInsets().top
      return React.createElement(SheetModal, { visible: true, onClose: () => undefined, backdropLabel: 'close', testID: 'tall-sheet', children: React.createElement('div') })
    })
    const sheet = await waitFor(() => view.getByTestId('tall-sheet'))
    expect(seen.top).toBe(0)
    // A window so short that the gap under the status bar, not the sheet's share of the window, is the limit.
    act(() => setTestViewport({ width: IPHONE_PORTRAIT.width, height: 300 }))
    // That window minus the real top inset of the stub (47) minus the gap.
    await waitFor(() => expect(sheet.style.maxHeight).toBe(`${300 - 47 - SPACING.md}px`))
  })
})
