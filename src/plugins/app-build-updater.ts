/**
 * app-build-updater — keeps every hub app on the phone, in the background (planning#909).
 *
 * One round goes through the listed apps ONE AT A TIME: a build the phone does not hold is downloaded, compiled
 * without running it, confirmed with the hub, and stored beside the copy that runs. Nothing here opens, reloads or
 * replaces an app. A failure is reported and leaves the round going; a later round tries again once `download-backoff.ts`
 * lets it. Only the compile holds the JS thread, so it is left out while the person watches, talks or transfers. The
 * rest goes on: a person who always has a live picture on screen gets the newer build too.
 */
import type { AppInfo, RnPluginEntry } from '../apps/app-catalog.js'
import { log } from '../lib/logger.js'
import type { AppBuildPhase, AppBuildStatus } from './app-builds-store.js'
import { proofOf } from './build-proof.js'
import { compareBuildVersions } from './build-version.js'
import type { DownloadBackoff, Failure } from './download-backoff.js'
import type { HeldBuilds } from './held-builds.js'
import { copyOf, type SignatureChecker } from './signature-check.js'
import { BuildMovedError, InvalidChecksumError } from './plugin-download.js'
import { sourceProblem } from './plugin-loader.js'
import type { BuildVerdict, PluginRef } from './plugin-ref.js'

export type PluginAppInfo = AppInfo & { readonly app: { readonly entry: RnPluginEntry } }

export function pluginApps(apps: readonly AppInfo[]): readonly PluginAppInfo[] {
  return apps.flatMap((info) => (info.app.entry.kind === 'rn-plugin' ? [{ ...info, app: { ...info.app, entry: info.app.entry } }] : []))
}

export interface AppBuildUpdaterDeps {
  readonly held: HeldBuilds
  /** Told of a build that was fetched and confirmed; nothing waits for it. */
  readonly signature?: SignatureChecker
  /** Read when the app's turn comes: the token and the route may have moved since the round started. */
  readonly refOf: (info: PluginAppInfo) => PluginRef
  readonly download: (ref: PluginRef) => Promise<string>
  readonly confirm: (info: PluginAppInfo, ref: PluginRef, source: string) => Promise<BuildVerdict>
  /** What failed before in this run. */
  readonly backoff: DownloadBackoff
  /** The person watches, talks or transfers: the compile is left out. */
  readonly busy: () => boolean
  readonly digest: (source: string) => Promise<string>
  /** The hub has another build than its list said: read the list again. */
  readonly moved: () => void
  readonly report: (family: string, status: AppBuildStatus) => void
  /** False once the round belongs to nobody (signed out, another hub, connection down). */
  readonly alive: () => boolean
  /** The host API this app implements. */
  readonly hostApi: number
}

const failureOf = (e: unknown): Failure => (e instanceof BuildMovedError ? 'moved' : e instanceof InvalidChecksumError ? 'final' : 'failed')

/** Downloads and stores one build. Throws with the reason when it cannot. */
async function fetchBuild(info: PluginAppInfo, ref: PluginRef, deps: AppBuildUpdaterDeps): Promise<void> {
  const source = await deps.download(ref)
  // A copy stored without this check that does not evaluate is dropped when it is opened, for the proven one (`loadPlugin`).
  const problem = deps.busy() ? null : sourceProblem(source)
  if (problem !== null) {
    // The very bytes the hub lists: they will not compile at the next start either.
    if (ref.sha256 !== null && (await deps.confirm(info, ref, source)) === 'same') await deps.held.drop(ref.family, ref.build, true)
    throw new Error(problem)
  }
  const verdict = await deps.confirm(info, ref, source)
  if (verdict === 'changed') throw new BuildMovedError('the download is another build than the one listed') // i18n-ok: logged diagnostic, never drawn
  if (verdict !== 'same') throw new Error('nothing confirmed the build') // i18n-ok: logged diagnostic, never drawn
  void deps.signature?.(copyOf(ref, ref.build, ref.version, proofOf(ref.signed), source))
  if (!(await deps.held.store(ref.family, ref.build, source, ref.version, ref.beta, proofOf(ref.signed)))) throw new Error('the copy could not be stored') // i18n-ok: logged diagnostic, never drawn
}

