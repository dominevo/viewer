/**
 * @vitest-environment jsdom
 *
 * "Beta updates" over the apps of a phone (planning#909): which build is fetched, told and opened, and that turning it
 * never touches what is on screen.
 *
 * Mounted for real: `AppHost`, `AppFrames`, `PluginAppFrame`, the loader, the background check and `useAppCatalog` over
 * the hub stub. Faked: the wire, the connection context, the clock and the bundles. A START is a new mount over the same
 * storage and the same files.
 */
import { createHash } from 'node:crypto'

import { act, cleanup, type RenderResult } from '@testing-library/react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import React from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { resetStubConnection, setStubConnection } from '../../testing/connection-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { setTestAppState } from '../../testing/app-state-control.js'
import { followsBeta } from '../../app/update-track-native.js'
import { createHeldBuilds, type HeldBuilds } from '../../plugins/held-builds.js'
import { createMemoryPluginCache, type PluginCache } from '../../plugins/plugin-cache.js'
import { APP_BUILDS_CHECK_DELAY_MS, APP_BUILDS_RECHECK_MS, AppBuildsBridge } from '../../plugins/AppBuildsBridge.js'
import { readyAppUpdates, useAppBuildsStore } from '../../plugins/app-builds-store.js'
import { APP_HEALTHY_AFTER_MS } from '../../plugins/PluginAppFrame.js'
import type { WithdrawnBuild } from '../../plugins/withdrawn-builds.js'
import { DEVICE_SETTINGS_DEFAULTS, useDeviceSettingsStore } from '../../store/device-settings-store.js'
import { useLanguageStore } from '../../store/language-store.js'
import { useAppStore } from '../app-store.js'
import { AppFrames } from '../AppFrames.js'
import { AppHost } from '../AppHost.js'

vi.mock('../../app/ServerProvider.js', async (orig) => {
  const m = await orig<typeof import('../../app/ServerProvider.js')>()
  const token = `h.${Buffer.from(JSON.stringify({ userId: 'u1' })).toString('base64')}.s`
  return { ...m, useServer: () => ({ ...m.useServer(), server: { id: 'hub-a', serverUrl: 'http://hub.test:8080' } as never, token, sessionToken: token }) }
})
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())
vi.mock('@react-navigation/native', () => ({ NavigationIndependentTree: ({ children }: { children: unknown }) => children }))
vi.mock('../../plugins/host-modules.js', async () => {
  const react = await import('react')
  return { hostRequire: () => (name: string) => (name === 'react' ? react : null) }
})
vi.mock('../../plugins/sha256.js', () => ({ sha256Hex: async (text: string) => createHash('sha256').update(text).digest('hex') }))
const phone = vi.hoisted(() => ({ held: null as HeldBuilds | null, files: null as PluginCache | null }))
vi.mock('../../plugins/plugin-cache.js', async (orig) => ({ ...(await orig<typeof import('../../plugins/plugin-cache.js')>()), pluginCache: () => phone.files }))
vi.mock('../../plugins/phone-builds.js', () => ({ phoneBuilds: () => phone.held }))
const recalled = vi.hoisted(() => ({ list: [] as readonly WithdrawnBuild[] }))
vi.mock('../../plugins/withdrawn-builds.js', async (orig) => {
  const real = await orig<typeof import('../../plugins/withdrawn-builds.js')>()
  return { ...real, isWithdrawn: (build: WithdrawnBuild) => real.isWithdrawn(build, recalled.list), isWithdrawnCopy: (family: string, version: string) => real.isWithdrawnCopy(family, version, recalled.list) }
})

const bundle = (version: string): string => `
  var React = require('react');
  module.exports = { hostApi: 1, default: function Root() { return React.createElement('div', { 'data-testid': 'plugin-root', 'data-version': '${version}' }) } };
`
const sha = (source: string): string => createHash('sha256').update(source).digest('hex')
/** What the hub serves: the source by asset path, and the entry. */
const hub = { files: {} as Record<string, string>, entry: {} as Record<string, unknown>, asked: [] as string[] }
const buildOf = (path: string, version: string): Record<string, unknown> => ({ native: path, web: 'w.js', hostApi: 1, version })
function serve(stable: string | null, beta: string | null): void {
  hub.files = { ...(stable === null ? {} : { 's.js': bundle(stable) }), ...(beta === null ? {} : { 'b.js': bundle(beta) }) }
  hub.entry = { kind: 'rn-plugin', ...(stable === null ? {} : buildOf('s.js', stable)), ...(beta === null ? {} : { beta: buildOf('b.js', beta) }) }
}
const app = (): Record<string, unknown> => ({
  addonId: 'addon-p1',
  assets: Object.fromEntries(Object.entries(hub.files).map(([path, source]) => [path, { sha256: sha(source), bytes: source.length }])),
  app: { id: 'p1', label: { key: 'apps.p1', fallback: 'p1' }, icon: { kind: 'glyph', name: 'layers' }, entry: hub.entry, reach: { kind: 'hub' }, adminOnly: false, nav: [], settings: null },
})
const HUB = { 'auth.me': () => ({ id: 'u1', username: 'user', isAdmin: true }), 'apps.listApps': () => [app()] }

