/**
 * plugin-loader — turns an `rn-plugin` app entry into a root component.
 *
 * The bundle is plain JS source: `new Function('require', 'module', 'exports', source)`, run with the
 * host registry's `require`. It sets `module.exports.default` (the root component) and
 * `module.exports.hostApi` (the contract it was built for). Every way this can go wrong is a value of
 * {@link PluginLoad}, never a throw.
 *
 * On a phone (`deps.held`) a copy already there opens at once, whatever build the hub lists now; the newer one is
 * `app-build-updater.ts`'s. In a browser the cache holds the listed build only. A cached copy that no longer
 * evaluates is dropped, and the bundle is downloaded when none is left.
 */
import type { ComponentType } from 'react'

import { isRecord } from '../data/cap-query.js'
import type { AppInfo } from '../apps/app-catalog.js'
import { addonAssetRequest } from '../apps/app-icons.js'
import { log } from '../lib/logger.js'
import { HOST_API, type HostRequire } from './host-registry.js'
import { buildKey, type HeldBuilds } from './held-builds.js'
import type { PluginCache } from './plugin-cache.js'

/** The props the shell gives the plugin's root component. */
export interface PluginRootProps {
  readonly appId: string
  readonly initialPath: string
}

export interface PluginRef {
  /** `hub|addon|asset` — what a cached bundle is a version OF; older versions of one family are evicted. */
  readonly family: string
  /** Which build of it the hub lists ({@link listedBuildOf}). */
  readonly build: string
  /** What the hub calls that build; a label, never compared. */
  readonly version: string
  /** The checksum of its bytes, from a hub that gives one. */
  readonly sha256: string | null
  /** `false`: the hub could not read the file, so nothing says which build it is. Never an update. */
  readonly identified: boolean
  /** `<family>@<build>` — a new build is a new key. */
  readonly cacheKey: string
  readonly request: { readonly uri: string; readonly headers?: Record<string, string> }
  /** The host API the app entry declares. */
  readonly hostApi: number
}

/** What a load cost, for the measure the frame logs (`app-load-measures.ts`). */
export interface PluginLoadCost {
  /** Length of the source. The build writes ASCII, so it is also its size in bytes. */
  readonly bytes: number
  /** From disk or from the network. */
  readonly readMs: number
  readonly evalMs: number
}

export type PluginLoad =
  | { readonly status: 'ok'; readonly component: ComponentType<PluginRootProps>; readonly from: 'cache' | 'network'; readonly build: string; readonly version: string | null; readonly cost: PluginLoadCost; /** On a phone: what `HeldBuilds.closed` takes. */ readonly ticket?: number }
  | { readonly status: 'network'; readonly message: string; /** The hub no longer has the build that was asked: its list is out of date here. */ readonly moved?: true }
  | { readonly status: 'eval-error'; readonly message: string }
  | { readonly status: 'host-mismatch'; readonly required: number; readonly host: number }

/** `signal` ends the request when it is given up. */
export type FetchText = (uri: string, headers: Record<string, string> | undefined, signal: AbortSignal) => Promise<string>

export interface PluginLoaderDeps {
  readonly fetchText: FetchText
  /** A person asked again: a download already under way may be the stalled one, so it is replaced. */
  readonly again?: boolean
  readonly cache: PluginCache
  readonly require: HostRequire
  /** After a download: is it the build that was asked ({@link BuildVerdict}, `verify-build.ts`)? */
  readonly confirm: (ref: PluginRef, source: string) => Promise<BuildVerdict>
  /** A phone's copies; absent in a browser. */
  readonly held?: HeldBuilds
}

/**
 * The file of every build has one address, so what a download brought is not the listed build for sure: an update in
 * between would store the new bytes under the old name. Its checksum tells, and with a hub that gives none, whether
 * the build is still listed AFTERWARDS. `unknown`: nothing said it.
 */
export type BuildVerdict = 'same' | 'changed' | 'unknown'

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

