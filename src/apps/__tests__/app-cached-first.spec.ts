/**
 * @vitest-environment jsdom
 *
 * On a phone an app opens from the copy on the phone, at once and without the hub, and is never swapped while it is
 * open (planning#909).
 *
 * Mounted for real: `AppHost`, `AppFrames`, `PluginAppFrame`, the loader, the background check and
 * `useAppCatalog` over the hub stub. Faked: the wire, the connection context, the clock and the bundle. A START of the
 * app is a new mount over the same storage and the same files, with nothing left in memory.
 */
import { createHash } from 'node:crypto'

import { act, cleanup, fireEvent, type RenderResult } from '@testing-library/react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import AsyncStorage from '@react-native-async-storage/async-storage'
import React from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { resetStubConnection, setStubConnection } from '../../testing/connection-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { setTestPathname } from '../../testing/native-stubs/expo-router.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { readAppList, forgetAppList } from '../../data/app-list-cache.js'
import { useAppCatalog } from '../../data/use-apps.js'
import { log } from '../../lib/logger.js'
import { useLanguageStore } from '../../store/language-store.js'
import { createHeldBuilds, type HeldBuilds } from '../../plugins/held-builds.js'
import { createMemoryPluginCache, type PluginCache } from '../../plugins/plugin-cache.js'
import { APP_BUILDS_CHECK_DELAY_MS, APP_BUILDS_RECHECK_MS, AppBuildsBridge } from '../../plugins/AppBuildsBridge.js'
import { readyAppUpdates, useAppBuildsStore } from '../../plugins/app-builds-store.js'
import { APP_LOAD_SCOPE, useAppLoadMeasures } from '../../plugins/app-load-measures.js'
import { APP_HEALTHY_AFTER_MS } from '../../plugins/PluginAppFrame.js'
import { emitAppState, setTestAppState } from '../../testing/app-state-control.js'
import type { PreviousEnding } from '../../lib/crash-reporter.js'
import { createAppEndings, GOOD_AFTER_MS, type AppEndings } from '../app-endings.js'
import { useAppStore } from '../app-store.js'
import { buildShellApps } from '../shell-model.js'
import { catalogToOpen, hubAnswer, parseAppInfos, type AppCatalog } from '../app-catalog.js'
import { AppFrames } from '../AppFrames.js'
import { AppHost } from '../AppHost.js'

const tokenOf = (userId: string): string => `h.${Buffer.from(JSON.stringify({ userId })).toString('base64')}.s`
const session = vi.hoisted(() => ({ token: '' }))
vi.mock('../../app/ServerProvider.js', async (orig) => {
  const m = await orig<typeof import('../../app/ServerProvider.js')>()
  return { ...m, useServer: () => ({ ...m.useServer(), server: { id: 'hub-a', serverUrl: 'http://hub.test:8080' } as never, token: session.token, sessionToken: session.token }) }
})
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())
vi.mock('@react-navigation/native', () => ({ NavigationIndependentTree: ({ children }: { children: unknown }) => children }))
vi.mock('../../plugins/host-modules.js', async () => {
  const react = await import('react')
  return { hostRequire: () => (name: string) => (name === 'react' ? react : null) }
})
vi.mock('../../plugins/sha256.js', () => ({ sha256Hex: async (text: string) => createHash('sha256').update(text).digest('hex') }))
const previous = vi.hoisted(() => ({ ending: null as PreviousEnding | null, doc: null as string | null, endings: null as AppEndings | null }))
vi.mock('../app-endings.js', async (orig) => ({ ...(await orig<typeof import('../app-endings.js')>()), appEndings: () => previous.endings }))
const phone = vi.hoisted(() => ({ held: null as HeldBuilds | null, files: null as PluginCache | null }))
vi.mock('../../plugins/plugin-cache.js', async (orig) => ({ ...(await orig<typeof import('../../plugins/plugin-cache.js')>()), pluginCache: () => phone.files }))
vi.mock('../../plugins/phone-builds.js', () => ({ phoneBuilds: () => phone.held }))

