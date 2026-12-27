/** The background check of the hub's apps (planning#909): one at a time, verified, confirmed, stored beside. */
import { createHash } from 'node:crypto'

import { describe, expect, it, vi } from 'vitest'

import { parseAppInfos, type AppInfo } from '../../apps/app-catalog.js'
import { pluginApps, updateAppBuilds, type AppBuildUpdaterDeps } from '../app-build-updater.js'
import { useAppBuildsStore, type AppBuildStatus } from '../app-builds-store.js'
import { confirmBuild } from '../confirm-build.js'
import { BACKOFF_FIRST_MS, createDownloadBackoff } from '../download-backoff.js'
import { createHeldBuilds, type HeldBuilds } from '../held-builds.js'
import { createMemoryPluginCache, type PluginCache } from '../plugin-cache.js'
import { fetchPluginText } from '../plugin-download.js'
import { loadPlugin } from '../plugin-loader.js'
import { pluginRefOf } from '../plugin-ref.js'
import { verifyBuild } from '../verify-build.js'

const sha = (source: string): string => createHash('sha256').update(source).digest('hex')
const GOOD = 'module.exports.hostApi = 1'
const app = (id: string, version: string, hostApi = 1): AppInfo => ({
  addonId: `addon-${id}`,
  app: { id, label: { key: `apps.${id}`, fallback: id }, icon: { kind: 'glyph', name: 'layers' }, entry: { kind: 'rn-plugin', native: 'n.js', web: 'w.js', hostApi, version }, reach: { kind: 'hub' }, adminOnly: false, nav: [], settings: null },
})
const family = (id: string): string => `h|addon-${id}|app:${id}`

function rig(over: Partial<AppBuildUpdaterDeps> = {}, held?: HeldBuilds) {
  const cache: PluginCache = createMemoryPluginCache()
  const seen: Record<string, AppBuildStatus> = {}
  const phases: string[] = []
  const deps: AppBuildUpdaterDeps = {
    held: held ?? createHeldBuilds({ cache, storage: { read: async () => null, write: async () => undefined } }),
    hostApi: 5,
    alive: () => true,
    report: (f, status) => { seen[f] = status; phases.push(`${status.label.fallback}:${status.phase}`) },
    refOf: ({ addonId, app: { id, entry }, assets }) => pluginRefOf({ hubId: 'h', addonId, appId: id, entry, assets, platform: 'ios', serverUrl: 'https://hub', token: null }),
    download: vi.fn(async () => GOOD),
    confirm: async () => 'same',
    digest: async (source) => sha(source),
    moved: vi.fn(),
    backoff: createDownloadBackoff(),
    busy: () => false,
    ...over,
  }
  return { cache, deps, seen, phases }
}

