/** A hub that lists a lower version than the one last run: told in the log, and followed all the same (planning#909). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { parseAppInfos, type AppInfo } from '../../apps/app-catalog.js'
import { log } from '../../lib/logger.js'
import { updateAppBuilds, type AppBuildUpdaterDeps } from '../app-build-updater.js'
import { createDownloadBackoff } from '../download-backoff.js'
import { createHeldBuilds, type HeldBuilds } from '../held-builds.js'
import { createMemoryPluginCache } from '../plugin-cache.js'
import { pluginRefOf } from '../plugin-ref.js'

const LOWER = 'the hub offers a lower version than the one last run'
const listed = (id: string, version: string): readonly AppInfo[] => parseAppInfos([{ addonId: 'x', app: { id, label: { key: 'k', fallback: id }, entry: { kind: 'rn-plugin', native: 'n.js', web: 'w.js', hostApi: 1, version } } }]) ?? []

function phone() {
  const cache = createMemoryPluginCache()
  let text: string | null = null
  return (): HeldBuilds => createHeldBuilds({ cache, storage: { read: async () => text, write: async (next) => { text = next } } })
}
const depsOf = (held: HeldBuilds): AppBuildUpdaterDeps => ({
  held, hostApi: 5, alive: () => true, report: () => undefined, download: async () => 'module.exports.hostApi = 1', confirm: async () => 'same', digest: async () => '', moved: () => undefined, backoff: createDownloadBackoff(), busy: () => false,
  refOf: ({ addonId, app, assets }) => pluginRefOf({ hubId: 'h', addonId, appId: app.id, entry: app.entry, assets, platform: 'ios', serverUrl: 'https://hub', token: null }),
})

describe('a lower version', () => {
  const info = vi.spyOn(log, 'info')
  const told = (): readonly unknown[] => info.mock.calls.filter(([, message]) => message === LOWER).map(([, , extra]) => extra)
  beforeEach(() => info.mockClear())
  afterEach(() => info.mockClear())

  it('than the copy that ran before this start is told once, and still fetched', async () => {
    const start = phone()
    const first = start()
    await first.store('h|x|app:low', '2.0.0', 'two')
    await first.proved('h|x|app:low', '2.0.0')
    const held = start()
    await updateAppBuilds(listed('low', '1.9.0'), depsOf(held))
    await updateAppBuilds(listed('low', '1.9.0'), depsOf(held))
    expect(told()).toEqual([{ app: 'low', offered: '1.9.0', lastRun: '2.0.0', track: 'stable' }])
    expect(await held.inspect('h|x|app:low')).toMatchObject({ running: '2.0.0', next: '1.9.0' })
  })
  it('than the copy opened in this run is told too', async () => {
    const held = phone()()
    await held.store('h|x|app:now', '3.0.0', 'three')
    held.opened('h|x|app:now', '3.0.0')
    await updateAppBuilds(listed('now', '2.0.0'), depsOf(held))
    expect(told()).toHaveLength(1)
  })
  it('is not told of the other build, asked for because the listed one does not work here', async () => {
    const start = phone()
    const first = start()
    await first.store('h|x|app:other', '2.0.0', 'two')
    await first.proved('h|x|app:other', '2.0.0')
    const held = start()
    await held.drop('h|x|app:other', '3.0.0')
    const files = { native: 'n.js', web: 'w.js', hostApi: 1 }
    const apps = listed('other', '3.0.0').map((app) => (app.app.entry.kind === 'rn-plugin' ? { ...app, app: { ...app.app, entry: { ...app.app.entry, track: 'beta' as const, fallback: { ...files, version: '1.9.0', track: 'stable' as const } } } } : app))
    await updateAppBuilds(apps, depsOf(held))
    expect(await held.inspect('h|x|app:other')).toMatchObject({ next: '1.9.0' })
    expect(told()).toEqual([])
  })
  it('is none when only the build hash moved, when it is newer, or when nothing ran', async () => {
    const start = phone()
    const first = start()
    await first.store('h|x|app:same', '2.0.0+bbb', 'two')
    await first.proved('h|x|app:same', '2.0.0+bbb')
    // A newer copy that waits never ran.
    await first.store('h|x|app:same', '2.5.0', 'waits')
    const held = start()
    await updateAppBuilds(listed('same', '2.0.0+aaa'), depsOf(held))
    await updateAppBuilds(listed('same', '2.1.0'), depsOf(held))
    await updateAppBuilds(listed('fresh', '0.1.0'), depsOf(held))
    expect(told()).toEqual([])
  })
})
