/** The background check of the hub's apps (planning#909): one at a time, verified, confirmed, stored beside. */
import { describe, expect, it, vi } from 'vitest'

import type { AppInfo } from '../../apps/app-catalog.js'
import { updateAppBuilds, type AppBuildUpdaterDeps } from '../app-build-updater.js'
import type { AppBuildStatus } from '../app-builds-store.js'
import { confirmBuild } from '../confirm-build.js'
import { createHeldBuilds, type HeldBuilds } from '../held-builds.js'
import { createMemoryPluginCache, type PluginCache } from '../plugin-cache.js'
import { pluginRefOf } from '../plugin-loader.js'

const GOOD = 'module.exports.hostApi = 1'
const app = (id: string, version: string, hostApi = 1): AppInfo => ({
  addonId: `addon-${id}`,
  app: { id, label: { key: `apps.${id}`, fallback: id }, icon: { kind: 'glyph', name: 'layers' }, entry: { kind: 'rn-plugin', native: 'n.js', web: 'w.js', hostApi, version }, reach: { kind: 'hub' }, adminOnly: false, nav: [], settings: null },
})
const family = (id: string): string => `h|addon-${id}|n.js`

function rig(over: Partial<AppBuildUpdaterDeps> = {}, held?: HeldBuilds) {
  const cache: PluginCache = createMemoryPluginCache()
  const seen: Record<string, AppBuildStatus> = {}
  const phases: string[] = []
  const deps: AppBuildUpdaterDeps = {
    held: held ?? createHeldBuilds({ cache, storage: { read: async () => null, write: async () => undefined } }),
    hostApi: 5,
    alive: () => true,
    report: (f, status) => { seen[f] = status; phases.push(`${status.label.fallback}:${status.phase}`) },
    refOf: ({ addonId, app: { entry } }) => pluginRefOf({ hubId: 'h', addonId, entry, platform: 'ios', serverUrl: 'https://hub', token: null }),
    download: vi.fn(async () => GOOD),
    confirm: async () => 'same',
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
      confirm: ({ addonId, app: { id } }, ref) => confirmBuild({ addonId, appId: id }, ref.build, async () => [listed]),
    })
    expect(await updateAppBuilds([app('a', '1')], deps)).toBe(false)
    expect(await cache.keys()).toEqual([])
    await updateAppBuilds([listed], deps)
    expect(await cache.keys()).toEqual([`${family('a')}@2`])
  })

  it('leaves an app built for a newer host alone: the copy held stays', async () => {
    const { deps, seen } = rig()
    await updateAppBuilds([app('a', '1')], deps)
    await updateAppBuilds([app('a', '2', 6)], deps)
    expect(deps.download).toHaveBeenCalledTimes(1)
    expect(seen[family('a')]).toMatchObject({ running: '1', next: null })
  })

  it('stops between apps once the round belongs to nobody', async () => {
    let alive = true
    const download = vi.fn(async () => { alive = false; return GOOD })
    const { deps } = rig({ download, alive: () => alive })
    await updateAppBuilds([app('a', '1'), app('b', '1')], deps)
    expect(download).toHaveBeenCalledTimes(1)
  })
})

describe('confirmBuild', () => {
  it('an app no longer listed is changed; a hub that cannot be asked is unknown', async () => {
    expect(await confirmBuild({ addonId: 'addon-a', appId: 'a' }, '1', async () => [])).toBe('changed')
    expect(await confirmBuild({ addonId: 'addon-a', appId: 'a' }, '1', async () => { throw new Error('down') })).toBe('unknown')
  })
})