describe('a round', () => {
  it('fetches what the phone does not hold, one app at a time', async () => {
    let open = 0
    let most = 0
    const download = vi.fn(async () => {
      open += 1
      most = Math.max(most, open)
      await new Promise((r) => setTimeout(r, 1))
      open -= 1
      return GOOD
    })
    const { deps, cache } = rig({ download })
    expect(await updateAppBuilds([app('a', '1'), app('b', '1')], deps)).toBe(true)
    expect(download).toHaveBeenCalledTimes(2)
    expect(most).toBe(1)
    expect([...(await cache.keys())].sort()).toEqual([`${family('a')}@1`, `${family('b')}@1`])
    // Nothing moved: nothing is downloaded again.
    await updateAppBuilds([app('a', '1'), app('b', '1')], deps)
    expect(download).toHaveBeenCalledTimes(2)
  })

  it('reports a newer build as ready beside the one that runs, and a first copy as nothing', async () => {
    const { deps, seen } = rig()
    await updateAppBuilds([app('a', '1')], deps)
    expect(seen[family('a')]).toMatchObject({ running: '1', next: null, phase: 'idle' })
    await updateAppBuilds([app('a', '2')], deps)
    expect(seen[family('a')]).toMatchObject({ running: '1', next: '2', phase: 'idle' })
  })

  it('stores nothing that does not compile (a page of the hub, a download cut short), and goes on', async () => {
    const bodies = ['<!DOCTYPE html><html></html>', 'module.exports = {', GOOD]
    const { deps, cache, phases } = rig({ download: async () => bodies.shift() ?? '' })
    expect(await updateAppBuilds([app('a', '1'), app('b', '1'), app('c', '1')], deps)).toBe(false)
    expect(await cache.keys()).toEqual([`${family('c')}@1`])
    expect(phases).toEqual(['a:downloading', 'a:failed', 'b:downloading', 'b:failed', 'c:downloading', 'c:idle'])
  })

  it('does not run a bundle to verify it', async () => {
    Reflect.deleteProperty(globalThis, '__ran')
    const { deps, cache } = rig({ download: async () => 'globalThis.__ran = true' })
    await updateAppBuilds([app('a', '1')], deps)
    expect(await cache.keys()).toHaveLength(1)
    expect(Reflect.get(globalThis, '__ran')).toBeUndefined()
  })

  it('never stores new bytes under the old build: the hub updated the app between the list and the download', async () => {
    let listed = app('a', '1')
    const { deps, cache } = rig({
      download: async () => { listed = app('a', '2'); return 'module.exports.build = 2' },
      confirm: ({ addonId, app: { id } }, ref) => confirmBuild({ addonId, appId: id, platform: 'ios' }, ref.build, async () => [listed]),
    })
    expect(await updateAppBuilds([app('a', '1')], deps)).toBe(false)
    expect(await cache.keys()).toEqual([])
    await updateAppBuilds([listed], deps)
    expect(await cache.keys()).toEqual([`${family('a')}@2`])
  })

  it('stores nothing that nobody could confirm: the round is tried again later', async () => {
    const { deps, cache, seen } = rig({ confirm: async () => 'unknown' })
    expect(await updateAppBuilds([app('a', '1')], deps)).toBe(false)
    expect(await cache.keys()).toEqual([])
    expect(seen[family('a')]).toMatchObject({ next: null, phase: 'failed' })
    expect(deps.moved).not.toHaveBeenCalled()
  })

  it('leaves an app built for a newer host alone: the copy held stays', async () => {
    const { deps, seen } = rig()
    await updateAppBuilds([app('a', '1')], deps)
    await updateAppBuilds([app('a', '2', 6)], deps)
    expect(deps.download).toHaveBeenCalledTimes(1)
    expect(seen[family('a')]).toMatchObject({ running: '1', next: null })
  })

  it('leaves one alone that asks for a host module this app lacks', async () => {
    const { deps } = rig({ refOf: ({ addonId, app: { id, entry }, assets }) => ({ ...pluginRefOf({ hubId: 'h', addonId, appId: id, entry, assets, platform: 'ios', serverUrl: '', token: null }), unfit: { hostApi: 1, missing: ['x'] } }) })
    expect(await updateAppBuilds([app('a', '1')], deps)).toBe(true)
    expect(deps.download).not.toHaveBeenCalled()
  })

  it('stops between apps once the round belongs to nobody', async () => {
    let alive = true
    const download = vi.fn(async () => { alive = false; return GOOD })
    const { deps } = rig({ download, alive: () => alive })
    await updateAppBuilds([app('a', '1'), app('b', '1')], deps)
    expect(download).toHaveBeenCalledTimes(1)
  })
})

describe('a build that cannot be fetched', () => {
  it('is not asked again at the next round, but after a while, and then less and less often', async () => {
    let now = 0
    const download = vi.fn(async (): Promise<string> => { throw new Error('HTTP 500') })
    const { deps, seen } = rig({ download, backoff: createDownloadBackoff(() => now) })
    const round = (): Promise<boolean> => updateAppBuilds([app('a', '1')], deps)
    await round()
    await round()
    expect(download).toHaveBeenCalledTimes(1)
    expect(seen[family('a')]?.phase).toBe('failed')
    now = BACKOFF_FIRST_MS
    await round()
    expect(download).toHaveBeenCalledTimes(2)
    now += BACKOFF_FIRST_MS
    await round()
    expect(download).toHaveBeenCalledTimes(2)
    // Another build is another matter.
    await updateAppBuilds([app('a', '2')], deps)
    expect(download).toHaveBeenCalledTimes(3)
  })
  it('says nothing against the build when the connection went away under it', async () => {
    let alive = true
    const download = vi.fn(async (): Promise<string> => { alive = false; throw new Error('Network request failed') })
    const { deps } = rig({ download, alive: () => alive })
    await updateAppBuilds([app('a', '1')], deps)
    alive = true
    await updateAppBuilds([app('a', '1')], deps)
    expect(download).toHaveBeenCalledTimes(2)
  })
})