const bundle = (version: string): string => `
  var React = require('react');
  module.exports = { hostApi: 1, default: function Root() { return React.createElement('div', { 'data-testid': 'plugin-root', 'data-version': '${version}' }) } };
`
const crashing = (version: string): string => `
  var React = require('react');
  module.exports = { hostApi: 1, default: function Root() { React.createElement('div', { 'data-version': '${version}' }); throw new Error('render boom') } };
`
const FAMILY = 'hub-a|addon-p1|app:p1'
const sha = (source: string): string => createHash('sha256').update(source).digest('hex')
const hub = { version: '1', stamp: null as string | null, listed: true, serve: (v: string): string => bundle(v), fetches: 0 }
const app = (): Record<string, unknown> => ({
  addonId: 'addon-p1',
  ...(hub.stamp === null ? {} : { assets: hub.stamp === '' ? {} : { 'n.js': { sha256: hub.stamp, bytes: 1 }, 'w.js': { sha256: hub.stamp, bytes: 1 } } }),
  app: { id: 'p1', label: { key: 'apps.p1', fallback: 'p1' }, icon: { kind: 'glyph', name: 'layers' }, entry: { kind: 'rn-plugin', native: 'n.js', web: 'w.js', hostApi: 1, version: hub.version }, reach: { kind: 'hub' }, adminOnly: false, nav: [], settings: null },
})
const HUB = { 'auth.me': () => ({ id: 'u1', username: 'user', isAdmin: true }), 'apps.listApps': () => (hub.listed ? [app()] : []) }

let cache = createMemoryPluginCache()
let index: string | null = null

/** Time passes, and everything it lets happen is committed. */
async function pass(ms: number): Promise<void> {
  await act(async () => {
    await vi.dynamicImportSettled()
    await vi.advanceTimersByTimeAsync(ms)
  })
}

const bump = { run: (): void => undefined }
const end = { now: (): void => undefined }
const seen: { catalog: AppCatalog | null } = { catalog: null }
const client: { current: QueryClient | null } = { current: null }
function Tree(): React.ReactElement {
  client.current = useQueryClient()
  seen.catalog = useAppCatalog().catalog
  const [, setN] = React.useState(0)
  bump.run = () => setN((n) => n + 1)
  return React.createElement(React.Fragment, null, React.createElement(AppHost), React.createElement(AppFrames), React.createElement(AppBuildsBridge))
}

async function start(responses: Record<string, unknown> = HUB): Promise<RenderResult> {
  cleanup()
  phone.files = cache
  const run = { alive: true }
  end.now = () => { run.alive = false }
  phone.held = createHeldBuilds({ cache, storage: { read: async () => index, write: async (text) => { if (run.alive) index = text } } })
  const ended = previous.ending
  previous.endings = createAppEndings({ read: async () => previous.doc, write: async (text) => { if (run.alive) previous.doc = text }, previous: async () => ended })
  useAppBuildsStore.getState().reset()
  useAppStore.setState({ hydrated: true, launchSettled: false, launchPreference: 'last', lastApp: 'p1', active: { appId: null }, carried: null, entryPath: null })
  const view = mountScreen(React.createElement(Tree), { hub: responses })
  await pass(200)
  return view
}
const shown = (view: RenderResult): string | null => view.queryByTestId('plugin-root')?.getAttribute('data-version') ?? null

const openApp = async (): Promise<void> => {
  act(() => useAppStore.getState().open({ appId: 'p1' }))
  await pass(200)
}

/** The app stays open until the hub's list is asked again: that is how a newer build is heard of. */
async function hubListsAgain(): Promise<void> {
  await pass(APP_BUILDS_RECHECK_MS + 100)
}

