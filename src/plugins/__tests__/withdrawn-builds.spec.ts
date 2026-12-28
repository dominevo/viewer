/** Builds this app never opens again, whatever the hub lists and whatever the phone holds (planning#909). */
import { describe, expect, it, vi } from 'vitest'

import { parseAppInfos, type RnPluginEntry } from '../../apps/app-catalog.js'
import { offerBuilds } from '../../apps/build-choice.js'
import { updateAppBuilds, type AppBuildUpdaterDeps } from '../app-build-updater.js'
import { createDownloadBackoff } from '../download-backoff.js'
import { createHeldBuilds, type HeldBuilds, type IndexStorage } from '../held-builds.js'
import { parseIndex } from '../held-index.js'
import { createMemoryPluginCache } from '../plugin-cache.js'
import { loadPlugin, type PluginLoaderDeps } from '../plugin-loader.js'
import { pluginRefOf, type PluginRef } from '../plugin-ref.js'
import { isWithdrawn, isWithdrawnCopy, WITHDRAWN_BUILDS, type WithdrawnBuild } from '../withdrawn-builds.js'

const LIST: readonly WithdrawnBuild[] = [{ addonId: 'addon-cal', appId: 'cal', version: '0.3.0+bad' }]
const F = 'hub|addon-cal|app:cal'
const [GOOD_SHA, BAD_SHA] = ['a'.repeat(64), 'b'.repeat(64)]
const withdrawn = (family: string, version: string): boolean => isWithdrawnCopy(family, version, LIST)

const STABLE = { native: 's.js', web: 'sw.js', hostApi: 1, version: '0.2.0+ok' }
const BAD = { native: 'b.js', web: 'bw.js', hostApi: 1, version: '0.3.0+bad' }
const ASSETS = { 's.js': { sha256: GOOD_SHA, bytes: 1 }, 'b.js': { sha256: BAD_SHA, bytes: 1 } }

function offered(entry: Record<string, unknown>, platform = 'ios', beta = true): RnPluginEntry {
  const apps = parseAppInfos([{ addonId: 'addon-cal', assets: ASSETS, app: { id: 'cal', label: { key: 'k', fallback: 'Calendar' }, entry: { kind: 'rn-plugin', ...entry } } }]) ?? []
  const catalog = offerBuilds({ status: 'answered', apps }, { beta, platform, hostApi: 1, missingModules: () => [], withdrawn: (build) => isWithdrawn(build, LIST) })
  const found = catalog.status === 'answered' ? catalog.apps[0]?.app.entry : undefined
  if (found?.kind !== 'rn-plugin') throw new Error('no app')
  return found
}
const refOf = (entry: RnPluginEntry, platform = 'ios'): PluginRef => pluginRefOf({ hubId: 'hub', addonId: 'addon-cal', appId: 'cal', entry, assets: ASSETS, platform, serverUrl: 'https://hub', token: null })

function phone(first: string | null = null) {
  const cache = createMemoryPluginCache()
  let text = first
  const storage: IndexStorage = { read: async () => text, write: async (next) => { text = next } }
  return {
    cache,
    /** The app before the withdrawal, and the one that knows it. */
    before: (): HeldBuilds => createHeldBuilds({ cache, storage, withdrawn: () => false }),
    start: (): HeldBuilds => createHeldBuilds({ cache, storage, withdrawn }),
    entry: () => parseIndex(text)[F],
  }
}
const RUNS = 'module.exports.default = function Root() { return null }; module.exports.hostApi = 1'
const loader = (over: Partial<PluginLoaderDeps>): PluginLoaderDeps => ({ fetchText: vi.fn(async () => RUNS), cache: createMemoryPluginCache(), require: () => null, confirm: async () => 'same', ...over })