/** Whether the phone lives on the track of `ref.fallback`, or on nothing: an older copy of the listed track is better than a change of track. */
async function needsOther(ref: PluginRef, { held }: AppBuildUpdaterDeps): Promise<boolean> {
  if (ref.fallback === null) return false
  const { running, broken, runningBeta } = await held.inspect(ref.family)
  return running === null || broken === true || (runningBeta === true) === ref.fallback.beta
}

/** By app and by the two versions: said once per run, not at every round. */
const saidLower = new Set<string>()

/** Only told: a build that went back, a restore, or "Beta updates" turned off are good reasons for a lower version. */
async function tellLower(info: PluginAppInfo, ref: PluginRef, { held }: AppBuildUpdaterDeps): Promise<void> {
  const lastRun = await held.lastRun(ref.family)
  if (lastRun === null || compareBuildVersions(ref.version, lastRun) >= 0) return
  const key = `${ref.family}|${lastRun}|${ref.version}`
  if (saidLower.has(key)) return
  saidLower.add(key)
  log.info('plugin', 'the hub offers a lower version than the one last run', { app: info.app.id, offered: ref.version, lastRun, track: ref.beta ? 'beta' : 'stable' })
}

/** `rest`: what is told once there is nothing left to do. */
async function checkBuild(info: PluginAppInfo, ref: PluginRef, deps: AppBuildUpdaterDeps, rest: AppBuildPhase = 'idle'): Promise<boolean> {
  const { family, build } = ref
  const tell = async (phase: AppBuildPhase): Promise<void> => {
    const held = await deps.held.inspect(family)
    if (deps.alive()) deps.report(family, { ...held, label: info.app.label, phase })
  }
  await deps.held.rehome(ref.formerly, family)
  // The hub could not read the file: nothing says it is another build, and what is held stays.
  if (!ref.identified) {
    await tell('idle')
    return true
  }
  if (ref.sha256 !== null) await deps.held.adopt(family, build, deps.digest)
  // Every listed build that is held, not only the one followed: a copy from before gets its proof without a download.
  for (const listed of [ref, ref.fallback]) if (listed !== null && listed.sha256 !== null) await deps.held.keepProof(family, listed.build, proofOf(listed.signed))
  // The other build of the app, asked for because this one does not work here, is no step back of the hub's.
  if (rest === 'idle') await tellLower(info, ref, deps)
  // Withdrawn, or built for a newer app than this one: the copy held stays, and nothing is downloaded that could not run.
  const asked = ref.hostApi > deps.hostApi || ref.unfit !== null || ref.withdrawn ? 'held' : await deps.held.want(family, build, ref.version, ref.beta)
  const wanted = asked === 'missing' && deps.held.refused(family, build) ? 'held' : asked
  // The listed build does not work here: the other one is kept up to date meanwhile, and the row still says so.
  if ((wanted === 'failed' || deps.held.refused(family, build)) && ref.fallback !== null && (await needsOther(ref, deps))) return checkBuild(info, { ...ref.fallback, fallback: null }, deps, 'failed')
  if (wanted === 'failed') {
    await tell('failed')
    return true
  }
  if (wanted === 'held') {
    await tell(rest)
    return true
  }
  if (deps.backoff.waits(ref.cacheKey)) {
    await tell('failed')
    return false
  }
  await tell('downloading')
  try {
    await fetchBuild(info, ref, deps)
    deps.backoff.succeeded(ref.cacheKey)
    log.info('plugin', 'an app build is on the phone', { app: info.app.id, build })
    await tell(rest)
    return true
  } catch (e) {
    // The connection or the app went away under it: that says nothing about the build.
    if (!deps.alive()) {
      await tell('idle')
      return false
    }
    if (!deps.backoff.failed(ref.cacheKey, failureOf(e))) {
      // Not a failure to tell: our list is old, and the next one says what the hub has.
      log.info('plugin', 'the hub has another build than it listed', { app: info.app.id, build, reason: e instanceof Error ? e.message : String(e) })
      deps.moved()
      await tell('idle')
      return false
    }
    log.warn('plugin', 'an app build could not be fetched in the background', { app: info.app.id, build, error: e instanceof Error ? e.message : String(e) })
    await tell('failed')
    return false
  }
}

/** One round. Answers whether everything listed is on the phone. */
export async function updateAppBuilds(apps: readonly AppInfo[], deps: AppBuildUpdaterDeps): Promise<boolean> {
  let complete = true
  for (const info of pluginApps(apps)) {
    if (!deps.alive()) return false
    if (!(await checkBuild(info, deps.refOf(info), deps))) complete = false
  }
  return complete
}