let cache = createMemoryPluginCache()
let index: string | null = null

async function pass(ms: number): Promise<void> {
  await act(async () => {
    await vi.dynamicImportSettled()
    await vi.advanceTimersByTimeAsync(ms)
  })
}
const round = (): Promise<void> => pass(APP_BUILDS_CHECK_DELAY_MS + 1_000)
const listAgain = (): Promise<void> => pass(APP_BUILDS_RECHECK_MS + 100)

function turnBeta(on: boolean): void {
  act(() => useDeviceSettingsStore.setState({ settings: { ...DEVICE_SETTINGS_DEFAULTS, updatesTrackOverride: on ? 'beta' : null }, hydrated: true }))
}
function Tree(): React.ReactElement {
  return React.createElement(React.Fragment, null, React.createElement(AppHost), React.createElement(AppFrames), React.createElement(AppBuildsBridge))
}
async function start(): Promise<RenderResult> {
  cleanup()
  phone.files = cache
  phone.held = createHeldBuilds({ cache, followsBeta, storage: { read: async () => index, write: async (text) => { index = text } } })
  useAppBuildsStore.getState().reset()
  useAppStore.setState({ hydrated: true, launchSettled: false, launchPreference: 'last', lastApp: 'p1', active: { appId: null }, carried: null, entryPath: null })
  const view = mountScreen(React.createElement(Tree), { hub: HUB })
  await pass(200)
  return view
}
const shown = (view: RenderResult): string | null => view.queryByTestId('plugin-root')?.getAttribute('data-version') ?? null
const ready = (): readonly unknown[] => readyAppUpdates(useAppBuildsStore.getState().byFamily).map(({ version, beta }) => [version, beta ?? false])

