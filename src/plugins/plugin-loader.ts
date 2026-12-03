/**
 * plugin-loader — turns an `rn-plugin` app entry into a root component.
 *
 * The bundle is plain JS source: `new Function('require', 'module', 'exports', source)`, run with the
 * host registry's `require`. It sets `module.exports.default` (the root component) and
 * `module.exports.hostApi` (the contract it was built for). The source is cached by key; a cache
 * entry that no longer evaluates is dropped and fetched once more. Every way this can go wrong is a
 * value of {@link PluginLoad}, never a throw.
 */
import type { ComponentType } from 'react'

import { isRecord } from '../data/cap-query.js'
import { addonAssetRequest } from '../apps/app-icons.js'
import { log } from '../lib/logger.js'
import { HOST_API, type HostRequire } from './host-registry.js'
import type { PluginCache } from './plugin-cache.js'

/** The props the shell gives the plugin's root component. */
export interface PluginRootProps {
  readonly appId: string
  readonly initialPath: string
}

export interface PluginRef {
  /** `hub|addon|asset` — what a cached bundle is a version OF; older versions of one family are evicted. */
  readonly family: string
  /** `<family>@<version>` — a new version is a new key. */
  readonly cacheKey: string
  readonly request: { readonly uri: string; readonly headers?: Record<string, string> }
  /** The host API the app entry declares. */
  readonly hostApi: number
}

export type PluginLoad =
  | { readonly status: 'ok'; readonly component: ComponentType<PluginRootProps>; readonly from: 'cache' | 'network' }
  | { readonly status: 'network'; readonly message: string }
  | { readonly status: 'eval-error'; readonly message: string }
  | { readonly status: 'host-mismatch'; readonly required: number; readonly host: number }

export interface PluginLoaderDeps {
  readonly fetchText: (uri: string, headers?: Record<string, string>) => Promise<string>
  readonly cache: PluginCache
  readonly require: HostRequire
}

type Evaluated =
  | { readonly status: 'ok'; readonly component: ComponentType<PluginRootProps> }
  | Extract<PluginLoad, { status: 'eval-error' | 'host-mismatch' }>

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/** A function component, or a memo / forwardRef object (anything React can render as a type). */
function isComponentType(v: unknown): v is ComponentType<PluginRootProps> {
  return typeof v === 'function' || (typeof v === 'object' && v !== null && '$$typeof' in v)
}

/** Runs a bundle's source against the host `require` and validates what it exported. */
export function evaluatePlugin(source: string, hostRequire: HostRequire): Evaluated {
  const mod: { exports: unknown } = { exports: {} }
  try {
    // The one dynamic evaluation in the app: a plugin is code the hub serves, by design (planning#908).
    // eslint-disable-next-line no-new-func
    const run = new Function('require', 'module', 'exports', source)
    run(hostRequire, mod, mod.exports)
  } catch (e) {
    return { status: 'eval-error', message: e instanceof Error ? `${e.name}: ${e.message}` : String(e) }
  }
  const exported = mod.exports
  if (!isRecord(exported)) return { status: 'eval-error', message: 'the bundle did not export an object' } // i18n-ok: logged diagnostic, never drawn
  const declared = exported.hostApi
  if (typeof declared !== 'number') return { status: 'eval-error', message: 'the bundle does not declare hostApi' } // i18n-ok: logged diagnostic, never drawn
  if (declared > HOST_API) return { status: 'host-mismatch', required: declared, host: HOST_API }
  const component = exported.default
  if (!isComponentType(component)) return { status: 'eval-error', message: 'the bundle has no default component' } // i18n-ok: logged diagnostic, never drawn
  return { status: 'ok', component }
}

async function cached(deps: PluginLoaderDeps, key: string): Promise<string | null> {
  try {
    return await deps.cache.get(key)
  } catch (e) {
    log.warn('plugin', 'cache read failed; treating as a miss', { key, error: messageOf(e) })
    return null
  }
}

