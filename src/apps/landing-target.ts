/**
 * landing-target — "open app X at target T" (planning#1440, #1441), as pure rules.
 *
 *   <scheme>://landing/<appId>?t=<kind>:<value>      web: /landing/<appId>?t=<kind>:<value>
 *
 * `appId` is the id `apps.listApps` returns (not the addon id). The target is a `<kind>:<value>` string the APP parses;
 * the shell only checks the kind against what the app accepts. A native app takes the target as the `target` param of
 * its route (`/calendar?target=day:2026-12-21`); a plugin takes it as the `target` launch param of its entry path.
 * The Viewer itself is drawn by the shell, so the shell parses its one kind: `camera:<deviceId>[@<epochMs>]`.
 * Whatever cannot be landed (app absent, kind refused) opens the app without a target, or the Viewer home: never a crash.
 */
import type { ConnState } from '../connection/recheck-policy.js'
import { cameraRoute } from '../navigation/last-camera.js'
import type { AppCatalog, AppInfo } from './app-catalog.js'
import { TARGET_KIND_SYNTAX } from './accepts-targets.js'
import { isHostedEntry, nativeRouteOf } from './app-catalog.js'
import { VIEWER_HOME_ROUTE } from './native-route.js'
import { pluginEntryPath } from './app-launch-link.js'

export const LANDING_FAMILY = '/landing'
/** The query param of a landing link, and the param a native route receives. */
export const LANDING_TARGET_PARAM = 't'
export const NATIVE_TARGET_PARAM = 'target'

export interface LandingTarget {
  readonly kind: string
  readonly value: string
}

/** `<kind>:<value>`; `null` for anything else (no colon, a bad kind, an empty value). */
export function parseLandingTarget(raw: string): LandingTarget | null {
  const colon = raw.indexOf(':')
  if (colon === -1) return null
  const kind = raw.slice(0, colon)
  const value = raw.slice(colon + 1)
  return TARGET_KIND_SYNTAX.test(kind) && value !== '' ? { kind, value } : null
}

/** The viewer URL of a landing. */
export function landingPath(appId: string, target?: string): string {
  const base = `${LANDING_FAMILY}/${encodeURIComponent(appId)}`
  return target === undefined ? base : `${base}?${LANDING_TARGET_PARAM}=${encodeURIComponent(target)}`
}

/** The kinds the app declares (`acceptsTargets`); no declaration accepts none, for every app kind. */
function acceptedKinds(info: AppInfo): readonly string[] {
  return info.app.acceptsTargets ?? []
}

export type LandingRefusal = 'app-not-found' | 'catalog-unreadable' | 'bad-target' | 'kind-not-accepted' | 'no-targets-declared' | 'not-landable'

export type LandingDecision =
  | { readonly kind: 'wait' }
  /** Open a native route, with the target as a param when the app accepts it. */
  | { readonly kind: 'native'; readonly route: string; readonly refusal?: LandingRefusal }
  /** Open a framed plugin at an entry path, with the target as a launch param when the app accepts it. */
  | { readonly kind: 'plugin'; readonly entryPath: string; readonly refusal?: LandingRefusal }
  /** No app to open: the Viewer home. */
  | { readonly kind: 'home'; readonly refusal: LandingRefusal }

export interface LandingContext {
  readonly connection: ConnState
  /** The bounded wait for the catalog is over. */
  readonly waitedOut: boolean
}

/** `<deviceId>[@<epochMs>]`: the camera page, at that recorded moment when one is given; `null` for anything else. */
function cameraRouteOf(value: string): string | null {
  const match = /^([1-9]\d*)(?:@([1-9]\d*))?$/.exec(value)
  if (match === null) return null
  const deviceId = Number(match[1])
  const atMs = match[2] === undefined ? null : Number(match[2])
  if (!Number.isSafeInteger(deviceId) || (atMs !== null && !Number.isSafeInteger(atMs))) return null
  return atMs === null ? cameraRoute(deviceId) : `${cameraRoute(deviceId)}?at=${atMs}`
}

/** The Viewer's own landing: its camera page, else its home with the reason. */
function viewerDecision(rawTarget: string | null): LandingDecision {
  if (rawTarget === null || rawTarget === '') return { kind: 'native', route: VIEWER_HOME_ROUTE }
  const parsed = parseLandingTarget(rawTarget)
  if (parsed === null) return { kind: 'native', route: VIEWER_HOME_ROUTE, refusal: 'bad-target' }
  if (parsed.kind !== 'camera') return { kind: 'native', route: VIEWER_HOME_ROUTE, refusal: 'kind-not-accepted' }
  const route = cameraRouteOf(parsed.value)
  return route === null ? { kind: 'native', route: VIEWER_HOME_ROUTE, refusal: 'bad-target' } : { kind: 'native', route }
}

function withTarget(route: string, target: string): string {
  return `${route}${route.includes('?') ? '&' : '?'}${NATIVE_TARGET_PARAM}=${encodeURIComponent(target)}`
}

export function landingDecision(catalog: AppCatalog, appId: string, rawTarget: string | null, context: LandingContext): LandingDecision {
  if (catalog.status === 'pending') return context.connection !== 'disconnected' && !context.waitedOut ? { kind: 'wait' } : { kind: 'home', refusal: 'catalog-unreadable' }
  if (catalog.status === 'unknown') return { kind: 'home', refusal: 'catalog-unreadable' }
  const info = catalog.apps.find((candidate) => candidate.app.id === appId)
  if (info === undefined) return { kind: 'home', refusal: 'app-not-found' }
  if (isHostedEntry(info.app.entry)) return viewerDecision(rawTarget)
  const route = nativeRouteOf(info.app.entry)
  const plugin = info.app.entry.kind === 'rn-plugin'
  if (route === null && !plugin) return { kind: 'home', refusal: 'not-landable' }

  let refusal: LandingRefusal | undefined
  let target: string | null = null
  if (rawTarget !== null && rawTarget !== '') {
    const parsed = parseLandingTarget(rawTarget)
    const kinds = acceptedKinds(info)
    if (parsed === null) refusal = 'bad-target'
    else if (kinds.length === 0) refusal = 'no-targets-declared'
    else if (!kinds.includes(parsed.kind)) refusal = 'kind-not-accepted'
    else target = rawTarget
  }
  const refused = refusal === undefined ? {} : { refusal }
  if (route !== null) return { kind: 'native', route: target === null ? route : withTarget(route, target), ...refused }
  return { kind: 'plugin', entryPath: pluginEntryPath(target === null ? {} : { [NATIVE_TARGET_PARAM]: target }), ...refused }
}
