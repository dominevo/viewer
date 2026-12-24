/**
 * @vitest-environment jsdom
 *
 * A plugin app on screen survives the app going to the background and coming back (planning#1531).
 *
 * Mounted for real: `AppFrames`, `PluginAppFrame`, the loader and `useAppCatalog` over the hub stub.
 * Faked: the wire, the connection context, the host module set and the bundle (a few lines that
 * count their own mounts). Driven the way a departure drives the app: the connection goes to
 * `connecting` when the socket is closed and back to `connected` on return.
 *
 * What a return must NOT do: run the bundle again, unmount the plugin's root, or draw the opening
 * indicator over it. What still must: a new bundle version loads the new bundle.
 */
import { act, cleanup, type RenderResult } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { emitAppState } from '../../testing/app-state-control.js'
import { resetStubConnection, setStubConnection, stubSystem } from '../../testing/connection-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { returnLedger } from '../../connection/return-ledger.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { setAdminFrameForTest } from '../../shell/admin-frame.js'
import { useAppStore } from '../app-store.js'
import { AppFrames } from '../AppFrames.js'

const session = vi.hoisted(() => ({ token: 'access-1' }))
vi.mock('../../app/ServerProvider.js', async (orig) => {
  const m = await orig<typeof import('../../app/ServerProvider.js')>()
  return {
    ...m,
    useServer: () => ({
      ...m.useServer(),
      server: { id: 'hub-a', serverUrl: 'http://hub.test:8080' } as never,
      token: session.token,
      sessionToken: 'session-1',
    }),
  }
})
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())
vi.mock('@react-navigation/native', () => ({ NavigationIndependentTree: ({ children }: { children: unknown }) => children }))
vi.mock('../../plugins/host-modules.js', async () => {
  const react = await import('react')
  return { hostRequire: () => (name: string) => (name === 'react' ? react : null) }
})
vi.mock('../../plugins/plugin-cache.js', async (orig) => {
  const m = await orig<typeof import('../../plugins/plugin-cache.js')>()
  const cache = m.createMemoryPluginCache()
  return { ...m, pluginCache: () => cache }
})

interface BundleTally {
  evaluated: number
  mounts: number
  unmounts: number
}
const tally: BundleTally = { evaluated: 0, mounts: 0, unmounts: 0 }
const TALLY_GLOBAL = '__pluginReturnTally'

/** The bundle: counts each evaluation, and each mount and unmount of its root. */
const bundle = (version: string): string => `
  var React = require('react');
  var tally = globalThis.${TALLY_GLOBAL};
  tally.evaluated += 1;
  function Root() {
    React.useEffect(function () { tally.mounts += 1; return function () { tally.unmounts += 1; }; }, []);
    return React.createElement('div', { 'data-testid': 'plugin-root', 'data-version': '${version}' });
  }
  module.exports = { default: Root, hostApi: 1 };
`

const hub = vi.hoisted(() => ({ version: '1', fetches: [] as string[] }))
const app = (): Record<string, unknown> => ({
  addonId: 'addon-p1',
  app: {
    id: 'p1',
    label: { key: 'apps.p1', fallback: 'p1' },
    icon: { kind: 'glyph', name: 'layers' },
    entry: { kind: 'rn-plugin', native: 'n.js', web: 'w.js', hostApi: 1, version: hub.version },
    reach: { kind: 'hub' },
    adminOnly: false,
    nav: [],
    settings: null,
  },
})
// A fresh object per answer, as the wire gives one.
const HUB = { 'auth.me': () => ({ id: 'u1', username: 'user', isAdmin: true }), 'apps.listApps': () => [app()] }