it('the list is empty at first, and names one build of one app', () => {
  expect(WITHDRAWN_BUILDS).toEqual([])
  expect(isWithdrawn({ addonId: 'addon-cal', appId: 'cal', version: '0.3.0+bad' }, LIST)).toBe(true)
  expect(isWithdrawn({ addonId: 'addon-cal', appId: 'cal', version: '0.3.0+other' }, LIST)).toBe(false)
  expect(isWithdrawn({ addonId: 'other', appId: 'cal', version: '0.3.0+bad' }, LIST)).toBe(false)
})
it('knows a copy by the name the phone keeps it under', () => {
  const { family } = refOf(offered(STABLE))
  expect(family).toBe(F)
  expect(isWithdrawnCopy(family, '0.3.0+bad', LIST)).toBe(true)
  expect(isWithdrawnCopy('hub|addon-cal|app:calendar', '0.3.0+bad', LIST)).toBe(false)
  expect(isWithdrawnCopy('hub|my-addon-cal|app:cal', '0.3.0+bad', LIST)).toBe(false)
})

describe('what is offered', () => {
  it('the other track is followed, on a phone and in a browser, and the withdrawn build is not even the fallback', () => {
    for (const platform of ['ios', 'web']) {
      const beta = offered({ ...STABLE, beta: BAD }, platform)
      expect(beta).toMatchObject({ version: STABLE.version, track: 'stable' })
      expect(beta.fallback).toBeUndefined()
      expect(beta.withdrawn).toBeUndefined()
      expect(offered({ ...BAD, beta: STABLE }, platform)).toMatchObject({ version: STABLE.version, track: 'beta' })
    }
  })
  it('with nothing else to follow the app stays listed, and says so; a beta nobody asked for is not taken', () => {
    expect(offered(BAD)).toMatchObject({ version: BAD.version, withdrawn: true })
    expect(offered({ ...BAD, beta: STABLE }, 'ios', false)).toMatchObject({ version: BAD.version, withdrawn: true })
  })
})

describe('a copy on the phone', () => {
  it('gives way to the proven one, is never proven, and goes with the next change', async () => {
    const p = phone()
    const first = p.before()
    await first.store(F, GOOD_SHA, 'good', '0.2.0+ok')
    await first.proved(F, GOOD_SHA)
    await first.store(F, BAD_SHA, 'bad', '0.3.0+bad')
    const held = p.start()
    expect(await held.candidates(F)).toEqual([GOOD_SHA])
    expect(await held.lastResort(F)).toEqual([])
    expect(await held.inspect(F)).toMatchObject({ running: GOOD_SHA, next: null })
    expect(await held.mayOpenByItself(F, null)).toBe(true)
    await held.store(F, 'c'.repeat(64), 'newer', '0.4.0')
    expect([...(await p.cache.keys())].sort()).toEqual([`${F}@${GOOD_SHA}`, `${F}@${'c'.repeat(64)}`])
  })
  it('that was the proven one is not any more, and older good copies open', async () => {
    const p = phone()
    const first = p.before()
    await first.store(F, BAD_SHA, 'bad', '0.3.0+bad')
    await first.proved(F, BAD_SHA)
    await first.store(F, GOOD_SHA, 'good', '0.2.0+ok')
    const held = p.start()
    expect(await held.candidates(F)).toEqual([GOOD_SHA])
    await held.opening(F, GOOD_SHA)
    expect(p.entry()?.proven).toBeNull()
  })
  it('that is the only one is not opened, not even as a last resort, and reads as no copy', async () => {
    const p = phone()
    await p.before().store(F, BAD_SHA, 'bad', '0.3.0+bad')
    const held = p.start()
    expect(await held.candidates(F)).toEqual([])
    expect(await held.lastResort(F)).toEqual([])
    expect(await held.inspect(F)).toMatchObject({ running: null, next: null })
  })
  it('is not stored', async () => {
    const p = phone()
    expect(await p.start().store(F, BAD_SHA, 'bad', '0.3.0+bad')).toBe(false)
    expect(await p.cache.keys()).toEqual([])
  })
  it('is known after its copies moved to the name of the app, and does not hide the good copy there', async () => {
    const p = phone()
    const first = p.before()
    await first.store('hub|addon-cal|s.js', BAD_SHA, 'bad', '0.3.0+bad')
    await first.proved('hub|addon-cal|s.js', BAD_SHA)
    await first.store(F, GOOD_SHA, 'good', '0.2.0+ok')
    await first.proved(F, GOOD_SHA)
    const held = p.start()
    await held.rehome('hub|addon-cal|s.js', F)
    expect(await held.candidates(F)).toEqual([GOOD_SHA])
    expect(p.entry()?.proven).toBe(GOOD_SHA)
  })
  it('stays withdrawn when the hub calls the same bytes by another name', async () => {
    const p = phone()
    await p.before().store(F, BAD_SHA, 'bad', '0.3.0+bad')
    const held = p.start()
    const proof = { version: '0.9.0', hostApi: 1, webSha256: null, signature: null }
    await held.keepProof(F, BAD_SHA, proof)
    expect(await held.want(F, BAD_SHA, '0.9.0')).toBe('failed')
    expect(await held.candidates(F)).toEqual([])
    const renamed = refOf({ ...offered(STABLE), native: 'b.js', version: '0.9.0' })
    const fetchText = vi.fn(async () => RUNS)
    expect(await loadPlugin(renamed, loader({ held, fetchText }))).toMatchObject({ status: 'eval-error' })
    expect(fetchText).not.toHaveBeenCalled()
  })
  it('is known by the version it was signed as, whatever it is called now', async () => {
    const p = phone(JSON.stringify({ [F]: { proven: BAD_SHA, versions: { [BAD_SHA]: '0.9.0' }, proofs: { [BAD_SHA]: { version: '0.3.0+bad', hostApi: 1, webSha256: null, signature: null } } } }))
    await p.cache.set(`${F}@${BAD_SHA}`, 'bad')
    expect(await p.start().candidates(F)).toEqual([])
  })
})