beforeAll(async () => {
  await import('../../plugins/PluginAppFrame.js')
}, 120_000)

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame'] })
  await AsyncStorage.clear()
  cache = createMemoryPluginCache()
  index = null
  previous.ending = null
  previous.doc = null
  Object.assign(hub, { version: '1', stamp: null, listed: true, serve: bundle, fetches: 0 })
  session.token = tokenOf('u1')
  resetStubConnection()
  useLanguageStore.setState({ hydrated: true, serverId: 'hub-a' })
  setTestPlatform('ios')
  setTestAppState('active')
  vi.stubGlobal('fetch', async (url: string) => {
    hub.fetches += 1
    const asked = new URL(url).searchParams.get('sha256')
    if (asked !== null && asked !== sha(hub.serve(hub.version))) return { ok: false, status: 409, text: async () => '' }
    return { ok: true, status: 200, text: async () => hub.serve(hub.version) }
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('without the hub', () => {
  it('the list and the app of the last visit open, and nothing is downloaded', async () => {
    expect(shown(await start())).toBe('1')
    expect(await cache.keys()).toEqual([`${FAMILY}@1`])
    hub.fetches = 0
    setStubConnection({ state: 'disconnected', hasSystem: false })
    expect(shown(await start())).toBe('1')
    expect(hub.fetches).toBe(0)
  })

  it('a hub that fails to answer takes nothing away: a failed read is not "no apps"', async () => {
    await start()
    const view = await start({ ...HUB, 'apps.listApps': () => { throw new Error('down') } })
    await pass(60_000)
    expect(shown(view)).toBe('1')
  })

  it('an app the hub withdrew leaves once the hub has answered, and does not come back offline', async () => {
    await start()
    hub.listed = false
    expect(shown(await start())).toBeNull()
    setStubConnection({ state: 'disconnected', hasSystem: false })
    expect(shown(await start())).toBeNull()
  })

  it('the list of one person is not read for another, and is gone once forgotten', async () => {
    await start()
    expect(await readAppList({ serverId: 'hub-a', token: tokenOf('u1') }, 'en')).toHaveLength(1)
    expect(await readAppList({ serverId: 'hub-a', token: tokenOf('u2') }, 'en')).toBeNull()
    expect(await readAppList({ serverId: 'hub-b', token: tokenOf('u1') }, 'en')).toBeNull()
    setStubConnection({ state: 'disconnected', hasSystem: false })
    session.token = tokenOf('u2')
    expect(shown(await start())).toBeNull()
    await forgetAppList('hub-a')
    expect(await readAppList({ serverId: 'hub-a', token: tokenOf('u1') }, 'en')).toBeNull()
  })
})

describe('a saved list with nothing in it', () => {
  it('does not say "no apps" while the hub has not answered', async () => {
    hub.listed = false
    await start()
    setStubConnection({ state: 'connecting', hasSystem: false })
    await start()
    const { catalog } = seen
    expect(catalog).not.toBeNull()
    if (catalog !== null) expect(buildShellApps({ catalog, activeAppId: null, translate: (l) => l.fallback }).selectorState).toBe('pending')
  })
})

describe('the saved list proves presence only', () => {
  const apps = (raw: readonly unknown[]): NonNullable<ReturnType<typeof parseAppInfos>> => parseAppInfos(raw) ?? []
  it('it is never the answer of the hub, and only an app it holds opens from it', () => {
    const saved: AppCatalog = { status: 'answered', apps: apps([app()]), saved: 'pending' }
    expect(hubAnswer(saved)).toEqual({ status: 'pending' })
    expect(hubAnswer({ ...saved, saved: 'unknown' })).toEqual({ status: 'unknown' })
    expect(catalogToOpen(saved, 'p1')).toBe(saved)
    expect(catalogToOpen(saved, 'p2')).toEqual({ status: 'pending' })
    const answered: AppCatalog = { status: 'answered', apps: [] }
    expect(hubAnswer(answered)).toBe(answered)
  })
})

describe('a newer build on the hub', () => {
  it('is fetched in the background, leaves the open app alone, and opens at the next start', async () => {
    const view = await start()
    const root = view.getByTestId('plugin-root')
    hub.version = '2'
    hub.fetches = 0
    await hubListsAgain()
    // Not while the first screens come up.
    await pass(APP_BUILDS_CHECK_DELAY_MS - 1_000)
    expect(hub.fetches).toBe(0)
    await pass(2_000)
    expect(hub.fetches).toBe(1)
    expect(view.getByTestId('plugin-root')).toBe(root)
    expect(readyAppUpdates(useAppBuildsStore.getState().byFamily).map((u) => u.version)).toEqual(['2'])
    // Closed and opened again in the same run: still the copy that ran.
    act(() => useAppStore.getState().open({ appId: null }))
    await pass(200)
    act(() => useAppStore.getState().open({ appId: 'p1' }))
    await pass(200)
    expect(shown(view)).toBe('1')

    expect(shown(await start())).toBe('2')
  })

  it('that does not evaluate falls back to the one that worked', async () => {
    await start()
    await pass(APP_HEALTHY_AFTER_MS + 100)
    hub.version = '2'
    hub.serve = () => 'throw new Error("bad build")'
    await hubListsAgain()
    await pass(APP_BUILDS_CHECK_DELAY_MS + 1_000)
    expect(shown(await start())).toBe('1')
  })

  it('the previous copy goes only after the new one stayed up', async () => {
    await start()
    await pass(APP_HEALTHY_AFTER_MS + 100)
    hub.version = '2'
    await hubListsAgain()
    await pass(APP_BUILDS_CHECK_DELAY_MS + 1_000)
    await start()
    await pass(APP_HEALTHY_AFTER_MS - 1_000)
    expect([...(await cache.keys())].sort()).toEqual([`${FAMILY}@1`, `${FAMILY}@2`])
    await pass(1_500)
    expect(await cache.keys()).toEqual([`${FAMILY}@2`])
  })
})

/** Version 1 stayed up, version 2 waits on the phone. */
async function secondWaits(serve: (v: string) => string): Promise<void> {
  await start()
  await pass(APP_HEALTHY_AFTER_MS + 100)
  hub.version = '2'
  hub.serve = serve
  await hubListsAgain()
  await pass(APP_BUILDS_CHECK_DELAY_MS + 1_000)
}

describe('a new copy that crashes while it draws', () => {
  it('Retry opens the one that worked, and so does every later start', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await secondWaits(crashing)
    const view = await start()
    expect(shown(view)).toBeNull()
    fireEvent.click(view.getByText('Try again'))
    await pass(200)
    expect(shown(view)).toBe('1')
    expect(shown(await start())).toBe('1')
  })

  it('with nothing else on the phone, a fixed build on the hub opens in the same run', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    hub.serve = crashing
    const view = await start()
    expect(shown(view)).toBeNull()
    hub.version = '2'
    hub.serve = bundle
    await hubListsAgain()
    expect(shown(view)).toBe('2')
  })
})