const bump = { run: (): void => undefined }
function Host(): React.ReactElement {
  const [, setN] = React.useState(0)
  bump.run = () => setN((n) => n + 1)
  return React.createElement(AppFrames)
}
/** The connection context is a stub read while rendering: render again after moving it. */
function rerender(): void {
  act(() => bump.run())
}

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i += 1) {
    await act(async () => {
      await vi.dynamicImportSettled()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  }
}

async function mountOpen(): Promise<RenderResult> {
  const view = mountScreen(React.createElement(Host), { hub: HUB })
  await vi.waitFor(async () => {
    await settle()
    expect(view.queryByTestId('plugin-root')).not.toBeNull()
  })
  return view
}

/** A departure and a return, as `AppPhaseTracer` and the controller surface them. */
async function backgroundAndReturn(): Promise<void> {
  act(() => emitAppState('background'))
  setStubConnection({ state: 'connecting' })
  rerender()
  await settle()
  act(() => emitAppState('active'))
  setStubConnection({ state: 'connected' })
  rerender()
  await settle()
}

beforeEach(() => {
  Object.assign(tally, { evaluated: 0, mounts: 0, unmounts: 0 })
  Reflect.set(globalThis, TALLY_GLOBAL, tally)
  hub.version = '1'
  hub.fetches = []
  session.token = 'access-1'
  stubSystem().serverUrl = 'http://hub.test:8080'
  resetStubConnection()
  returnLedger.reset()
  setTestPlatform('web')
  setAdminFrameForTest(false)
  vi.stubGlobal('fetch', async (url: string) => {
    hub.fetches.push(url)
    return { ok: true, status: 200, text: async () => bundle(hub.version) }
  })
  useAppStore.setState({ hydrated: true, launchSettled: true, launchPreference: 'last', lastApp: null, active: { appId: 'p1' }, carried: null, entryPath: null })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  setAdminFrameForTest(null)
  emitAppState('active')
})

describe('a plugin app across a background and return', () => {
  it('keeps the same root: no second evaluation, no unmount, no opening indicator', async () => {
    const view = await mountOpen()
    const root = view.getByTestId('plugin-root')
    expect(tally).toEqual({ evaluated: 1, mounts: 1, unmounts: 0 })

    act(() => emitAppState('background'))
    setStubConnection({ state: 'connecting' })
    rerender()
    // The socket is closed and the frame is still the frame: nothing replaced it while away.
    expect(view.getByTestId('plugin-root')).toBe(root)
    await settle()
    act(() => emitAppState('active'))
    setStubConnection({ state: 'connected' })
    rerender()
    expect(view.getByTestId('plugin-root')).toBe(root)
    await settle()

    expect(view.getByTestId('plugin-root')).toBe(root)
    expect(tally).toEqual({ evaluated: 1, mounts: 1, unmounts: 0 })
  })

  it('keeps it across several returns in a row', async () => {
    const view = await mountOpen()
    const root = view.getByTestId('plugin-root')
    await backgroundAndReturn()
    await backgroundAndReturn()
    await backgroundAndReturn()
    expect(view.getByTestId('plugin-root')).toBe(root)
    expect(tally).toEqual({ evaluated: 1, mounts: 1, unmounts: 0 })
  })

  it('keeps it when the access token is renewed on return', async () => {
    const view = await mountOpen()
    const root = view.getByTestId('plugin-root')
    session.token = 'access-2'
    await backgroundAndReturn()
    expect(view.getByTestId('plugin-root')).toBe(root)
    expect(tally).toEqual({ evaluated: 1, mounts: 1, unmounts: 0 })
  })

  it('keeps it when the return lands on another route to the same hub', async () => {
    const view = await mountOpen()
    const root = view.getByTestId('plugin-root')
    stubSystem().serverUrl = 'http://hub-other-route.test:8080'
    await backgroundAndReturn()
    expect(view.getByTestId('plugin-root')).toBe(root)
    expect(tally).toEqual({ evaluated: 1, mounts: 1, unmounts: 0 })
  })

  it('still loads a new bundle version: that remount is wanted', async () => {
    const view = await mountOpen()
    expect(view.getByTestId('plugin-root').getAttribute('data-version')).toBe('1')
    hub.version = '2'
    // A minute passes in the background, so the return asks the hub for the list again.
    const realNow = Date.now
    const later = realNow() + 5 * 60_000
    vi.spyOn(Date, 'now').mockImplementation(() => later)
    await backgroundAndReturn()
    await vi.waitFor(async () => {
      await settle()
      expect(view.getByTestId('plugin-root').getAttribute('data-version')).toBe('2')
    })
    vi.restoreAllMocks()
    expect(tally.evaluated).toBe(2)
    expect(tally.unmounts).toBe(1)
  })

  it('tells the return ledger the frame was kept', async () => {
    await mountOpen()
    returnLedger.noteDeparture()
    await backgroundAndReturn()
    expect(returnLedger.settle(null).frames).toEqual([{ app: 'p1', outcome: 'kept', reasons: [] }])
  })

  it('tells the return ledger a new version loaded, and why', async () => {
    const view = await mountOpen()
    hub.version = '2'
    const later = Date.now() + 5 * 60_000
    vi.spyOn(Date, 'now').mockImplementation(() => later)
    returnLedger.noteDeparture()
    await backgroundAndReturn()
    await vi.waitFor(async () => {
      await settle()
      expect(view.getByTestId('plugin-root').getAttribute('data-version')).toBe('2')
    })
    vi.restoreAllMocks()
    expect(returnLedger.settle(null).frames).toEqual([{ app: 'p1', outcome: 'remounted', reasons: ['version'] }])
  })
})
