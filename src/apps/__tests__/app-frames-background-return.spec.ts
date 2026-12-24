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
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { emitAppState } from '../../testing/app-state-control.js'
import { resetStubConnection, setStubConnection, stubSystem } from '../../testing/connection-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { returnLedger } from '../../connection/return-ledger.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { setAdminFrameForTest } from '../../shell/admin-frame.js'
import { useAppStore } from '../app-store.js'
import { AppFrames } from '../AppFrames.js'

const session = vi.hoisted(() => ({ token: 'access-1', sessionToken: 'session-1' }))
vi.mock('../../app/ServerProvider.js', async (orig) => {
  const m = await orig<typeof import('../../app/ServerProvider.js')>()
  return {
    ...m,
    useServer: () => ({
      ...m.useServer(),
      server: { id: 'hub-a', serverUrl: 'http://hub.test:8080' } as never,
      token: session.token,
      sessionToken: session.sessionToken,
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

const hub = vi.hoisted(() => ({ version: '1', hostApi: 1, fetches: [] as string[], refuse: (): number | null => null }))
const app = (): Record<string, unknown> => ({
  addonId: 'addon-p1',
  app: {
    id: 'p1',
    label: { key: 'apps.p1', fallback: 'p1' },
    icon: { kind: 'glyph', name: 'layers' },
    entry: { kind: 'rn-plugin', native: 'n.js', web: 'w.js', hostApi: hub.hostApi, version: hub.version },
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

/**
 * Wait for `check` by ROUNDS of the event loop, never by the clock. Everything these tests wait for
 * (the lazy frame module, the stubbed fetch, the query's answer, React's commits) is a chain of
 * promises and zero-delay timers, so a round count is exact where a wall-clock limit failed the
 * whole file on a loaded machine.
 */
async function until(check: () => void): Promise<void> {
  let failure: unknown = null
  for (let round = 0; round < 100; round += 1) {
    try {
      check()
      return
    } catch (error) {
      failure = error
    }
    await settle()
  }
  throw failure
}

async function mountOpen(): Promise<RenderResult> {
  const view = mountScreen(React.createElement(Host), { hub: HUB })
  await until(() => {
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

// The frame is a lazy import, and its first evaluation is the one cost here that scales with the
// machine's load. Paid once, outside any test, under its own generous limit.
beforeAll(async () => {
  await import('../../plugins/PluginAppFrame.js')
}, 120_000)

beforeEach(() => {
  Object.assign(tally, { evaluated: 0, mounts: 0, unmounts: 0 })
  Reflect.set(globalThis, TALLY_GLOBAL, tally)
  hub.version = '1'
  hub.hostApi = 1
  hub.fetches = []
  hub.refuse = () => null
  session.token = 'access-1'
  session.sessionToken = 'session-1'
  stubSystem().serverUrl = 'http://hub.test:8080'
  resetStubConnection()
  returnLedger.reset()
  setTestPlatform('web')
  setAdminFrameForTest(false)
  vi.stubGlobal('fetch', async (url: string) => {
    hub.fetches.push(url)
    const refused = hub.refuse()
    if (refused === 0) throw new Error('network down')
    if (refused !== null) return { ok: false, status: refused, text: async () => '' }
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
    await until(() => {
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
    await until(() => {
      expect(view.getByTestId('plugin-root').getAttribute('data-version')).toBe('2')
    })
    vi.restoreAllMocks()
    expect(returnLedger.settle(null).frames).toEqual([{ app: 'p1', outcome: 'remounted', reasons: ['version'] }])
  })

  it('loads again when the hub asks for another host API', async () => {
    const view = await mountOpen()
    hub.hostApi = 2
    const later = Date.now() + 5 * 60_000
    vi.spyOn(Date, 'now').mockImplementation(() => later)
    await backgroundAndReturn()
    await until(() => {
      expect(tally.evaluated).toBe(2)
    })
    vi.restoreAllMocks()
    expect(view.queryByTestId('plugin-root')).not.toBeNull()
  })

  it('mounts the app anew for another user on the same hub', async () => {
    const view = await mountOpen()
    session.sessionToken = 'session-2'
    session.token = 'access-other'
    rerender()
    await until(() => {
      expect(tally.mounts).toBe(2)
    })
    expect(tally.unmounts).toBe(1)
    expect(view.queryByTestId('plugin-root')).not.toBeNull()
  })
})

/** A failed load shows the way out; a loaded app shows its root. */
async function mountFailing(): Promise<RenderResult> {
  const view = mountScreen(React.createElement(Host), { hub: HUB })
  await until(() => {
    expect(view.queryByTestId('plugin-leave')).not.toBeNull()
  })
  return view
}

describe('a plugin app whose load failed', () => {
  it('starts one new load when the connection returns, and is the last used app again', async () => {
    hub.version = 'down-1'
    hub.refuse = () => 0
    const view = await mountFailing()
    expect(useAppStore.getState().lastApp).toBeNull()
    setStubConnection({ state: 'connecting' })
    rerender()
    await settle()
    hub.refuse = () => null
    setStubConnection({ state: 'connected' })
    rerender()
    await until(() => {
      expect(view.queryByTestId('plugin-root')).not.toBeNull()
    })
    expect(useAppStore.getState().lastApp).toBe('p1')
    // In the return line this is the app's own second attempt, not a retry a person asked for.
    expect(returnLedger.settle(null).frames).toEqual([{ app: 'p1', outcome: 'opened', reasons: ['first', 'recovery'] }])
  })

  it('starts one new load when a refused access token is renewed', async () => {
    hub.version = 'refused-1'
    hub.refuse = () => (session.token === 'access-1' ? 401 : null)
    const view = await mountFailing()
    session.token = 'access-2'
    rerender()
    await until(() => {
      expect(view.queryByTestId('plugin-root')).not.toBeNull()
    })
  })

  it('starts one new load when the hub is reached at another address', async () => {
    hub.version = 'route-1'
    hub.refuse = () => (stubSystem().serverUrl === 'http://hub.test:8080' ? 0 : null)
    const view = await mountFailing()
    stubSystem().serverUrl = 'http://hub-other-route.test:8080'
    rerender()
    await until(() => {
      expect(view.queryByTestId('plugin-root')).not.toBeNull()
    })
  })

  it('tries once per change: a failure that stays is not asked again by a render', async () => {
    hub.version = 'stays-1'
    hub.refuse = () => 0
    const view = await mountFailing()
    const first = hub.fetches.length
    setStubConnection({ state: 'connecting' })
    rerender()
    await settle()
    expect(hub.fetches.length).toBe(first)
    setStubConnection({ state: 'connected' })
    rerender()
    await until(() => {
      expect(hub.fetches.length).toBe(first * 2)
    })
    rerender()
    rerender()
    await settle()
    expect(hub.fetches.length).toBe(first * 2)
    expect(view.queryByTestId('plugin-leave')).not.toBeNull()
  })
})
