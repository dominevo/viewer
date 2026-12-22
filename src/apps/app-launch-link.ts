/**
 * app-launch-link — opening an `rn-plugin` app at a place, as a viewer URL (host API 10, planning#1252).
 *
 *   /apps/<appId>?<key>=<value>&…        e.g. /apps/notifications?section=settings&settingsPage=phone
 *
 * The route (`app/(app)/(active-app)/(viewer)/apps/[appId].tsx`) opens the app (`useAppStore.open`) with the query carried as the
 * plugin's entry path, `/?<query>`; the app reads the query through `useKitLaunchParams()`. The same string works
 * as a deep link. Values are strings; an empty value or key is dropped; a
 * repeated key keeps its first value. No params: `/apps/<appId>` opens the app at its root as a drawer tap does.
 */
import type { ConnState } from '../connection/recheck-policy.js'
import type { AppCatalog } from './app-catalog.js'

export const APP_LINK_FAMILY = '/apps'

export type LaunchParams = Readonly<Record<string, string>>

export const NO_LAUNCH_PARAMS: LaunchParams = Object.freeze({})

/** The viewer URL that opens `appId` at `params`. */
export function appLaunchPath(appId: string, params: LaunchParams = NO_LAUNCH_PARAMS): string {
  const query = new URLSearchParams(Object.entries(params).filter(([key, value]) => key !== '' && value !== '')).toString()
  const base = `${APP_LINK_FAMILY}/${encodeURIComponent(appId)}`
  return query === '' ? base : `${base}?${query}`
}

/** The entry path a plugin frame is opened on for these params: `/` for none (restores its last place), `/?query` otherwise. */
export function pluginEntryPath(params: LaunchParams): string {
  const query = new URLSearchParams(Object.entries(params).filter(([key, value]) => key !== '' && value !== '')).toString()
  return query === '' ? '/' : `/?${query}`
}

/** The params carried by an entry path (what `useKitLaunchParams` answers); none for a plain path. */
export function launchParamsOf(entryPath: string): LaunchParams {
  const start = entryPath.indexOf('?')
  if (start === -1) return NO_LAUNCH_PARAMS
  const out: Record<string, string> = {}
  for (const [key, value] of new URLSearchParams(entryPath.slice(start + 1).split('#', 1)[0])) {
    if (key !== '' && value !== '' && !(key in out)) out[key] = value
  }
  return Object.keys(out).length === 0 ? NO_LAUNCH_PARAMS : out
}

export function sameLaunchParams(a: LaunchParams, b: LaunchParams): boolean {
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key])
}

/**
 * The params a plugin frame shows. A hidden (kept) frame keeps what it had: the shell only hands the entry path to
 * the visible frame, and a hidden app must not see its params vanish.
 */
export function nextLaunchParams(previous: LaunchParams, entryPath: string, visible: boolean): LaunchParams {
  if (!visible) return previous
  const next = launchParamsOf(entryPath)
  return sameLaunchParams(previous, next) ? previous : next
}

/** What a plugin frame hands its app: the params, and the navigation (`launchId`, the app store's `launchSeq`) they came with. */
export interface FrameLaunch {
  readonly params: LaunchParams
  readonly launchId: number | null
}

export const NO_FRAME_LAUNCH: FrameLaunch = { params: NO_LAUNCH_PARAMS, launchId: null }

/**
 * `nextLaunchParams` plus the navigation. A new navigation (`launchId` moved) with params hands the app a NEW object even
 * when they equal the last ones: the same widget day tapped twice is two launches, and the app tells them apart by identity.
 * A re-render of the same navigation keeps the object. No params is always `NO_LAUNCH_PARAMS`.
 */
export function nextFrameLaunch(previous: FrameLaunch, entryPath: string, visible: boolean, launchId: number): FrameLaunch {
  if (!visible) return previous
  if (launchId === previous.launchId) {
    const params = nextLaunchParams(previous.params, entryPath, true)
    return params === previous.params ? previous : { params, launchId }
  }
  const next = launchParamsOf(entryPath)
  return { params: next === NO_LAUNCH_PARAMS ? NO_LAUNCH_PARAMS : { ...next }, launchId }
}

export type AppLinkDecision =
  | { readonly kind: 'wait' }
  | { readonly kind: 'home' }
  | { readonly kind: 'open'; readonly entryPath: string }

export interface AppLinkContext {
  /** The hub connection: only a `disconnected` one will never answer the catalog. */
  readonly connection: ConnState
  /** The bounded wait for the catalog is over. */
  readonly waitedOut: boolean
}

/**
 * What an app link does: wait for the catalog, open the plugin, or fall back to the Viewer home. An app the hub
 * does not offer, or one that is not an `rn-plugin`, never gets a plugin entry path: the link lands on the home.
 */
export function appLinkDecision(catalog: AppCatalog, appId: string, params: LaunchParams, context: AppLinkContext): AppLinkDecision {
  if (catalog.status === 'pending') return context.connection !== 'disconnected' && !context.waitedOut ? { kind: 'wait' } : { kind: 'home' }
  if (catalog.status === 'unknown') return { kind: 'home' }
  const info = catalog.apps.find((candidate) => candidate.app.id === appId)
  if (info === undefined || info.app.entry.kind !== 'rn-plugin') return { kind: 'home' }
  return { kind: 'open', entryPath: pluginEntryPath(params) }
}
