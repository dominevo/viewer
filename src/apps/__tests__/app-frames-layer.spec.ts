/**
 * @vitest-environment jsdom
 *
 * The framed apps are a layer of the active-app base screen, not an overlay of the shell (planning#1267): they sit in the
 * navigator's slot, below the bars, so a page of the shell pushed over that screen covers them. A plugin that asked for the
 * whole window still has no strip above it.
 */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { act, cleanup } from '@testing-library/react'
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
const tally = vi.hoisted(() => ({ mounts: 0, unmounts: 0 }))
vi.mock('../../plugins/PluginAppFrame.js', async () => {
  const { createElement, useEffect } = await import('react')
  return {
    PluginAppFrame: ({ visible }: { visible?: boolean }) => {
      useEffect(() => {
        tally.mounts += 1
        return () => void (tally.unmounts += 1)
      }, [])
      return createElement('div', { 'data-testid': 'plugin-body', 'data-visible': String(visible) })
    },
  }
})
vi.mock('../ShellAppTile.js', () => ({ ShellAppTile: () => React.createElement('div') }))

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const read = (rel: string): string => readFileSync(path.join(ROOT, rel), 'utf8')

beforeEach(() => {
  tally.mounts = 0
  tally.unmounts = 0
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

describe('a page of the shell is a screen above the active app', () => {
  it.each(['general-settings', 'account'])('%s is a screen of the shell stack, a sibling of the active app and no part of the Viewer', (name) => {
    expect(existsSync(path.join(ROOT, `app/(app)/${name}.tsx`))).toBe(true)
    expect(existsSync(path.join(ROOT, `app/(app)/(active-app)/(viewer)/${name}.tsx`))).toBe(false)
    expect(existsSync(path.join(ROOT, `app/(app)/(active-app)/${name}.tsx`))).toBe(false)
  })

  function Host(): React.ReactElement {
    const [, setN] = React.useState(0)
    bump.run = () => setN((n) => n + 1)
    return React.createElement(AppFrames)
  }
  const bump = { run: () => undefined as void }

  it('opening one leaves the plugin frame drawn and mounted, answering no Back; closing gives the same frame back', async () => {
    const view = mountScreen(React.createElement(Host), { pathname: '/cameras' })
    const layer = async (): Promise<HTMLElement> => view.findByTestId('app-host-plugin')
    const shown = (await layer()).className
    expect(view.getByTestId('plugin-body').getAttribute('data-visible')).toBe('true')
    setTestPathname('/general-settings')
    act(() => bump.run())
    // Still the visible layer (not the kept one), same classes, the page above it is not this layer's business.
    expect((await layer()).className).toBe(shown)
    expect(view.queryByTestId('app-host-plugin-kept')).toBeNull()
    expect(view.getByTestId('plugin-body').getAttribute('data-visible')).toBe('false')
    setTestPathname('/cameras')
    act(() => bump.run())
    expect((await layer()).className).toBe(shown)
    expect(view.getByTestId('plugin-body').getAttribute('data-visible')).toBe('true')
    expect(useAppStore.getState().active.appId).toBe('media')
    expect(tally).toEqual({ mounts: 1, unmounts: 0 })
  })
})
