/**
 * @vitest-environment jsdom
 *
 * The framed apps are a layer of the active-app base screen, not an overlay of the shell (planning#1267): they sit in the
 * navigator's slot, below the bars, so a page of the shell pushed over that screen covers them. A plugin that asked for the
 * whole window still has no strip above it.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { cleanup } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { mountScreen } from '../../testing/mount.js'
import { IPAD_LANDSCAPE, setTestViewport } from '../../testing/viewport-control.js'
import { resetRouterStub, setTestPathname } from '../../testing/native-stubs/expo-router.js'
import { ShellFrame } from '../../shell/ShellFrame.js'
import { PLUGIN_IMMERSIVE_PREFIX } from '../../plugins/plugin-chrome.js'
import { useAppStore } from '../app-store.js'
import { AppFrames } from '../AppFrames.js'

vi.mock('../../app/ServerProvider.js', async (orig) => {
  const m = await orig<typeof import('../../app/ServerProvider.js')>()
  return { ...m, useServer: () => ({ ...m.useServer(), server: { id: 'hub-a' } as never }) }
})
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())
vi.mock('../../data/use-apps.js', () => ({
  useAppCatalog: () => ({
    refetch: () => undefined,
    catalog: {
      status: 'answered',
      apps: [{ addonId: 'a', app: { id: 'media', label: { key: 'apps.media', fallback: 'Media' }, entry: { kind: 'rn-plugin', version: '1' } } }],
    },
  }),
}))
vi.mock('../../plugins/PluginAppFrame.js', () => ({ PluginAppFrame: () => React.createElement('div', { 'data-testid': 'plugin-body' }) }))
vi.mock('../ShellAppTile.js', () => ({ ShellAppTile: () => React.createElement('div') }))

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const read = (rel: string): string => readFileSync(path.join(ROOT, rel), 'utf8')

beforeEach(() => {
  resetRouterStub()
  setTestViewport(IPAD_LANDSCAPE)
  setTestPathname('/cameras')
  useAppStore.setState({ hydrated: true, launchSettled: true, active: { appId: 'media' }, immersiveOwners: [] })
})
afterEach(() => {
  cleanup()
  useAppStore.setState({ active: { appId: null }, immersiveOwners: [] })
})

function frame(): ReturnType<typeof mountScreen> {
  return mountScreen(React.createElement(ShellFrame, null, React.createElement(AppFrames)), { pathname: '/cameras' })
}

describe('the framed apps are a layer of the active-app base screen', () => {
  it('the base screen renders them, after the Viewer slot', () => {
    const layout = read('app/(app)/(active-app)/_layout.tsx')
    expect(layout.indexOf('<Slot')).toBeGreaterThan(-1)
    expect(layout.indexOf('<AppFrames')).toBeGreaterThan(layout.indexOf('<Slot'))
  })

  it('the shell overlays and AppHost no longer draw a frame', () => {
    const shell = read('app/(app)/_layout.tsx')
    expect(shell.slice(shell.indexOf('overlays={'), shell.indexOf('<Stack'))).not.toContain('<AppFrames')
    expect(read('src/apps/AppHost.tsx')).not.toMatch(/app-host-plugin|app-host-frame|PluginAppFrame|EmbeddedApp/)
  })

  it('a plugin under the strip: the strip is the frame\'s layout and the layer sits below it', async () => {
    const view = frame()
    expect(view.getAllByTestId('shell-strip')).toHaveLength(1)
    const layer = await view.findByTestId('app-host-plugin')
    expect(layer.style.top).toBe('')
  })

  it('a plugin that asked for the whole window has no strip above it', async () => {
    useAppStore.setState({ immersiveOwners: [`${PLUGIN_IMMERSIVE_PREFIX}player`] })
    const view = frame()
    expect(view.queryByTestId('shell-strip')).toBeNull()
    expect(await view.findByTestId('app-host-plugin')).toBeTruthy()
  })
})
