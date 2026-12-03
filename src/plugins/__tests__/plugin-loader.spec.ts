import { describe, expect, it, vi } from 'vitest'

import { createMemoryPluginCache } from '../plugin-cache.js'
import { evaluatePlugin, loadPlugin, type PluginLoaderDeps, type PluginRef } from '../plugin-loader.js'

const GOOD = 'module.exports.default = function Root() { return null }; module.exports.hostApi = 1'
const ref: PluginRef = { cacheKey: 'media@1.0.0:native.js', request: { uri: 'https://hub/api/addon-assets/media/native.js' }, hostApi: 1 }

function deps(over: Partial<PluginLoaderDeps> = {}): PluginLoaderDeps {
  return {
    fetchText: vi.fn(async () => GOOD),
    cache: createMemoryPluginCache(),
    require: (id: string) => {
      throw new Error(`module ${id} is not provided by this app (host API 1)`)
    },
    ...over,
  }
}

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
    expect(r).toEqual({ status: 'eval-error', message: 'boom' })
  })
  it('reports a syntax error as eval-error', () => {
    expect(evaluatePlugin('var = ;', deps().require).status).toBe('eval-error')
  })
  it('reports an unknown module as eval-error naming it', () => {
    const r = evaluatePlugin("require('lodash')", deps().require)
    expect(r).toEqual({ status: 'eval-error', message: 'module lodash is not provided by this app (host API 1)' })
  })
  it('refuses a bundle without a component', () => {
    expect(evaluatePlugin('module.exports.hostApi = 1', deps().require).status).toBe('eval-error')
  })
  it('refuses a bundle that declares no host API', () => {
    expect(evaluatePlugin('module.exports.default = function R() {}', deps().require).status).toBe('eval-error')
  })
  it('refuses a bundle built for a newer host API', () => {
    const r = evaluatePlugin('module.exports.default = function R() {}; module.exports.hostApi = 2', deps().require)
    expect(r).toEqual({ status: 'host-mismatch', required: 2, host: 1 })
  })
})

describe('loadPlugin', () => {
  it('fetches on a cache miss, evaluates and caches the source', async () => {
    const d = deps()
    const r = await loadPlugin(ref, d)
    expect(r.status).toBe('ok')
    if (r.status === 'ok') expect(r.from).toBe('network')
    expect(d.fetchText).toHaveBeenCalledTimes(1)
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
    await loadPlugin({ ...ref, cacheKey: 'media@1.0.1:native.js' }, d)
    expect(d.fetchText).toHaveBeenCalledTimes(2)
  })
  it('refuses a newer declared host API before any request', async () => {
    const d = deps()
    const r = await loadPlugin({ ...ref, hostApi: 2 }, d)
    expect(r).toEqual({ status: 'host-mismatch', required: 2, host: 1 })
    expect(d.fetchText).not.toHaveBeenCalled()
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
    expect(await d.cache.get(ref.cacheKey)).toBe(GOOD)
  })
  it('a cache that throws is a miss, not a failure', async () => {
    const cache = {
      get: vi.fn(async () => { throw new Error('disk') }),
      set: vi.fn(async () => { throw new Error('disk') }),
      remove: vi.fn(async () => undefined),
    }
    const r = await loadPlugin(ref, deps({ cache }))
    expect(r.status).toBe('ok')
  })
})
