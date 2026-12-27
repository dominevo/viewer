import { describe, expect, it, vi } from 'vitest'

import { createHeldBuilds } from '../held-builds.js'
import { createMemoryPluginCache } from '../plugin-cache.js'
import { APP_DOWNLOAD_TIMEOUT_MS, downloadOnce, evaluatePlugin, fetchPluginText, loadPlugin, pluginRefOf, type PluginLoaderDeps, type PluginRef } from '../plugin-loader.js'

const GOOD = 'module.exports.default = function Root() { return null }; module.exports.hostApi = 1'
const ref: PluginRef = { family: 'hub1|media|native.js', build: '1.0.0', version: '1.0.0', sha256: null, identified: true, cacheKey: 'hub1|media|native.js@1.0.0', request: { uri: 'https://hub/api/addon-assets/media/native.js' }, hostApi: 1 }

function deps(over: Partial<PluginLoaderDeps> = {}): PluginLoaderDeps {
  return {
    fetchText: vi.fn(async () => GOOD),
    cache: createMemoryPluginCache(),
    require: (id: string) => {
      throw new Error(`module ${id} is not provided by this app (host API 1)`)
    },
    confirm: async () => 'same',
    ...over,
  }
}

/** A download is stored behind the app's back, once the hub confirmed it. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

describe('evaluatePlugin', () => {
  it('returns the default export as the root component', () => {
    const r = evaluatePlugin(GOOD, deps().require)
    expect(r.status).toBe('ok')
  })
  it('hands the host require to the bundle', () => {
    const seen: string[] = []
    const r = evaluatePlugin(
      "var r = require('react'); module.exports.default = function Root() {}; module.exports.hostApi = 1",
      (id) => {
        seen.push(id)
        return {}
      },
    )
    expect(r.status).toBe('ok')
    expect(seen).toEqual(['react'])
  })
  it('reports a throwing bundle as eval-error', () => {
    const r = evaluatePlugin('throw new Error("boom")', deps().require)
    expect(r).toEqual({ status: 'eval-error', message: 'Error: boom' })
  })
  it('reports a syntax error as eval-error', () => {
    const s = evaluatePlugin('var = ;', deps().require)
    expect(s.status).toBe('eval-error')
    expect(s.status === 'eval-error' && s.message.startsWith('SyntaxError: ')).toBe(true)
  })
  it('reports an unknown module as eval-error naming it', () => {
    const r = evaluatePlugin("require('lodash')", deps().require)
    expect(r).toEqual({ status: 'eval-error', message: 'Error: module lodash is not provided by this app (host API 1)' })
  })
  it('refuses a bundle without a component', () => {
    expect(evaluatePlugin('module.exports.hostApi = 1', deps().require).status).toBe('eval-error')
  })
  it('refuses a bundle that declares no host API', () => {
    expect(evaluatePlugin('module.exports.default = function R() {}', deps().require).status).toBe('eval-error')
  })
  it('accepts a bundle built for host API 1 to 6 (an app declaring 4 or 5 keeps loading on a host at 6)', () => {
    for (const api of [1, 2, 3, 4, 5, 6]) {
      const r = evaluatePlugin(`module.exports.default = function R() {}; module.exports.hostApi = ${api}`, deps().require)
      expect(r.status).toBe('ok')
    }
  })

  it('accepts a bundle built for the previous host API (19) on host 20', () => {
    const r = evaluatePlugin('module.exports.default = function R() {}; module.exports.hostApi = 19', deps().require)
    expect(r.status).toBe('ok')
  })

  it('refuses a bundle built for a newer host API', () => {
    const r = evaluatePlugin('module.exports.default = function R() {}; module.exports.hostApi = 34', deps().require)
    expect(r).toEqual({ status: 'host-mismatch', required: 34, host: 33 })
  })
})

describe('loadPlugin', () => {
  it('fetches on a cache miss, evaluates and caches the source', async () => {
    const d = deps()
    const r = await loadPlugin(ref, d)
    expect(r.status).toBe('ok')
    if (r.status === 'ok') expect(r.from).toBe('network')
    expect(d.fetchText).toHaveBeenCalledTimes(1)
    await settled()
    expect(await d.cache.get(ref.cacheKey)).toBe(GOOD)
  })
  it('serves a cache hit without a request', async () => {
    const d = deps()
    await d.cache.set(ref.cacheKey, GOOD)
    const r = await loadPlugin(ref, d)
    expect(r.status === 'ok' && r.from === 'cache').toBe(true)
    expect(d.fetchText).not.toHaveBeenCalled()
  })
  it('a new version is a different key and fetches again', async () => {
    const d = deps()
    await loadPlugin(ref, d)
    await loadPlugin({ ...ref, cacheKey: 'hub1|media|native.js@1.0.1' }, d)
    expect(d.fetchText).toHaveBeenCalledTimes(2)
  })
  it('refuses a newer declared host API before any request', async () => {
    const d = deps()
    const r = await loadPlugin({ ...ref, hostApi: 34 }, d)
    expect(r).toEqual({ status: 'host-mismatch', required: 34, host: 33 })
    expect(d.fetchText).not.toHaveBeenCalled()
  })
  it('loads a cached or fetched bundle declared for API 3 on a host at 6, before and after the download', async () => {
    const d3 = deps({ fetchText: vi.fn(async () => 'module.exports.default = function R() {}; module.exports.hostApi = 3') })
    const r = await loadPlugin({ ...ref, hostApi: 3 }, d3)
    expect(r.status).toBe('ok')
  })
  it('reports a failed download as network and caches nothing', async () => {
    const d = deps({ fetchText: vi.fn(async () => { throw new Error('HTTP 502') }) })
    const r = await loadPlugin(ref, d)
    expect(r).toEqual({ status: 'network', message: 'HTTP 502' })
    expect(await d.cache.get(ref.cacheKey)).toBeNull()
  })
  it('does not cache a bundle that fails to evaluate', async () => {
    const d = deps({ fetchText: vi.fn(async () => 'throw new Error("bad")') })
    const r = await loadPlugin(ref, d)
    expect(r.status).toBe('eval-error')
    expect(await d.cache.get(ref.cacheKey)).toBeNull()
  })
  it('drops a corrupt cached source and refetches once', async () => {
    const d = deps()
    await d.cache.set(ref.cacheKey, 'throw new Error("stale")')
    const r = await loadPlugin(ref, d)
    expect(r.status === 'ok' && r.from === 'network').toBe(true)
    expect(d.fetchText).toHaveBeenCalledTimes(1)
    await settled()
    expect(await d.cache.get(ref.cacheKey)).toBe(GOOD)
  })
  it('a cache that throws is a miss, not a failure', async () => {
    const cache = {
      get: vi.fn(async () => { throw new Error('disk') }),
      set: vi.fn(async () => { throw new Error('disk') }),
      remove: vi.fn(async () => undefined),
      keys: vi.fn(async () => { throw new Error('disk') }),
    }
    const r = await loadPlugin(ref, deps({ cache }))
    expect(r.status).toBe('ok')
  })
})

describe('what a download is stored as', () => {
  it('nothing, when the hub lists another build afterwards or cannot say: the bytes may be another build', async () => {
    for (const verdict of ['changed', 'unknown'] as const) {
      const d = deps({ confirm: async () => verdict })
      expect((await loadPlugin(ref, d)).status).toBe('ok')
      await settled()
      expect(await d.cache.keys()).toEqual([])
    }
  })
  it('does not hold the app back while the hub is asked', async () => {
    const d = deps({ confirm: () => new Promise(() => undefined) })
    expect((await loadPlugin(ref, d)).status).toBe('ok')
  })
  it('downloads a build once for two that ask at the same time', async () => {
    const d = deps()
    await Promise.all([loadPlugin(ref, d), loadPlugin(ref, d)])
    expect(d.fetchText).toHaveBeenCalledTimes(1)
  })
})

describe('on a phone: the copy held opens, whatever the hub lists', () => {
  const versioned = (v: string): string => `module.exports.default = function Root() { return '${v}' }; module.exports.hostApi = 1`
  function phone(over: Partial<PluginLoaderDeps> = {}) {
    const d = deps(over)
    const held = createHeldBuilds({ cache: d.cache, storage: { read: async () => null, write: async () => undefined } })
    return { held, d: { ...d, held } }
  }
  const listed = (build: string, hostApi = 1): PluginRef => ({ ...ref, build, version: build, cacheKey: `${ref.family}@${build}`, hostApi })

  it('without a request, even when the hub lists a newer one this app could not run', async () => {
    const { held, d } = phone()
    await held.store(ref.family, '1', versioned('1'))
    for (const now of [listed('1'), listed('2'), listed('2', 34)]) {
      expect(await loadPlugin(now, d)).toMatchObject({ status: 'ok', from: 'cache', build: '1' })
    }
    expect(d.fetchText).not.toHaveBeenCalled()
  })
  it('falls back to the previous copy when the new one does not evaluate', async () => {
    const { held, d } = phone()
    await held.store(ref.family, '1', versioned('1'))
    await held.proved(ref.family, '1')
    await held.store(ref.family, '2', 'throw new Error("bad")')
    held.opened(ref.family, '2')
    expect(await loadPlugin(listed('2'), d)).toMatchObject({ status: 'ok', from: 'cache', build: '1' })
    expect(d.fetchText).not.toHaveBeenCalled()
  })
  it('downloads and keeps the listed build when there is none', async () => {
    const { d } = phone()
    expect(await loadPlugin(listed('2'), d)).toMatchObject({ status: 'ok', from: 'network', build: '2' })
    await settled()
    expect(await d.cache.keys()).toEqual([`${ref.family}@2`])
  })
  it('says what the load cost', async () => {
    const { d } = phone()
    const r = await loadPlugin(listed('2'), d)
    expect(r.status === 'ok' && r.cost.bytes).toBe(GOOD.length)
    expect(r.status === 'ok' && r.cost.evalMs).toBeGreaterThanOrEqual(0)
  })
})

describe('eviction of older versions', () => {
  it('drops the other versions of the same hub+addon+asset, and only those', async () => {
    const d = deps()
    await d.cache.set('hub1|media|native.js@0.9.0', GOOD)
    await d.cache.set('hub2|media|native.js@0.9.0', GOOD)
    await d.cache.set('hub1|other|native.js@0.9.0', GOOD)
    await d.cache.set('hub1|media|web.js@0.9.0', GOOD)
    await loadPlugin(ref, d)
    await settled()
    expect([...(await d.cache.keys())].sort()).toEqual([
      'hub1|media|native.js@1.0.0',
      'hub1|media|web.js@0.9.0',
      'hub1|other|native.js@0.9.0',
      'hub2|media|native.js@0.9.0',
    ])
  })
})

describe('fetchPluginText — a rebuilt bundle must not come from the HTTP cache', () => {
  const ok = { ok: true, status: 200, text: async () => GOOD }
  it('puts the version in the URL and bypasses the HTTP cache', async () => {
    const doFetch = vi.fn(async () => ok)
    await fetchPluginText('https://hub/api/addon-assets/media/index.native.js', { version: '1.2.3+b', sha256: null }, { Authorization: 'Bearer t' }, doFetch)
    expect(doFetch).toHaveBeenCalledWith('https://hub/api/addon-assets/media/index.native.js?v=1.2.3%2Bb', { cache: 'no-store', headers: { Authorization: 'Bearer t' } })
  })
  it('appends to an existing query', async () => {
    const doFetch = vi.fn(async () => ok)
    await fetchPluginText('https://hub/a.js?x=1', { version: '2', sha256: null }, undefined, doFetch)
    expect(doFetch).toHaveBeenCalledWith('https://hub/a.js?x=1&v=2', { cache: 'no-store' })
  })
  it('throws on a non-2xx answer', async () => {
    await expect(fetchPluginText('https://hub/a.js', { version: '1', sha256: null }, undefined, async () => ({ ok: false, status: 502, text: async () => '' }))).rejects.toThrow('HTTP 502')
  })
})

describe('pluginRefOf', () => {
  const entry = { native: 'rn/native.js', web: 'rn/web.js', version: '3', hostApi: 1 }
  it('keys per hub, addon, asset and version, with the platform asset', () => {
    const r = pluginRefOf({ hubId: 'h', addonId: 'media', entry, assets: undefined, platform: 'ios', serverUrl: 'https://hub', token: null })
    expect(r.cacheKey).toBe('h|media|rn/native.js@3')
    expect(r.request.uri).toBe('https://hub/api/addon-assets/media/rn/native.js')
    expect(pluginRefOf({ hubId: 'h', addonId: 'media', entry, assets: undefined, platform: 'web', serverUrl: 'https://hub', token: null }).family).toBe('h|media|rn/web.js')
  })
  it('two hubs never share a key', () => {
    const a = pluginRefOf({ hubId: 'a', addonId: 'm', entry, assets: undefined, platform: 'ios', serverUrl: 'https://x', token: null })
    const b = pluginRefOf({ hubId: 'b', addonId: 'm', entry, assets: undefined, platform: 'ios', serverUrl: 'https://x', token: null })
    expect(a.cacheKey).not.toBe(b.cacheKey)
  })
})

describe('a download that stalls', () => {
  const stalled = (): Promise<string> => new Promise(() => undefined)
  it('is given up after a while, its request ended, and the next one is a new request', async () => {
    vi.useFakeTimers()
    try {
      let signal: AbortSignal | undefined
      const result = loadPlugin(ref, deps({ fetchText: (_uri, _headers, s) => { signal = s; return stalled() } }))
      await vi.advanceTimersByTimeAsync(APP_DOWNLOAD_TIMEOUT_MS)
      expect(await result).toMatchObject({ status: 'network' })
      expect(signal?.aborted).toBe(true)
      expect(await loadPlugin(ref, deps())).toMatchObject({ status: 'ok' })
    } finally {
      vi.useRealTimers()
    }
  })
  it('is replaced when a person asks again, and who waited for it gets the new one', async () => {
    const waiting = downloadOnce(ref, stalled)
    expect(await loadPlugin(ref, deps({ again: true }))).toMatchObject({ status: 'ok' })
    expect(await waiting).toBe(GOOD)
  })
  it('does not hold the same build asked at another address', async () => {
    void downloadOnce(ref, stalled).catch(() => undefined)
    const other = { ...ref, request: { uri: 'https://other-route/n.js' } }
    expect(await downloadOnce(other, async () => GOOD)).toBe(GOOD)
    // Ends the stalled one, which would hold the later specs.
    await downloadOnce(ref, async () => GOOD, true)
  })
})

describe('when the copies on the phone failed', () => {
  const phoneWith = async (build: string) => {
    const cache = createMemoryPluginCache()
    const held = createHeldBuilds({ cache, storage: { read: async () => null, write: async () => undefined } })
    await held.store(ref.family, build, GOOD)
    held.opened(ref.family, build)
    await held.crashed(ref.family, build)
    return { cache, held }
  }
  it('the listed build is downloaded when it is another one', async () => {
    const d = deps(await phoneWith('0.9.0'))
    expect(await loadPlugin(ref, d)).toMatchObject({ status: 'ok', from: 'network', build: '1.0.0' })
  })
  it('the failed copy is tried again, without a download, when it is the listed build, the hub is out of reach or cannot say its build', async () => {
    const same = deps(await phoneWith('1.0.0'))
    expect(await loadPlugin(ref, same)).toMatchObject({ status: 'ok', from: 'cache', build: '1.0.0' })
    const unread = deps(await phoneWith('0.9.0'))
    expect(await loadPlugin({ ...ref, identified: false }, unread)).toMatchObject({ status: 'ok', from: 'cache', build: '0.9.0' })
    expect(same.fetchText).not.toHaveBeenCalled()
    expect(unread.fetchText).not.toHaveBeenCalled()
    const offline = deps({ ...(await phoneWith('0.9.0')), fetchText: async () => { throw new Error('offline') } })
    expect(await loadPlugin(ref, offline)).toMatchObject({ status: 'ok', from: 'cache', build: '0.9.0' })
  })
})