describe('opening an app whose listed build is withdrawn', () => {
  it('on a phone opens the good copy it holds, and downloads nothing', async () => {
    const p = phone()
    await p.before().store(F, GOOD_SHA, RUNS, '0.2.0+ok')
    const fetchText = vi.fn(async () => RUNS)
    expect(await loadPlugin(refOf(offered(BAD)), loader({ held: p.start(), fetchText }))).toMatchObject({ status: 'ok', build: GOOD_SHA, from: 'cache' })
    expect(fetchText).not.toHaveBeenCalled()
  })
  it('with nothing else is the refusal the frame already shows, on a phone and in a browser that cached it', async () => {
    const p = phone()
    await p.before().store(F, BAD_SHA, RUNS, '0.3.0+bad')
    const fetchText = vi.fn(async () => RUNS)
    expect(await loadPlugin(refOf(offered(BAD)), loader({ held: p.start(), fetchText }))).toMatchObject({ status: 'eval-error' })
    const ref = refOf(offered(BAD, 'web'), 'web')
    const cache = createMemoryPluginCache()
    await cache.set(ref.cacheKey, RUNS)
    expect(await loadPlugin(ref, loader({ cache, fetchText }))).toMatchObject({ status: 'eval-error' })
    expect(fetchText).not.toHaveBeenCalled()
  })
  it('in the background is not fetched, and the copy held stays', async () => {
    const p = phone()
    await p.before().store(F, GOOD_SHA, RUNS, '0.2.0+ok')
    const held = p.start()
    const download = vi.fn(async () => RUNS)
    const deps: AppBuildUpdaterDeps = { held, hostApi: 1, alive: () => true, report: () => undefined, refOf: ({ app }) => refOf(app.entry), download, confirm: async () => 'same', digest: async () => '', moved: () => undefined, backoff: createDownloadBackoff(), busy: () => false }
    const entry = offered(BAD)
    const [info] = parseAppInfos([{ addonId: 'addon-cal', assets: ASSETS, app: { id: 'cal', label: { key: 'k', fallback: 'Calendar' }, entry } }]) ?? []
    if (info === undefined) throw new Error('no app')
    expect(await updateAppBuilds([{ ...info, app: { ...info.app, entry } }], deps)).toBe(true)
    expect(download).not.toHaveBeenCalled()
    expect(await held.inspect(F)).toMatchObject({ running: GOOD_SHA, next: null })
  })
})