/** Compiles a source WITHOUT running it: why it is not a bundle (cut short, an error page), or `null`. */
export function sourceProblem(source: string): string | null {
  if (source.trim() === '') return 'the download is empty' // i18n-ok: logged diagnostic, never drawn
  try {
    // eslint-disable-next-line no-new-func
    void new Function('require', 'module', 'exports', source)
    return null
  } catch (e) {
    return messageOf(e)
  }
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

const clock = (): number => performance.now()

interface Timed<T> {
  readonly value: T
  readonly ms: number
}

/** Evaluates, with how long it took. */
function timedEvaluate(source: string, hostRequire: HostRequire): Timed<Evaluated> {
  const from = clock()
  const value = evaluatePlugin(source, hostRequire)
  return { value, ms: clock() - from }
}

type Attempt = Extract<PluginLoad, { status: 'ok' }> | Exclude<Evaluated, { status: 'ok' }> | null

/** One cached copy: `null` when it is not there. */
async function tryCached(deps: PluginLoaderDeps, key: string, build: string, version: string | null): Promise<Attempt> {
  const from = clock()
  const source = await cached(deps, key)
  if (source === null) return null
  const readMs = clock() - from
  const { value, ms } = timedEvaluate(source, deps.require)
  return value.status === 'ok' ? { ...value, from: 'cache', build, version, cost: { bytes: source.length, readMs, evalMs: ms } } : value
}

/** The first of these copies that opens, or `null`. A copy that does not evaluate goes. */
async function openHeld(ref: PluginRef, deps: PluginLoaderDeps, held: HeldBuilds, builds: readonly string[]): Promise<PluginLoad | null> {
  for (const build of builds) {
    // On disk before the copy runs: one that takes the process with it can only be known by what it left (`held-builds.ts`).
    const ticket = await held.opening(ref.family, build)
    const result = await tryCached(deps, buildKey(ref.family, build), build, held.version(ref.family, build))
    if (result?.status === 'ok') {
      held.opened(ref.family, build)
      return { ...result, ticket }
    }
    if (result?.status !== 'eval-error') {
      await held.closed(ref.family, ticket)
      continue
    }
    log.warn('plugin', 'a copy on the phone no longer evaluates; trying another', { key: buildKey(ref.family, build), error: result.message })
    await held.drop(ref.family, build)
  }
  return null
}

/** A download not finished by now is given up, so one that stalls holds neither an app nor the background check. */
export const APP_DOWNLOAD_TIMEOUT_MS = 120_000

interface Download {
  /** The request that took its place, for who already waited. */
  replacedBy: Download | null
  readonly text: Promise<string>
  readonly abort: (reason: Error) => void
}
const downloads = new Map<string, Download>()

function startDownload({ request }: PluginRef, fetchText: FetchText): Download {
  const controller = new AbortController()
  let abort: (reason: Error) => void = () => undefined
  // Raced, not only aborted: a request that ignores its signal must still end here.
  const given = new Promise<never>((_resolve, reject) => {
    abort = (reason) => {
      reject(reason)
      controller.abort()
    }
  })
  const timer = setTimeout(() => abort(new Error('the download timed out')), APP_DOWNLOAD_TIMEOUT_MS) // i18n-ok: logged diagnostic, never drawn
  const text = Promise.race([fetchText(request.uri, request.headers, controller.signal), given]).finally(() => clearTimeout(timer))
  return { replacedBy: null, text, abort }
}

/**
 * Downloads a build once, however many ask for it at the same time (the frame and the background check), per address:
 * the hub by another route is another request. `again` replaces the one under way, and who waited for it gets the new one.
 */
export function downloadOnce(ref: PluginRef, fetchText: FetchText, again = false): Promise<string> {
  const key = `${ref.cacheKey} ${ref.request.uri}`
  const current = downloads.get(key)
  if (current !== undefined && !again) return follow(key, current)
  const next = startDownload(ref, fetchText)
  downloads.set(key, next)
  if (current !== undefined) {
    current.replacedBy = next
    current.abort(new Error('replaced by a new request')) // i18n-ok: logged diagnostic, never drawn
  }
  return follow(key, next)
}

async function follow(key: string, download: Download): Promise<string> {
  try {
    return await download.text
  } catch (e) {
    if (download.replacedBy !== null) return follow(key, download.replacedBy)
    throw e
  } finally {
    if (downloads.get(key) === download) downloads.delete(key)
  }
}

/** Stores what was downloaded, once the hub confirmed it is the build it was asked as. */
async function keep(ref: PluginRef, deps: PluginLoaderDeps, source: string, verdict: Promise<BuildVerdict>): Promise<void> {
  const answer = await verdict.catch((): BuildVerdict => 'unknown')
  if (answer !== 'same') {
    log.info('plugin', 'the downloaded bundle is not stored: the hub does not confirm its build', { key: ref.cacheKey, answer })
    return
  }
  if (deps.held !== undefined) {
    await deps.held.store(ref.family, ref.build, source, ref.version)
    return
  }
  await store(deps, ref.cacheKey, source)
  await evictOlder(deps, ref)
}

export async function loadPlugin(ref: PluginRef, deps: PluginLoaderDeps): Promise<PluginLoad> {
  const { held } = deps
  if (held === undefined) return loadListed(ref, deps)
  const good = await openHeld(ref, deps, held, await held.candidates(ref.family))
  if (good !== null) return good
  const last = async (): Promise<PluginLoad | null> => openHeld(ref, deps, held, await held.lastResort(ref.family))
  // The listed build is the one that failed here, or the hub cannot say which it lists: downloading it changes nothing
  // that is known, unless nothing is held at all.
  if (!ref.identified || (await held.bad(ref.family, ref.build))) return (await last()) ?? loadListed(ref, deps)
  const listed = await loadListed(ref, deps)
  return listed.status === 'network' ? ((await last()) ?? listed) : listed
}

/** The build the hub lists: from a browser's cache, else downloaded. */
async function loadListed(ref: PluginRef, deps: PluginLoaderDeps): Promise<PluginLoad> {
  if (ref.hostApi > HOST_API) return { status: 'host-mismatch', required: ref.hostApi, host: HOST_API }

  if (deps.held === undefined) {
    const result = await tryCached(deps, ref.cacheKey, ref.build, ref.version)
    if (result !== null && result.status !== 'eval-error') return result
    if (result !== null) {
      log.warn('plugin', 'cached bundle no longer evaluates; fetching it again', { key: ref.cacheKey, error: result.message })
      await forget(deps, ref.cacheKey)
    }
  }

  const from = clock()
  let source: string
  try {
    source = await downloadOnce(ref, deps.fetchText, deps.again)
  } catch (e) {
    return { status: 'network', message: messageOf(e), ...(e instanceof BuildMovedError ? { moved: true } : {}) }
  }
  const readMs = clock() - from
  const ticket = await deps.held?.opening(ref.family, ref.build)
  const { value: result, ms } = timedEvaluate(source, deps.require)
  if (result.status === 'eval-error') {
    // What arrived, so a refusal can be told apart from a body that is not the bundle (an HTML page, an error).
    log.warn('plugin', 'downloaded bundle did not evaluate', { key: ref.cacheKey, error: result.message, bytes: source.length, head: source.slice(0, 80) })
  }
  if (result.status !== 'ok') {
    if (ticket !== undefined) await deps.held?.closed(ref.family, ticket)
    return result
  }
  deps.held?.opened(ref.family, ref.build)
  // Behind the app's back: it opens now, and the hub is asked meanwhile.
  void keep(ref, deps, source, deps.confirm(ref, source))
  return { ...result, from: 'network', build: ref.build, version: ref.version, cost: { bytes: source.length, readMs, evalMs: ms }, ...(ticket === undefined ? {} : { ticket }) }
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

type FetchLike = (uri: string, init?: { readonly headers?: Record<string, string>; readonly cache?: 'no-store'; readonly signal?: AbortSignal }) => Promise<{ readonly ok: boolean; readonly status: number; text(): Promise<string> }>

/** The hub's file is not the build that was asked (HTTP 409): its list has to be read again. */
export class BuildMovedError extends Error {}

/** The hub refused the checksum itself (HTTP 400): a fault of this app, which asking again does not mend. */
export class InvalidChecksumError extends Error {}

/**
 * Downloads a bundle. The hub serves it at one URL per build with a day of HTTP caching, so a rebuild
 * could come back as the OLD source and be stored under the NEW version: the URL carries the version
 * and the request bypasses the HTTP cache. The version cache is ours. With a checksum the URL asks for
 * those very bytes, and the hub refuses when its file is another one.
 */
export async function fetchPluginText(uri: string, { version, sha256 }: Pick<PluginRef, 'version' | 'sha256'>, headers: Record<string, string> | undefined, doFetch: FetchLike, signal?: AbortSignal): Promise<string> {
  const url = `${uri}${uri.includes('?') ? '&' : '?'}${sha256 === null ? `v=${encodeURIComponent(version)}` : `sha256=${sha256}`}`
  const response = await doFetch(url, { cache: 'no-store', ...(headers !== undefined ? { headers } : {}), ...(signal !== undefined ? { signal } : {}) })
  if (sha256 !== null && response.status === 409) throw new BuildMovedError('the hub has another build now') // i18n-ok: logged diagnostic, never drawn
  if (sha256 !== null && response.status === 400) throw new InvalidChecksumError('the hub refused the checksum') // i18n-ok: logged diagnostic, never drawn
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.text()
}

type EntryFiles = { readonly native: string; readonly web: string; readonly version: string }

const assetOf = (entry: EntryFiles, platform: string): string => (platform === 'web' ? entry.web : entry.native)

/**
 * What identifies the build the hub lists for a platform: the only place that decides it. The checksum of its bytes
 * where the hub gives checksums (equal bytes are then one copy, whatever the version says), the version where it gives none.
 */
export function listedBuildOf(entry: EntryFiles, assets: AppInfo['assets'], platform: string): Pick<PluginRef, 'build' | 'version' | 'sha256' | 'identified'> {
  const sha256 = assets?.[assetOf(entry, platform)]?.sha256 ?? null
  return { build: sha256 ?? entry.version, version: entry.version, sha256, identified: assets === undefined || sha256 !== null }
}

/** What to download for this platform, and under which cache key (per hub, per addon, per asset, per version). */
export function pluginRefOf(input: {
  readonly hubId: string
  readonly addonId: string
  readonly entry: EntryFiles & { readonly hostApi: number }
  readonly assets: AppInfo['assets']
  readonly platform: string
  readonly serverUrl: string
  readonly token: string | null
}): PluginRef {
  const { hubId, addonId, entry, assets, platform, serverUrl, token } = input
  const asset = assetOf(entry, platform)
  const family = `${hubId}|${addonId}|${asset}`
  const listed = listedBuildOf(entry, assets, platform)
  return {
    family,
    ...listed,
    cacheKey: buildKey(family, listed.build),
    request: addonAssetRequest(platform, serverUrl, addonId, asset, token),
    hostApi: entry.hostApi,
  }
}