async function store(deps: PluginLoaderDeps, key: string, source: string): Promise<void> {
  try {
    await deps.cache.set(key, source)
  } catch (e) {
    log.warn('plugin', 'cache write failed', { key, error: messageOf(e) })
  }
}

async function forget(deps: PluginLoaderDeps, key: string): Promise<void> {
  try {
    await deps.cache.remove(key)
  } catch (e) {
    log.warn('plugin', 'cache removal failed', { key, error: messageOf(e) })
  }
}

export async function loadPlugin(ref: PluginRef, deps: PluginLoaderDeps): Promise<PluginLoad> {
  if (ref.hostApi > HOST_API) return { status: 'host-mismatch', required: ref.hostApi, host: HOST_API }

  const hit = await cached(deps, ref.cacheKey)
  if (hit !== null) {
    const result = evaluatePlugin(hit, deps.require)
    if (result.status === 'ok') return { ...result, from: 'cache' }
    if (result.status === 'host-mismatch') return result
    log.warn('plugin', 'cached bundle no longer evaluates; fetching it again', { key: ref.cacheKey, error: result.message })
    await forget(deps, ref.cacheKey)
  }

  let source: string
  try {
    source = await deps.fetchText(ref.request.uri, ref.request.headers)
  } catch (e) {
    return { status: 'network', message: messageOf(e) }
  }
  const result = evaluatePlugin(source, deps.require)
  if (result.status === 'eval-error') {
    // What arrived, so a refusal can be told apart from a body that is not the bundle (an HTML page, an error).
    log.warn('plugin', 'downloaded bundle did not evaluate', { key: ref.cacheKey, error: result.message, bytes: source.length, head: source.slice(0, 80) })
  }
  if (result.status !== 'ok') return result
  await store(deps, ref.cacheKey, source)
  await evictOlder(deps, ref)
  return { ...result, from: 'network' }
}

/** Drops the other versions of this bundle: a stored version is never asked for again once a newer one runs. */
async function evictOlder(deps: PluginLoaderDeps, ref: PluginRef): Promise<void> {
  try {
    for (const key of await deps.cache.keys()) {
      if (key !== ref.cacheKey && key.startsWith(`${ref.family}@`)) await deps.cache.remove(key)
    }
  } catch (e) {
    log.warn('plugin', 'cache eviction failed', { family: ref.family, error: messageOf(e) })
  }
}

type FetchLike = (uri: string, init?: { readonly headers?: Record<string, string>; readonly cache?: 'no-store' }) => Promise<{ readonly ok: boolean; readonly status: number; text(): Promise<string> }>

/**
 * Downloads a bundle. The hub serves it at one URL per build with a day of HTTP caching, so a rebuild
 * could come back as the OLD source and be stored under the NEW version: the URL carries the version
 * and the request bypasses the HTTP cache. The version cache is ours.
 */
export async function fetchPluginText(uri: string, version: string, headers: Record<string, string> | undefined, doFetch: FetchLike): Promise<string> {
  const url = `${uri}${uri.includes('?') ? '&' : '?'}v=${encodeURIComponent(version)}`
  const response = await doFetch(url, { cache: 'no-store', ...(headers !== undefined ? { headers } : {}) })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.text()
}

/** What to download for this platform, and under which cache key (per hub, per addon, per asset, per version). */
export function pluginRefOf(input: {
  readonly hubId: string
  readonly addonId: string
  readonly entry: { readonly native: string; readonly web: string; readonly version: string; readonly hostApi: number }
  readonly platform: string
  readonly serverUrl: string
  readonly token: string | null
}): PluginRef {
  const { hubId, addonId, entry, platform, serverUrl, token } = input
  const asset = platform === 'web' ? entry.web : entry.native
  const family = `${hubId}|${addonId}|${asset}`
  return {
    family,
    cacheKey: `${family}@${entry.version}`,
    request: addonAssetRequest(platform, serverUrl, addonId, asset, token),
    hostApi: entry.hostApi,
  }
}
