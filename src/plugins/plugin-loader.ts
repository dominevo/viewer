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
import { log } from '../lib/logger.js'
import { HOST_API, type HostRequire } from './host-registry.js'
import { proofOf } from './build-proof.js'
import type { HeldBuilds } from './held-builds.js'
import { buildKey } from './held-index.js'
import type { PluginCache } from './plugin-cache.js'
import { BuildMovedError, downloadOnce, type FetchText } from './plugin-download.js'
import type { BuildVerdict, PluginRef } from './plugin-ref.js'
import { copyOf, type SignatureChecker } from './signature-check.js'

/** The props the shell gives the plugin's root component. */
export interface PluginRootProps {
  readonly appId: string
  readonly initialPath: string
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
  | { readonly status: 'host-mismatch'; readonly required: number; readonly host: number; /** Host modules the installed app does not have. */ readonly missing?: readonly string[] }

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
  /** Told of a build of a phone that opened; nothing waits for it. */
  readonly signature?: SignatureChecker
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
async function tryCached(deps: PluginLoaderDeps, read: () => Promise<string | null>, build: string, version: string | null, ran?: (source: string) => void): Promise<Attempt> {
  const from = clock()
  const source = await read()
  if (source === null) return null
  const readMs = clock() - from
  const { value, ms } = timedEvaluate(source, deps.require)
  if (value.status === 'ok') ran?.(source)
  return value.status === 'ok' ? { ...value, from: 'cache', build, version, cost: { bytes: source.length, readMs, evalMs: ms } } : value
}

/** Whether these are the very bytes the hub lists: one cut short, or damaged on the phone, says nothing about the build. */
async function isListed(ref: PluginRef, deps: PluginLoaderDeps, source: string | null): Promise<boolean> {
  return ref.sha256 !== null && source !== null && (await deps.confirm(ref, source).catch((): BuildVerdict => 'unknown')) === 'same'
}

/** The first of these copies that opens, or `null`. A copy that does not evaluate goes. */
async function openHeld(ref: PluginRef, deps: PluginLoaderDeps, held: HeldBuilds, builds: readonly string[]): Promise<PluginLoad | null> {
  for (const build of builds) {
    // On disk before the copy runs: one that takes the process with it can only be known by what it left (`held-builds.ts`).
    const ticket = await held.opening(ref.family, build)
    const check = (source: string): void => void deps.signature?.(copyOf(ref, build, held.version(ref.family, build), held.proof(ref.family, build), source))
    const result = await tryCached(deps, () => held.read(ref.family, build), build, held.version(ref.family, build), check)
    if (result?.status === 'ok') {
      held.opened(ref.family, build)
      return { ...result, ticket }
    }
    if (result?.status !== 'eval-error') {
      await held.closed(ref.family, ticket)
      continue
    }
    log.warn('plugin', 'a copy on the phone no longer evaluates; trying another', { key: buildKey(ref.family, build), error: result.message })
    const listed = [ref, ref.fallback].find((r) => r?.build === build) ?? null
    await held.drop(ref.family, build, listed !== null && (await isListed(listed, deps, await held.read(ref.family, build))))
  }
  return null
}

/** How long a silent download is waited for when a failed copy on the phone can be opened instead of waiting. */
export const HELD_PATIENCE_MS = 8_000

/** Stores what was downloaded, once the hub confirmed it is the build it was asked as. */
async function keep(ref: PluginRef, deps: PluginLoaderDeps, source: string, verdict: Promise<BuildVerdict>): Promise<void> {
  const answer = await verdict.catch((): BuildVerdict => 'unknown')
  if (answer !== 'same') {
    log.info('plugin', 'the downloaded bundle is not stored: the hub does not confirm its build', { key: ref.cacheKey, answer })
    return
  }
  if (deps.held !== undefined) {
    void deps.signature?.(copyOf(ref, ref.build, ref.version, proofOf(ref.signed), source))
    await deps.held.store(ref.family, ref.build, source, ref.version, ref.beta, proofOf(ref.signed))
    return
  }
  await store(deps, ref.cacheKey, source)
  await evictOlder(deps, ref)
}

export async function loadPlugin(ref: PluginRef, deps: PluginLoaderDeps): Promise<PluginLoad> {
  const { held } = deps
  if (held === undefined) return loadListed(ref, deps)
  await held.rehome(ref.formerly, ref.family)
  const good = await openHeld(ref, deps, held, await held.candidates(ref.family))
  if (good !== null) return good
  const last = async (): Promise<PluginLoad | null> => openHeld(ref, deps, held, await held.lastResort(ref.family))
  // The listed build is the one that failed here, or the hub cannot say which it lists: the other build of the app is
  // asked instead. Without one, downloading the listed one changes nothing that is known, unless nothing is held at all.
  const works = async (build: PluginRef | null): Promise<boolean> => build !== null && build.identified && !(await held.bad(build.family, build.build))
  const wanted = (await works(ref)) ? ref : (await works(ref.fallback)) ? ref.fallback : null
  if (wanted === null) return (await last()) ?? loadListed(ref, deps)
  const patience = (await held.lastResort(ref.family)).length > 0 ? HELD_PATIENCE_MS : null
  const first = await loadListed(wanted, deps, patience)
  const other = first.status === 'eval-error' && wanted === ref && (await works(ref.fallback)) ? ref.fallback : null
  const listed = other === null ? first : await loadListed(other, deps, patience)
  // The background check goes for the other one too, rather than fetch the listed one again.
  if (other !== null && listed.status === 'ok') await held.drop(ref.family, ref.build)
  if (listed.status === 'ok') return listed
  // Whatever kept the listed build from opening, a copy that failed before may still open now.
  const old = await last()
  if (old !== null) log.warn('plugin', 'the listed build did not open; a copy that failed before was tried', { key: ref.cacheKey, listed: listed.status, opened: old.status })
  return old ?? listed
}

/** The build the hub lists: from a browser's cache, else downloaded. */
async function loadListed(ref: PluginRef, deps: PluginLoaderDeps, patienceMs: number | null = null): Promise<PluginLoad> {
  // Not a mismatch: a newer version of this app would not open it either.
  if (ref.withdrawn || deps.held?.withdrawn(ref.family, ref.build) === true) return { status: 'eval-error', message: 'this build of the app was withdrawn' } // i18n-ok: logged diagnostic, never drawn
  if (ref.hostApi > HOST_API || ref.unfit !== null) return { status: 'host-mismatch', required: ref.hostApi, host: HOST_API, ...(ref.unfit === null ? {} : { missing: ref.unfit.missing }) }

  if (deps.held === undefined) {
    const result = await tryCached(deps, () => cached(deps, ref.cacheKey), ref.build, ref.version)
    if (result !== null && result.status !== 'eval-error') return result
    if (result !== null) {
      log.warn('plugin', 'cached bundle no longer evaluates; fetching it again', { key: ref.cacheKey, error: result.message })
      await forget(deps, ref.cacheKey)
    }
  }

  const from = clock()
  let source: string
  try {
    source = await downloadOnce(ref, deps.fetchText, deps.again, patienceMs)
  } catch (e) {
    return { status: 'network', message: messageOf(e), ...(e instanceof BuildMovedError ? { moved: true } : {}) }
  }
  const readMs = clock() - from
  const ticket = await deps.held?.opening(ref.family, ref.build)
  const { value: result, ms } = timedEvaluate(source, deps.require)
  if (result.status === 'eval-error') {
    // What arrived, so a refusal can be told apart from a body that is not the bundle (an HTML page, an error).
    log.warn('plugin', 'downloaded bundle did not evaluate', { key: ref.cacheKey, error: result.message, bytes: source.length, head: source.slice(0, 80) })
    if (deps.held !== undefined && (await isListed(ref, deps, source))) await deps.held.drop(ref.family, ref.build, true)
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