beforeAll(async () => {
  await import('../../plugins/PluginAppFrame.js')
}, 120_000)
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame'] })
  await AsyncStorage.clear()
  cache = createMemoryPluginCache()
  index = null
  hub.asked = []
  recalled.list = []
  resetStubConnection()
  useLanguageStore.setState({ hydrated: true, serverId: 'hub-a' })
  setTestPlatform('ios')
  setTestAppState('active')
  turnBeta(false)
  vi.stubGlobal('fetch', async (url: string) => {
    const at = new URL(url)
    const path = at.pathname.split('/').pop() ?? ''
    hub.asked.push(path)
    const source = hub.files[path]
    if (source === undefined) return { ok: false, status: 404, text: async () => '' }
    if (at.searchParams.get('sha256') !== sha(source)) return { ok: false, status: 409, text: async () => '' }
    return { ok: true, status: 200, text: async () => source }
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('with the switch off', () => {
  it('a beta on the hub is not fetched, shown or told', async () => {
    serve('0.2.3', '0.3.0')
    const view = await start()
    await round()
    expect(shown(view)).toBe('0.2.3')
    expect(hub.asked).toEqual(['s.js'])
    expect(ready()).toEqual([])
  })
  it('an app that exists only as beta is not there', async () => {
    serve(null, '0.3.0')
    const view = await start()
    await round()
    expect(shown(view)).toBeNull()
    expect(hub.asked).toEqual([])
  })
})

describe('with the switch on', () => {
  it('the beta opens, and one that exists only as beta too', async () => {
    turnBeta(true)
    serve('0.2.3', '0.3.0')
    expect(shown(await start())).toBe('0.3.0')
    cache = createMemoryPluginCache()
    index = null
    serve(null, '0.4.0')
    expect(shown(await start())).toBe('0.4.0')
  })
  it('a promotion downloads nothing, also on a phone that then turns beta off', async () => {
    turnBeta(true)
    serve('0.2.3', '0.3.0')
    await start()
    await pass(APP_HEALTHY_AFTER_MS + 100)
    hub.asked = []
    // The bytes of the beta are the stable build now, under the stable name.
    serve('0.3.0', null)
    await listAgain()
    await round()
    turnBeta(false)
    await round()
    expect(shown(await start())).toBe('0.3.0')
    await round()
    expect(hub.asked).toEqual([])
    expect(ready()).toEqual([])
  })
  it('a beta that is withdrawn gives way to the stable build at the next start, not under the hands', async () => {
    turnBeta(true)
    serve('0.2.3', '0.3.0')
    const view = await start()
    const root = view.getByTestId('plugin-root')
    serve('0.2.3', null)
    await listAgain()
    await round()
    expect(view.getByTestId('plugin-root')).toBe(root)
    expect(ready()).toEqual([['0.2.3', false]])
    expect(shown(await start())).toBe('0.2.3')
  })
})

describe('turning it while an app is open', () => {
  it('on: the app stays, the beta is fetched and told as one, and opens at the next start', async () => {
    serve('0.2.3', '0.3.0')
    const view = await start()
    const root = view.getByTestId('plugin-root')
    turnBeta(true)
    await round()
    expect(view.getByTestId('plugin-root')).toBe(root)
    expect(ready()).toEqual([['0.3.0', true]])
    expect(shown(await start())).toBe('0.3.0')
  })
  it('off, without the hub: a beta that waits is not told any more at once, and the next start opens the stable copy', async () => {
    serve('0.2.3', '0.3.0')
    await start()
    await pass(APP_HEALTHY_AFTER_MS + 100)
    turnBeta(true)
    await round()
    expect(ready()).toEqual([['0.3.0', true]])
    setStubConnection({ state: 'disconnected', hasSystem: false })
    turnBeta(false)
    await pass(10)
    expect(ready()).toEqual([])
    expect(shown(await start())).toBe('0.2.3')
  })
})

describe('a beta made for a newer app than this one', () => {
  it('is not fetched: the stable build opens', async () => {
    turnBeta(true)
    serve('0.2.3', '0.3.0')
    hub.entry = { ...hub.entry, beta: { ...buildOf('b.js', '0.3.0'), hostApi: 999 } }
    const view = await start()
    await round()
    expect(shown(view)).toBe('0.2.3')
    expect(hub.asked).toEqual(['s.js'])
  })
})

describe('a build withdrawn by an update of this app', () => {
  it('gives way at the next start to the copy that last stayed up, and is not fetched again', async () => {
    serve('0.2.3', null)
    await start()
    await pass(APP_HEALTHY_AFTER_MS + 100)
    serve('0.3.0', null)
    await listAgain()
    await round()
    expect(ready()).toEqual([['0.3.0', false]])
    recalled.list = [{ addonId: 'addon-p1', appId: 'p1', version: '0.3.0' }]
    hub.asked = []
    expect(shown(await start())).toBe('0.2.3')
    await round()
    expect(hub.asked).toEqual([])
    expect(ready()).toEqual([])
  })
  it('that is all there is does not open by itself, and nothing false is said of it; by hand it shows the refusal, not an empty screen', async () => {
    serve('0.3.0', null)
    await start()
    await pass(APP_HEALTHY_AFTER_MS + 100)
    recalled.list = [{ addonId: 'addon-p1', appId: 'p1', version: '0.3.0' }]
    hub.asked = []
    const view = await start()
    expect(useAppStore.getState().active.appId).toBeNull()
    expect(view.queryByTestId('plugin-leave')).toBeNull()
    expect(view.queryByText('p1 was not opened')).toBeNull()
    expect(useAppStore.getState().lastApp).toBe('p1')
    act(() => useAppStore.getState().open({ appId: 'p1' }))
    await round()
    expect(shown(view)).toBeNull()
    expect(view.getByTestId('plugin-leave')).toBeTruthy()
    expect(hub.asked).toEqual([])
  })
})

it('an app of which the phone holds nothing does not open by itself into a withdrawn build either', async () => {
  serve('0.3.0', null)
  recalled.list = [{ addonId: 'addon-p1', appId: 'p1', version: '0.3.0' }]
  const view = await start()
  expect(useAppStore.getState().active.appId).toBeNull()
  expect(view.queryByText('p1 was not opened')).toBeNull()
  expect(hub.asked).toEqual([])
})

describe('a beta that does not work', () => {
  it('gives way to the stable build, which goes on being updated', async () => {
    turnBeta(true)
    serve('0.2.3', '0.3.0')
    hub.files['b.js'] = 'throw new Error("bad beta")'
    expect(shown(await start())).toBe('0.2.3')
    await pass(APP_HEALTHY_AFTER_MS + 100)
    serve('0.2.4', '0.3.0')
    hub.files['b.js'] = 'throw new Error("bad beta")'
    await listAgain()
    await round()
    expect(shown(await start())).toBe('0.2.4')
  })
})

describe('a build refused when it was evaluated', () => {
  it('is not asked for again at later starts, until the hub lists other bytes', async () => {
    turnBeta(true)
    const bad = (): void => {
      serve('0.2.3', '0.3.0')
      hub.files['b.js'] = 'throw new Error("bad beta")'
    }
    bad()
    await start()
    await pass(APP_HEALTHY_AFTER_MS + 100)
    hub.asked = []
    for (let run = 0; run < 2; run += 1) {
      expect(shown(await start())).toBe('0.2.3')
      await round()
      expect(ready()).toEqual([])
    }
    expect(hub.asked).toEqual([])
    serve('0.2.3', '0.3.0')
    await listAgain()
    await round()
    expect(hub.asked).toEqual(['b.js'])
    expect(ready()).toEqual([['0.3.0', true]])
  })
})

describe('at a cold start', () => {
  it('no build is fetched before the settings of the phone are read', async () => {
    serve('0.2.3', '0.3.0')
    act(() => useDeviceSettingsStore.setState({ settings: DEVICE_SETTINGS_DEFAULTS, hydrated: false }))
    const view = await start()
    expect(hub.asked).toEqual([])
    turnBeta(true)
    await pass(200)
    expect(shown(view)).toBe('0.3.0')
    expect(hub.asked).toEqual(['b.js'])
  })
})
