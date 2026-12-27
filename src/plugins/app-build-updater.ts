/**
 * app-build-updater — keeps every hub app on the phone, in the background (planning#909).
 *
 * One round goes through the listed apps ONE AT A TIME: a build the phone does not hold is downloaded, compiled
 * without running it, confirmed with the hub, and stored beside the copy that runs. Nothing here opens, reloads or
 * replaces an app. A failure is reported and leaves the round going; the next round tries again.
 */
import type { AppInfo, RnPluginEntry } from '../apps/app-catalog.js'
import { log } from '../lib/logger.js'
import type { AppBuildPhase, AppBuildStatus } from './app-builds-store.js'
import type { HeldBuilds } from './held-builds.js'
import { sourceProblem, type BuildVerdict, type PluginRef } from './plugin-loader.js'

/** A download that says nothing for this long is given up, so one app never blocks the others. */
export const APP_DOWNLOAD_TIMEOUT_MS = 120_000

export type PluginAppInfo = AppInfo & { readonly app: { readonly entry: RnPluginEntry } }

export function pluginApps(apps: readonly AppInfo[]): readonly PluginAppInfo[] {
  return apps.flatMap((info) => (info.app.entry.kind === 'rn-plugin' ? [{ ...info, app: { ...info.app, entry: info.app.entry } }] : []))
}

export interface AppBuildUpdaterDeps {
  readonly held: HeldBuilds
  /** Read when the app's turn comes: the token and the route may have moved since the round started. */
  readonly refOf: (info: PluginAppInfo) => PluginRef
  readonly download: (ref: PluginRef) => Promise<string>
  readonly confirm: (info: PluginAppInfo, ref: PluginRef) => Promise<BuildVerdict>
  readonly report: (family: string, status: AppBuildStatus) => void
  /** False once the round belongs to nobody (signed out, another hub, connection down). */
  readonly alive: () => boolean
  /** The host API this app implements. */
  readonly hostApi: number
}

async function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('the download timed out')), ms) // i18n-ok: logged diagnostic, never drawn
  })
  try {
    return await Promise.race([work, limit])
  } finally {
    clearTimeout(timer)
  }
}

/** Downloads and stores one build. Throws with the reason when it cannot. */
async function fetchBuild(info: PluginAppInfo, ref: PluginRef, deps: AppBuildUpdaterDeps): Promise<void> {
  const source = await within(deps.download(ref), APP_DOWNLOAD_TIMEOUT_MS)
  const problem = sourceProblem(source)
  if (problem !== null) throw new Error(problem)
  const verdict = await deps.confirm(info, ref)
  if (verdict !== 'same') throw new Error(verdict === 'changed' ? 'the hub lists another build now' : 'the hub did not confirm the build') // i18n-ok: logged diagnostic, never drawn
  if (!(await deps.held.store(ref.family, ref.build, source))) throw new Error('the copy could not be stored') // i18n-ok: logged diagnostic, never drawn
}

async function checkOne(info: PluginAppInfo, deps: AppBuildUpdaterDeps): Promise<boolean> {
  const ref = deps.refOf(info)
  const { family, build } = ref
  const tell = async (phase: AppBuildPhase): Promise<void> => {
    const held = await deps.held.inspect(family)
    if (deps.alive()) deps.report(family, { ...held, label: info.app.label, phase })
  }
  // Built for a newer app than this one: the copy held stays, and nothing is downloaded that could not run.
  const wanted = ref.hostApi > deps.hostApi || deps.held.refused(family, build) ? 'held' : await deps.held.want(family, build)
  if (wanted === 'held') {
    await tell('idle')
    return true
  }
  await tell('downloading')
  try {
    await fetchBuild(info, ref, deps)
    log.info('plugin', 'an app build is on the phone', { app: info.app.id, build })
    await tell('idle')
    return true
  } catch (e) {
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