describe('an app that takes the whole process with it at start', () => {
  /** The process ends here: nothing of it runs any more, the marker included. */
  const killed = (): void => {
    end.now()
    cleanup()
  }
  it('does not open by itself at the next start: the Viewer does, and says why; opened by hand it is the copy that worked', async () => {
    await secondWaits(bundle)
    await start()
    killed()
    setStubConnection({ state: 'disconnected', hasSystem: false })
    const view = await start()
    expect(shown(view)).toBeNull()
    expect(useAppStore.getState().active.appId).toBeNull()
    expect(view.getByText('p1 was not opened')).toBeTruthy()
    await openApp()
    expect(shown(view)).toBe('1')
  })

  const TOLD = 'The app closed unexpectedly twice in a row. You can open p1 yourself from the apps.'
  /** The run ends with the app on screen, which had been up for long enough to prove its copy. */
  const wentDown = async (): Promise<void> => {
    await pass(APP_HEALTHY_AFTER_MS + 100)
    end.now()
    previous.ending = { at: (previous.ending?.at ?? 0) + 1, bad: true }
  }
  it('one bad ending of the whole app does not stop it; two in a row do, told once, and the Viewer is not the app used last', async () => {
    await start()
    await wentDown()
    expect(shown(await start())).toBe('1')
    await wentDown()
    const third = await start()
    expect(shown(third)).toBeNull()
    expect(third.getByText(TOLD)).toBeTruthy()
    await pass(1_000)
    expect(useAppStore.getState().lastApp).toBe('p1')
    end.now()
    previous.ending = { at: 9, bad: false }
    const fourth = await start()
    expect(shown(fourth)).toBeNull()
    expect(fourth.queryByText(TOLD)).toBeNull()
    // Opened by hand and still there after a while: it opens by itself again.
    await openApp()
    expect(shown(fourth)).toBe('1')
    await pass(GOOD_AFTER_MS + 100)
    await wentDown()
    expect(shown(await start())).toBe('1')
  })
  it('a page of the shell over the app is what was on screen', async () => {
    const goTo = async (path: string): Promise<void> => {
      setTestPathname(path)
      act(() => bump.run())
      await pass(100)
    }
    for (let run = 0; run < 2; run += 1) {
      expect(shown(await start())).toBe('1')
      await goTo('/general-settings')
      await wentDown()
      setTestPathname('/cameras')
    }
    expect(shown(await start())).toBe('1')
  })

  it('a person who leaves the app while it opens condemns nothing', async () => {
    await secondWaits(bundle)
    await start()
    act(() => emitAppState('background'))
    await pass(10)
    killed()
    setTestAppState('active')
    expect(shown(await start())).toBe('2')
  })

  it('nor one who leaves while the copy is still being evaluated, before anything of it is on screen', async () => {
    let evaluated = 0
    vi.stubGlobal('duringEvaluation', () => {
      evaluated += 1
      emitAppState('background')
    })
    await start()
    await pass(APP_HEALTHY_AFTER_MS + 100)
    hub.version = '2'
    hub.serve = (v) => `duringEvaluation();${bundle(v)}`
    await hubListsAgain()
    await pass(APP_BUILDS_CHECK_DELAY_MS + 1_000)
    expect(evaluated).toBe(0)
    await start()
    expect(evaluated).toBe(1)
    killed()
    setTestAppState('active')
    vi.stubGlobal('duringEvaluation', () => undefined)
    expect(shown(await start())).toBe('2')
  })
})

