/**
 * app-build-updater — keeps every hub app on the phone, in the background (planning#909).
 *
 * One round goes through the listed apps ONE AT A TIME: a build the phone does not hold is downloaded, compiled
 * without running it, confirmed with the hub, and stored beside the copy that runs. Nothing here opens, reloads or
 * replaces an app. A failure is reported and leaves the round going; a later round tries again once `download-backoff.ts`
 * lets it. Compiling and hashing hold the JS thread, so no app is started while the person watches, talks or transfers.
 */
import type { AppInfo, RnPluginEntry } from '../apps/app-catalog.js'
import { log } from '../lib/logger.js'
import type { AppBuildPhase, AppBuildStatus } from './app-builds-store.js'
import type { DownloadBackoff, Failure } from './download-backoff.js'
import type { HeldBuilds } from './held-builds.js'
import { BuildMovedError, InvalidChecksumError, sourceProblem, type BuildVerdict, type PluginRef } from './plugin-loader.js'

export type PluginAppInfo = AppInfo & { readonly app: { readonly entry: RnPluginEntry } }

export function pluginApps(apps: readonly AppInfo[]): readonly PluginAppInfo[] {
  return apps.flatMap((info) => (info.app.entry.kind === 'rn-plugin' ? [{ ...info, app: { ...info.app, entry: info.app.entry } }] : []))
}

export interface AppBuildUpdaterDeps {
  readonly held: HeldBuilds
  /** Read when the app's turn comes: the token and the route may have moved since the round started. */
  readonly refOf: (info: PluginAppInfo) => PluginRef
  readonly download: (ref: PluginRef) => Promise<string>
  readonly confirm: (info: PluginAppInfo, ref: PluginRef, source: string) => Promise<BuildVerdict>
  /** What failed before in this run. */
  readonly backoff: DownloadBackoff
  /** The person watches, talks or transfers: nothing is started now. */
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

/** How often a download already here asks whether the person is still busy. */
export const BUSY_POLL_MS = 5_000

const failureOf = (e: unknown): Failure => (e instanceof BuildMovedError ? 'moved' : e instanceof InvalidChecksumError ? 'final' : 'failed')

/** Downloads and stores one build. Throws with the reason when it cannot. */
async function fetchBuild(info: PluginAppInfo, ref: PluginRef, deps: AppBuildUpdaterDeps): Promise<void> {
  const source = await deps.download(ref)
  // Something may have started while it arrived: what follows holds the JS thread, so it waits with the bytes in hand.
  while (deps.busy()) {
    if (!deps.alive()) throw new Error('the round ended while the person was busy') // i18n-ok: logged diagnostic, never drawn
    await new Promise((resolve) => setTimeout(resolve, BUSY_POLL_MS))
  }
  const problem = sourceProblem(source)
  if (problem !== null) throw new Error(problem)
  const verdict = await deps.confirm(info, ref, source)
  if (verdict === 'changed') throw new BuildMovedError('the download is another build than the one listed') // i18n-ok: logged diagnostic, never drawn
  if (verdict !== 'same') throw new Error('nothing confirmed the build') // i18n-ok: logged diagnostic, never drawn
  if (!(await deps.held.store(ref.family, ref.build, source, ref.version))) throw new Error('the copy could not be stored') // i18n-ok: logged diagnostic, never drawn
}

async function checkOne(info: PluginAppInfo, deps: AppBuildUpdaterDeps): Promise<boolean> {
  const ref = deps.refOf(info)
  const { family, build } = ref
  const tell = async (phase: AppBuildPhase): Promise<void> => {
    const held = await deps.held.inspect(family)
    if (deps.alive()) deps.report(family, { ...held, label: info.app.label, phase })
  }
  // The hub could not read the file: nothing says it is another build, and what is held stays.
  if (!ref.identified) {
    await tell('idle')
    return true
  }
  if (ref.sha256 !== null) await deps.held.adopt(family, build, deps.digest)
  // Built for a newer app than this one: the copy held stays, and nothing is downloaded that could not run.
  const wanted = ref.hostApi > deps.hostApi || deps.held.refused(family, build) ? 'held' : await deps.held.want(family, build, ref.version)
  if (wanted === 'failed') {
    await tell('failed')
    return true
  }
  if (wanted === 'held') {
    await tell('idle')
    return true
  }
  if (deps.backoff.waits(ref.cacheKey)) {
    await tell('failed')
    return false
  }
  if (deps.busy()) {
    await tell('idle')
    return false
  }
  await tell('downloading')
  try {
    await fetchBuild(info, ref, deps)
    deps.backoff.succeeded(ref.cacheKey)
    log.info('plugin', 'an app build is on the phone', { app: info.app.id, build })
    await tell('idle')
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
    if (!(await checkOne(info, deps))) complete = false
  }
  return complete
}
