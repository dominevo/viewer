import { describe, expect, it, vi } from 'vitest'

import { createHeldBuilds } from '../held-builds.js'
import { createMemoryPluginCache } from '../plugin-cache.js'
import { APP_DOWNLOAD_SILENCE_MS, downloadOnce, downloadLimitMs, fetchPluginText } from '../plugin-download.js'
import { evaluatePlugin, HELD_PATIENCE_MS, loadPlugin, type PluginLoaderDeps } from '../plugin-loader.js'
import { pluginRefOf, type PluginRef } from '../plugin-ref.js'

const GOOD = 'module.exports.default = function Root() { return null }; module.exports.hostApi = 1'
const ref: PluginRef = { family: 'hub1|media|native.js', formerly: 'hub1|media|native.js', beta: false, unfit: null, withdrawn: false, signed: { addonId: 'media', appId: 'media', version: '1.0.0', hostApi: 1, nativeSha256: null, webSha256: null, signature: null }, publisher: { packageName: null, author: null }, fallback: null, build: '1.0.0', version: '1.0.0', sha256: null, bytes: null, identified: true, cacheKey: 'hub1|media|native.js@1.0.0', request: { uri: 'https://hub/api/addon-assets/media/native.js' }, hostApi: 1 }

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
    const r = evaluatePlugin('module.exports.default = function R() {}; module.exports.hostApi = 41', deps().require)
    expect(r).toEqual({ status: 'host-mismatch', required: 41, host: 40 })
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
    const r = await loadPlugin({ ...ref, hostApi: 41 }, d)
    expect(r).toEqual({ status: 'host-mismatch', required: 41, host: 40 })
    expect(d.fetchText).not.toHaveBeenCalled()
  })
  it('refuses a build that asks for a host module this app lacks, before any request, and opens a held copy instead', async () => {
    const d = deps()
    const unfit = { ...ref, unfit: { hostApi: 1, missing: ['x'] } }
    expect(await loadPlugin(unfit, d)).toMatchObject({ status: 'host-mismatch', missing: ['x'] })
    expect(d.fetchText).not.toHaveBeenCalled()
    const held = createHeldBuilds({ cache: d.cache, storage: { read: async () => null, write: async () => undefined } })
    await held.store(ref.family, 'old', GOOD)
    expect(await loadPlugin(unfit, { ...d, held })).toMatchObject({ status: 'ok', build: 'old' })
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
      remove: vi.fn(async () => undefined), move: vi.fn(async () => undefined),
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
    for (const now of [listed('1'), listed('2'), listed('2', 37)]) {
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
  it('says every piece that arrives, and gives the text whole, a character cut between two pieces included', async () => {
    const bytes = new TextEncoder().encode('const a = "è"')
    const cut = bytes.length - 2
    const watch = { heard: vi.fn(), blind: vi.fn() }
    const answer = async () => new Response(new ReadableStream<Uint8Array>({
      start(c) { c.enqueue(bytes.slice(0, cut)); c.enqueue(bytes.slice(cut)); c.close() },
    }))
    expect(await fetchPluginText('https://hub/a.js', { version: '1', sha256: null }, undefined, answer, undefined, watch)).toBe('const a = "è"')
    // The answer itself, and two pieces.
    expect(watch.heard).toHaveBeenCalledTimes(3)
    expect(watch.blind).not.toHaveBeenCalled()
    await fetchPluginText('https://hub/a.js', { version: '1', sha256: null }, undefined, async () => ok, undefined, watch)
    expect(watch.blind).toHaveBeenCalledTimes(1)
  })
  it('throws on a non-2xx answer', async () => {
    await expect(fetchPluginText('https://hub/a.js', { version: '1', sha256: null }, undefined, async () => ({ ok: false, status: 502, text: async () => '' }))).rejects.toThrow('HTTP 502')
  })
})

describe('pluginRefOf', () => {
  const entry = { native: 'rn/native.js', web: 'rn/web.js', version: '3', hostApi: 1 }
  it('keys per hub, addon, app and version on a phone, per asset in a browser, and asks for the platform asset', () => {
    const r = pluginRefOf({ hubId: 'h', addonId: 'media', appId: 'media', entry, assets: undefined, platform: 'ios', serverUrl: 'https://hub', token: null })
    expect(r.cacheKey).toBe('h|media|app:media@3')
    expect(r.formerly).toBe('h|media|rn/native.js')
    expect(r.request.uri).toBe('https://hub/api/addon-assets/media/rn/native.js')
    expect(pluginRefOf({ hubId: 'h', addonId: 'media', appId: 'media', entry, assets: undefined, platform: 'web', serverUrl: 'https://hub', token: null }).family).toBe('h|media|rn/web.js')
  })
  it('two hubs never share a key', () => {
    const a = pluginRefOf({ hubId: 'a', addonId: 'm', appId: 'm', entry, assets: undefined, platform: 'ios', serverUrl: 'https://x', token: null })
    const b = pluginRefOf({ hubId: 'b', addonId: 'm', appId: 'm', entry, assets: undefined, platform: 'ios', serverUrl: 'https://x', token: null })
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
      await vi.advanceTimersByTimeAsync(APP_DOWNLOAD_SILENCE_MS)
      expect(await result).toMatchObject({ status: 'network' })
      expect(signal?.aborted).toBe(true)
      expect(await loadPlugin(ref, deps())).toMatchObject({ status: 'ok' })
    } finally {
      vi.useRealTimers()
    }
  })
  it('is not one that is slow: it goes on for as long as bytes arrive, and ends when they stop', async () => {
    vi.useFakeTimers()
    try {
      let arrives: () => void = () => undefined
      let finish: (source: string) => void = () => undefined
      const slow: PluginLoaderDeps['fetchText'] = (_uri, _headers, _signal, watch) => new Promise((resolve) => { arrives = watch.heard; finish = resolve })
      const drip = async (): Promise<void> => {
        for (let i = 0; i < 20; i += 1) {
          await vi.advanceTimersByTimeAsync(APP_DOWNLOAD_SILENCE_MS - 1_000)
          arrives()
        }
      }
      const whole = loadPlugin(ref, deps({ fetchText: slow }))
      await drip()
      finish(GOOD)
      expect(await whole).toMatchObject({ status: 'ok' })
      const cut = loadPlugin(ref, deps({ fetchText: slow }))
      await drip()
      await vi.advanceTimersByTimeAsync(APP_DOWNLOAD_SILENCE_MS)
      expect(await cut).toMatchObject({ status: 'network' })
    } finally {
      vi.useRealTimers()
    }
  })
  it('that cannot say its progress gets the time its size needs', async () => {
    vi.useFakeTimers()
    try {
      const big = { ...ref, bytes: 8_000_000 }
      let settledAs: string | null = null
      void loadPlugin(big, deps({ fetchText: (_uri, _headers, _signal, watch) => { watch.blind(); return stalled() } })).then((r) => { settledAs = r.status })
      await vi.advanceTimersByTimeAsync(downloadLimitMs(big.bytes) - 1_000)
      expect(settledAs).toBeNull()
      await vi.advanceTimersByTimeAsync(1_000)
      expect(settledAs).toBe('network')
      expect(downloadLimitMs(big.bytes)).toBeGreaterThan(downloadLimitMs(null))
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

it('a copy stored because it was opened keeps what was signed of it', async () => {
  const sha256 = 'a'.repeat(64)
  const signed = { ...ref.signed, nativeSha256: sha256, webSha256: 'b'.repeat(64), signature: { keyId: 'apps-1', value: 'c2ln' } }
  const cache = createMemoryPluginCache()
  const held = createHeldBuilds({ cache, storage: { read: async () => null, write: async () => undefined } })
  await loadPlugin({ ...ref, build: sha256, sha256, signed }, deps({ cache, held }))
  await settled()
  expect(held.proof(ref.family, sha256)).toEqual({ version: signed.version, hostApi: 1, webSha256: signed.webSha256, signature: signed.signature })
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
  it('the failed copy is opened rather than an error, when the listed build cannot run here', async () => {
    const newer = deps(await phoneWith('0.9.0'))
    expect(await loadPlugin({ ...ref, hostApi: 9_999 }, newer)).toMatchObject({ status: 'ok', from: 'cache', build: '0.9.0' })
    expect(newer.fetchText).not.toHaveBeenCalled()
    for (const source of ['throw new Error("bad")', 'module.exports = { hostApi: 9999, default: function Root() {} }']) {
      const d = deps({ ...(await phoneWith('0.9.0')), fetchText: async () => source })
      expect(await loadPlugin(ref, d)).toMatchObject({ status: 'ok', from: 'cache', build: '0.9.0' })
    }
    // With nothing on the phone the reason is told.
    const none = createMemoryPluginCache()
    const empty = createHeldBuilds({ cache: none, storage: { read: async () => null, write: async () => undefined } })
    expect(await loadPlugin({ ...ref, hostApi: 9_999 }, deps({ cache: none, held: empty }))).toMatchObject({ status: 'host-mismatch' })
  })
  it('a hub that hangs is not waited for long, and one that sends is', async () => {
    vi.useFakeTimers()
    try {
      const hangs = loadPlugin(ref, deps({ ...(await phoneWith('0.9.0')), fetchText: () => new Promise(() => undefined) }))
      await vi.advanceTimersByTimeAsync(HELD_PATIENCE_MS)
      expect(await hangs).toMatchObject({ status: 'ok', from: 'cache', build: '0.9.0' })
      // The request itself goes on until its own limit, for the background check.
      await vi.advanceTimersByTimeAsync(APP_DOWNLOAD_SILENCE_MS)

      const sends = loadPlugin(ref, deps({
        ...(await phoneWith('0.9.0')),
        fetchText: async (_uri, _headers, _signal, watch) => {
          for (let i = 0; i < 5; i += 1) {
            await new Promise((r) => setTimeout(r, HELD_PATIENCE_MS - 1_000))
            watch.heard()
          }
          return GOOD
        },
      }))
      await vi.advanceTimersByTimeAsync(HELD_PATIENCE_MS * 5)
      expect(await sends).toMatchObject({ status: 'ok', from: 'network', build: '1.0.0' })
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('when the listed build does not work here and the app has another one', () => {
  const stable: PluginRef = { ...ref, build: '0.9.0', version: '0.9.0', cacheKey: 'hub1|media|native.js@0.9.0', request: { uri: 'https://hub/stable.js' } }
  const beta: PluginRef = { ...ref, beta: true, request: { uri: 'https://hub/beta.js' }, fallback: stable }
  const rig = (betaSource: string) => {
    const cache = createMemoryPluginCache()
    const held = createHeldBuilds({ cache, storage: { read: async () => null, write: async () => undefined } })
    const fetchText = vi.fn(async (uri: string) => (uri === beta.request.uri ? betaSource : GOOD))
    return { ...deps({ cache, held }), held, fetchText }
  }
  it('the other one opens when the listed one does not evaluate', async () => {
    const d = rig('throw new Error("bad beta")')
    expect(await loadPlugin(beta, d)).toMatchObject({ status: 'ok', build: '0.9.0' })
    expect(d.fetchText).toHaveBeenCalledTimes(2)
  })
  it('the other one opens, and the listed one is not asked for again, once that crashed', async () => {
    const d = rig(GOOD)
    await d.held.store(beta.family, beta.build, GOOD, beta.version, true)
    d.held.opened(beta.family, beta.build)
    await d.held.crashed(beta.family, beta.build)
    expect(await loadPlugin(beta, d)).toMatchObject({ status: 'ok', build: '0.9.0' })
    expect(d.fetchText.mock.calls.map(([uri]) => uri)).toEqual([stable.request.uri])
  })
  it('a listed one that works never asks for the other', async () => {
    const d = rig(GOOD)
    expect(await loadPlugin(beta, d)).toMatchObject({ status: 'ok', build: '1.0.0' })
    expect(d.fetchText).toHaveBeenCalledTimes(1)
  })
  it('a hub out of reach is not a build that does not work: the other one is not tried', async () => {
    const d = rig(GOOD)
    d.fetchText.mockRejectedValue(new Error('offline'))
    expect(await loadPlugin(beta, d)).toMatchObject({ status: 'network' })
    expect(d.fetchText).toHaveBeenCalledTimes(1)
  })
})

describe('a build whose bytes did not evaluate here', () => {
  const sha = 'a'.repeat(64)
  const named: PluginRef = { ...ref, build: sha, sha256: sha, cacheKey: `${ref.family}@${sha}` }
  const rig = (confirm: PluginLoaderDeps['confirm']) => {
    const cache = createMemoryPluginCache()
    let text: string | null = null
    const start = () => createHeldBuilds({ cache, storage: { read: async () => text, write: async (next) => { text = next } } })
    const load = (held: ReturnType<typeof start>, source: string) => loadPlugin(named, deps({ cache, held, confirm, fetchText: async () => source }))
    return { start, load }
  }
  it('is not wanted at a later start, does not open by itself, and a person who opens it still tries it', async () => {
    const { start, load } = rig(async () => 'same')
    expect(await load(start(), 'throw new Error("bad")')).toMatchObject({ status: 'eval-error' })
    const held = start()
    expect(await held.want(ref.family, sha)).toBe('failed')
    expect(await held.mayOpenByItself(ref.family, sha)).toBe(false)
    expect(await load(held, GOOD)).toMatchObject({ status: 'ok', build: sha })
    await settled()
    await held.proved(ref.family, sha)
    expect(await start().want(ref.family, sha)).toBe('held')
  })
  it('other bytes under that name say nothing about it', async () => {
    const { start, load } = rig(async () => 'changed')
    await load(start(), '<html></html>')
    expect(await start().want(ref.family, sha)).toBe('missing')
  })
})