describe('a hub that gives checksums', () => {
  it('a list out of date is read again and the app opens (first opening, no copy)', async () => {
    hub.stamp = sha(bundle('0'))
    let answers = 0
    const view = await start({ ...HUB, 'apps.listApps': () => { answers += 1; if (answers > 1) hub.stamp = sha(bundle('1')); return [app()] } })
    await pass(1_000)
    expect(shown(view)).toBe('1')
    expect(await cache.keys()).toEqual([`${FAMILY}@${sha(bundle('1'))}`])
  })
  it('a browser keeps the app while the hub cannot read its file, and loads other bytes under the same version', async () => {
    setTestPlatform('web')
    hub.stamp = sha(bundle('1'))
    const view = await start()
    const root = view.getByTestId('plugin-root')
    const list = async (): Promise<void> => {
      act(() => bump.run())
      await act(async () => { await client.current?.invalidateQueries({ queryKey: ['v2', 'apps'] }) })
      await pass(200)
    }
    hub.stamp = ''
    await list()
    expect(view.getByTestId('plugin-root')).toBe(root)
    hub.serve = () => bundle('other')
    hub.stamp = sha(bundle('other'))
    await list()
    expect(shown(view)).toBe('other')
  })
})

describe('an app the hub withdrew', () => {
  it('is no longer among the updates a restart brings', async () => {
    await secondWaits(bundle)
    expect(readyAppUpdates(useAppBuildsStore.getState().byFamily)).toHaveLength(1)
    hub.listed = false
    await hubListsAgain()
    expect(readyAppUpdates(useAppBuildsStore.getState().byFamily)).toEqual([])
  })
})

describe('in a browser', () => {
  it('there is no saved list and no background check: the app is loaded from the hub', async () => {
    setTestPlatform('web')
    expect(shown(await start())).toBe('1')
    expect(await readAppList({ serverId: 'hub-a', token: tokenOf('u1') }, 'en')).toBeNull()
    hub.version = '2'
    await hubListsAgain()
    await pass(APP_BUILDS_CHECK_DELAY_MS * 2)
    expect(useAppBuildsStore.getState().byFamily).toEqual({})
    setStubConnection({ state: 'disconnected', hasSystem: false })
    expect(shown(await start())).toBeNull()
  })
})

describe('what a load cost', () => {
  it('is logged once per load and kept as the last value of the app', async () => {
    useAppLoadMeasures.setState({ last: {} })
    const info = vi.spyOn(log, 'info')
    await start()
    await pass(1_000)
    act(() => bump.run())
    await pass(1_000)
    const lines = info.mock.calls.filter(([scope]) => scope === APP_LOAD_SCOPE)
    expect(lines).toHaveLength(1)
    expect(lines[0]?.[2]).toMatchObject({ app: 'p1', build: '1', bytes: bundle('1').length, readMs: expect.any(Number), evalMs: expect.any(Number), firstRenderMs: expect.any(Number) })
    expect(useAppLoadMeasures.getState().last['p1']).toMatchObject({ build: '1', from: 'network' })
  })
})