describe('while the person watches, talks or transfers', () => {
  it('a build is downloaded, confirmed and stored all the same: only the compile is left out', async () => {
    const confirm = vi.fn(async () => 'same' as const)
    const { deps, cache } = rig({ confirm, busy: () => true })
    expect(await updateAppBuilds([app('a', '1')], deps)).toBe(true)
    expect(deps.download).toHaveBeenCalledTimes(1)
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(await cache.keys()).toEqual([`${family('a')}@1`])
  })
  it('bytes nobody confirms are not stored', async () => {
    const { deps, cache } = rig({ confirm: async () => 'unknown', busy: () => true })
    expect(await updateAppBuilds([app('a', '1')], deps)).toBe(false)
    expect(await cache.keys()).toEqual([])
  })
  it('a copy stored without the compile check that is no bundle gives way to the proven one at the next start', async () => {
    const RUNS = 'module.exports.default = function Root() { return null }; module.exports.hostApi = 1'
    const cache = createMemoryPluginCache()
    let index: string | null = null
    const start = (): HeldBuilds => createHeldBuilds({ cache, storage: { read: async () => index, write: async (text) => { index = text } } })
    const first = start()
    await first.store(family('a'), '1', RUNS)
    await first.proved(family('a'), '1')
    const { deps } = rig({ busy: () => true, download: async () => '<!DOCTYPE html><html></html>' }, first)
    expect(await updateAppBuilds([app('a', '2')], deps)).toBe(true)

    const second = start()
    expect(await second.inspect(family('a'))).toMatchObject({ running: '2' })
    const [listed] = pluginApps([app('a', '2')])
    if (listed === undefined) throw new Error('expected an app')
    const fetchText = vi.fn(async () => RUNS)
    expect(await loadPlugin(deps.refOf(listed), { fetchText, cache, require: () => null, confirm: async () => 'same', held: second })).toMatchObject({ status: 'ok', from: 'cache', build: '1' })
    expect(fetchText).not.toHaveBeenCalled()
    expect(await cache.keys()).toEqual([`${family('a')}@1`])
  })
})

describe('the store of what is ready', () => {
  it('forgets an app the hub withdrew', async () => {
    const { deps } = rig({ report: useAppBuildsStore.getState().report })
    await updateAppBuilds([app('a', '1'), app('b', '1')], deps)
    useAppBuildsStore.getState().retain([family('b')])
    expect(Object.keys(useAppBuildsStore.getState().byFamily)).toEqual([family('b')])
    useAppBuildsStore.getState().reset()
  })
})

describe('a hub that gives checksums', () => {
  const NEWER = 'module.exports.hostApi = 1; module.exports.n = 2'
  const stamped = (version: string, source: string | null): AppInfo => ({ ...app('a', version), assets: source === null ? {} : { 'n.js': { sha256: sha(source), bytes: source.length } } })
  const verify: AppBuildUpdaterDeps['confirm'] = (_info, ref, source) => verifyBuild(ref, source, { digest: async (s) => sha(s), canAlwaysHash: true, ask: async () => 'same' })

  it('keeps the copy under the checksum of its bytes, and names it by the version', async () => {
    const { deps, cache, seen } = rig({ confirm: verify })
    await updateAppBuilds([stamped('1', GOOD)], deps)
    expect(await cache.keys()).toEqual([`${family('a')}@${sha(GOOD)}`])
    expect(seen[family('a')]).toMatchObject({ runningVersion: '1', next: null })
  })
  it('the same bytes under another version are not an update; other bytes under the same version are', async () => {
    const { deps, seen } = rig({ confirm: verify })
    await updateAppBuilds([stamped('1', GOOD)], deps)
    await updateAppBuilds([stamped('2', GOOD)], deps)
    expect(deps.download).toHaveBeenCalledTimes(1)
    expect(seen[family('a')]).toMatchObject({ next: null, runningVersion: '2' })
    await updateAppBuilds([stamped('2', NEWER)], { ...deps, download: async () => NEWER })
    expect(seen[family('a')]).toMatchObject({ next: sha(NEWER), nextVersion: '2' })
  })
  it('stores nothing whose bytes hash to something else, and reads the list again', async () => {
    const { deps, cache, seen } = rig({ confirm: verify, download: async () => NEWER })
    expect(await updateAppBuilds([stamped('1', GOOD)], deps)).toBe(false)
    expect(await cache.keys()).toEqual([])
    expect(deps.moved).toHaveBeenCalledTimes(1)
    expect(seen[family('a')]?.phase).toBe('idle')
  })
  it('listed bytes that do not compile are not downloaded again, at this start or a later one', async () => {
    const BAD = 'module.exports = {'
    const cache = createMemoryPluginCache()
    let text: string | null = null
    const start = (): HeldBuilds => createHeldBuilds({ cache, storage: { read: async () => text, write: async (next) => { text = next } } })
    const download = vi.fn(async () => BAD)
    for (let run = 0; run < 2; run += 1) {
      const { deps, seen } = rig({ confirm: verify, download }, start())
      await updateAppBuilds([stamped('1', BAD)], deps)
      expect(seen[family('a')]?.phase).toBe('failed')
    }
    expect(download).toHaveBeenCalledTimes(1)
  })
  it('a refusal of the hub (409) keeps the copy that runs and reads the list again', async () => {
    const { deps, seen } = rig({ confirm: verify })
    await updateAppBuilds([stamped('1', GOOD)], deps)
    const refused = { ...deps, download: () => fetchPluginText('https://hub/n.js', { version: '2', sha256: sha(NEWER) }, undefined, async () => ({ ok: false, status: 409, text: async () => '' })) }
    expect(await updateAppBuilds([stamped('2', NEWER)], refused)).toBe(false)
    expect(deps.moved).toHaveBeenCalledTimes(1)
    expect(seen[family('a')]).toMatchObject({ running: sha(GOOD), next: null, phase: 'idle' })
  })
  it('the same bytes refused twice are a failure, told and not repeated; the first time only the list was old', async () => {
    const download = vi.fn(async () => NEWER)
    const { deps, seen } = rig({ confirm: verify, download })
    await updateAppBuilds([stamped('1', GOOD)], deps)
    expect(seen[family('a')]?.phase).toBe('idle')
    await updateAppBuilds([stamped('1', GOOD)], deps)
    expect(seen[family('a')]?.phase).toBe('failed')
    expect(deps.moved).toHaveBeenCalledTimes(1)
    await updateAppBuilds([stamped('1', GOOD)], deps)
    expect(download).toHaveBeenCalledTimes(2)
  })
  it('a checksum the hub calls invalid (400) is our fault: failed at once, never repeated', async () => {
    let now = 0
    const download = vi.fn(() => fetchPluginText('https://hub/n.js', { version: '1', sha256: sha(GOOD) }, undefined, async () => ({ ok: false, status: 400, text: async () => '' })))
    const { deps, seen } = rig({ confirm: verify, download, backoff: createDownloadBackoff(() => now) })
    await updateAppBuilds([stamped('1', GOOD)], deps)
    expect(seen[family('a')]?.phase).toBe('failed')
    expect(deps.moved).not.toHaveBeenCalled()
    now = Number.MAX_SAFE_INTEGER
    await updateAppBuilds([stamped('1', GOOD)], deps)
    expect(download).toHaveBeenCalledTimes(1)
  })
  it('a key missing from one list and back in the next changes nothing: no download, no update, the copy stays', async () => {
    const { deps, cache, seen } = rig({ confirm: verify })
    await updateAppBuilds([stamped('1', GOOD)], deps)
    const before = { keys: await cache.keys(), status: seen[family('a')] }
    for (const source of [null, GOOD, null]) {
      expect(await updateAppBuilds([stamped('1', source)], deps)).toBe(true)
      expect(await cache.keys()).toEqual(before.keys)
      expect(seen[family('a')]).toEqual(before.status)
    }
    expect(deps.download).toHaveBeenCalledTimes(1)
    expect(deps.moved).not.toHaveBeenCalled()
  })
  it('a file the hub could not read is not an update', async () => {
    const { deps, seen } = rig({ confirm: verify })
    await updateAppBuilds([stamped('1', GOOD)], deps)
    expect(await updateAppBuilds([stamped('2', null)], deps)).toBe(true)
    expect(deps.download).toHaveBeenCalledTimes(1)
    expect(seen[family('a')]).toMatchObject({ running: sha(GOOD), next: null })
  })
  it('a copy kept under its version takes the checksum as its name: no download, no update to announce', async () => {
    const { deps, cache, seen } = rig({ confirm: verify })
    await updateAppBuilds([app('a', '1')], deps)
    await updateAppBuilds([stamped('1', GOOD)], deps)
    expect(deps.download).toHaveBeenCalledTimes(1)
    expect(await cache.keys()).toEqual([`${family('a')}@${sha(GOOD)}`])
    expect(seen[family('a')]).toMatchObject({ running: sha(GOOD), next: null, runningVersion: '1' })
  })
  it('a phone that cannot hash stores nothing; a browser asks the hub instead', async () => {
    const ref = pluginRefOf({ hubId: 'h', addonId: 'x', appId: 'x', entry: { native: 'n.js', web: 'w.js', version: '1', hostApi: 1 }, assets: { 'n.js': { sha256: sha(GOOD), bytes: 1 } }, platform: 'ios', serverUrl: 'https://hub', token: null })
    const check = { digest: async () => { throw new Error('no crypto') }, ask: async () => 'same' as const }
    expect(await verifyBuild(ref, GOOD, { ...check, canAlwaysHash: true })).toBe('unknown')
    expect(await verifyBuild(ref, GOOD, { ...check, canAlwaysHash: false })).toBe('same')
  })
  it('the file is asked by checksum, and by version from a hub that gives none', async () => {
    const urls: string[] = []
    const get = async (uri: string) => { urls.push(uri); return { ok: true, status: 200, text: async () => '' } }
    await fetchPluginText('https://hub/n.js', { version: '1', sha256: sha(GOOD) }, undefined, get)
    await fetchPluginText('https://hub/n.js', { version: '1', sha256: null }, undefined, get)
    expect(urls).toEqual([`https://hub/n.js?sha256=${sha(GOOD)}`, 'https://hub/n.js?v=1'])
  })
  it('the list carries the checksums that can be read, and tells "none given" from "file not read"', () => {
    const good = { sha256: sha(GOOD), bytes: 4 }
    const parse = (assets?: unknown) => parseAppInfos([{ ...app('a', '1'), ...(assets === undefined ? {} : { assets }) }])?.[0]?.assets
    expect(parse()).toBeUndefined()
    expect(parse({})).toEqual({})
    expect(parse({ 'n.js': good, 'w.js': { ...good, sha256: sha(GOOD).toUpperCase() }, 'x.js': { sha256: good.sha256, bytes: -1 }, 'y.js': null })).toEqual({ 'n.js': good })
  })
})

describe('confirmBuild', () => {
  it('an app no longer listed is changed; a hub that cannot be asked is unknown', async () => {
    expect(await confirmBuild({ addonId: 'addon-a', appId: 'a', platform: 'ios' }, '1', async () => [])).toBe('changed')
    expect(await confirmBuild({ addonId: 'addon-a', appId: 'a', platform: 'ios' }, '1', async () => { throw new Error('down') })).toBe('unknown')
  })
})

describe('a beta that does not work on this phone', () => {
  const withBeta = (stable: string, beta: string): AppInfo => {
    const info = app('a', stable)
    return { ...info, app: { ...info.app, entry: { kind: 'rn-plugin', native: 'b.js', web: 'w.js', hostApi: 1, version: beta, track: 'beta', home: 'n.js', fallback: { native: 'n.js', web: 'w.js', hostApi: 1, version: stable, track: 'stable' } } } }
  }
  const crash = async (held: HeldBuilds, build: string): Promise<void> => {
    held.opened(family('a'), build)
    await held.crashed(family('a'), build)
  }
  it('leaves the stable build kept up to date, and the row still says that something failed', async () => {
    const { deps, seen, cache } = rig()
    await updateAppBuilds([withBeta('1', '2')], deps)
    expect(await cache.keys()).toEqual([`${family('a')}@2`])
    await crash(deps.held, '2')
    await updateAppBuilds([withBeta('1', '2')], deps)
    expect(await cache.keys()).toContain(`${family('a')}@1`)
    expect(seen[family('a')]).toMatchObject({ running: '1', phase: 'failed' })
    deps.held.opened(family('a'), '1')
    await deps.held.proved(family('a'), '1')
    await updateAppBuilds([withBeta('1.1', '2')], deps)
    expect(seen[family('a')]).toMatchObject({ running: '1', next: '1.1', phase: 'failed' })
  })
  it('takes nobody back to stable who has an older beta that works', async () => {
    const { deps } = rig()
    await updateAppBuilds([withBeta('1', '2')], deps)
    deps.held.opened(family('a'), '2')
    await deps.held.proved(family('a'), '2')
    // The next beta arrives, opens at the next start and crashes there.
    await updateAppBuilds([withBeta('1', '3')], deps)
    await crash(deps.held, '3')
    await updateAppBuilds([withBeta('1', '3')], deps)
    expect(deps.download).toHaveBeenCalledTimes(2)
  })
})
