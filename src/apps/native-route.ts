/**
 * native-route — apps that live at a route of the viewer itself (the media library at `/media`),
 * as pure rules. The route is the ONE source of truth for "this app is on screen": the store's
 * `active.appId` only ever holds a FRAMED app or `null`, so the back gesture, a deep link and a
 * drawer tap cannot disagree about which app is open.
 */
import { findApp, hostedAppOf, nativeRouteOf, type AppCatalog, type AppInfo } from './app-catalog.js'
import type { AppId } from './app-launch.js'
import { viewerDetailAt } from '../navigation/nav-items.js'
import { ACCOUNT_PATH, CALL_PATH, GENERAL_SETTINGS_PATH } from './shell-model.js'

/**
 * A page of the shell (General settings, a server's Settings page, Account, the answered call): a screen of the shell stack, pushed over
 * whichever app is active. It never changes which app is open, and a framed app stays mounted and drawn underneath until
 * the page closes.
 */
export function isShellScreenPath(pathname: string): boolean {
  return isOnRoute(pathname, GENERAL_SETTINGS_PATH) || isOnRoute(pathname, ACCOUNT_PATH) || isOnRoute(pathname, CALL_PATH)
}

/** The cameras tabs: where the Viewer app opens. */
export const VIEWER_HOME_ROUTE = '/cameras'

function pathOnly(route: string): string {
  const bare = route.split(/[?#]/, 1)[0] ?? route
  return bare.length > 1 ? bare.replace(/\/+$/, '') : bare
}

/** Whether `pathname` is `route` or sits under it. */
export function isOnRoute(pathname: string, route: string): boolean {
  const base = pathOnly(route)
  const here = pathOnly(pathname)
  return here === base || here.startsWith(`${base}/`)
}

/** The native-route app the current pathname belongs to; the longest route wins. */
export function nativeAppAt(catalog: AppCatalog, pathname: string): AppInfo | null {
  if (catalog.status !== 'answered') return null
  let best: AppInfo | null = null
  let bestLength = -1
  for (const info of catalog.apps) {
    const route = nativeRouteOf(info.app.entry)
    if (route === null || !isOnRoute(pathname, route)) continue
    const length = pathOnly(route).length
    if (length > bestLength) {
      best = info
      bestLength = length
    }
  }
  return best
}

/** The app on screen: a framed app covers everything; else the native app the route is in; else the Viewer. */
export function effectiveAppId(catalog: AppCatalog, storeAppId: AppId, pathname: string): AppId {
  return storeAppId ?? nativeAppAt(catalog, pathname)?.app.id ?? null
}

export interface GoAppPlan {
  /** What the store's `active.appId` becomes (a framed app, or `null`). */
  readonly appId: AppId
  /** The route move, if any. `navigate` reuses an existing screen instead of stacking a duplicate; `dismissTo` pops back to one. */
  readonly move: { readonly kind: 'navigate' | 'replace' | 'dismissTo'; readonly route: string } | null
}

export interface GoAppInput {
  readonly catalog: AppCatalog
  readonly target: string
  readonly storeAppId: AppId
  readonly pathname: string
  /** A page of the Viewer the framed app opened is on screen (`use-viewer-visit.ts`). */
  readonly visited?: boolean
  /** The page the Viewer was left on (`viewer-section.ts`). */
  readonly home: string
}

/**
 * What a tap on an app in the drawer does. `null` is "already there".
 * A native app: show its route, clear any framed app. A framed app: frame it, and pop off any
 * native route so it does not stay underneath. The Viewer: clear the frame, leave a native route, and be on its last page.
 */
export function planGoApp({ catalog, target, storeAppId, pathname, visited = false, home }: GoAppInput): GoAppPlan | null {
  const info = findApp(catalog, target)
  if (info === null) return null
  // A shell page (General settings, Account) is not the Viewer's home either: a tap on the Viewer leaves it.
  const onNative = nativeAppAt(catalog, pathname) !== null || isShellScreenPath(pathname)
  const route = nativeRouteOf(info.app.entry)
  if (route !== null) {
    if (storeAppId === null && isOnRoute(pathname, route)) return null
    // Over a camera or a grid it takes the page's place: left under the app, that would go on playing.
    return { appId: null, move: isOnRoute(pathname, route) ? null : { kind: viewerDetailAt(pathname) === null ? 'navigate' : 'replace', route } }
  }
  if (hostedAppOf(catalog)?.app.id === target) {
    if (storeAppId === null && !onNative) return null
    // Under a framed app that replaced a native route, or opened at launch, the tabs still are at their start.
    const atStart = pathOnly(pathname) === VIEWER_HOME_ROUTE && home !== VIEWER_HOME_ROUTE
    if (!onNative && !atStart) return { appId: null, move: null }
    if (viewerDetailAt(home) === null) return { appId: null, move: { kind: 'replace', route: home } }
    // A camera or a grid: gone back to when it is still under the app (never two players of one camera), else put over the tabs.
    return { appId: null, move: { kind: onNative ? 'dismissTo' : 'navigate', route: home } }
  }
  // Over a Viewer page the app opened, its own tile pops back to where it was opened from.
  if (storeAppId === target && visited) return { appId: target, move: { kind: 'dismissTo', route: VIEWER_HOME_ROUTE } }
  // Over a shell page the framed app's own tile closes the page and reveals the app (planning#1267).
  if (storeAppId === target) return isShellScreenPath(pathname) ? { appId: target, move: { kind: 'replace', route: VIEWER_HOME_ROUTE } } : null
  return { appId: target, move: onNative ? { kind: 'replace', route: VIEWER_HOME_ROUTE } : null }
}

export interface RestoreInput {
  readonly catalog: AppCatalog
  /** The app the launch (or a server switch) wants. */
  readonly wanted: AppId
  readonly pathname: string
  /** Where the session started; a route the user moved to since is never overridden. */
  readonly initialPathname: string
}

/**
 * The route to open once for a wanted native app: only from an ANSWERED list, only while the
 * user is still where the session started and that is the Viewer's front door (never a deeper
 * route they already reached).
 */
export function launchRestoreRoute({ catalog, wanted, pathname, initialPathname }: RestoreInput): string | null {
  if (wanted === null || catalog.status !== 'answered') return null
  const info = findApp(catalog, wanted)
  const route = info === null ? null : nativeRouteOf(info.app.entry)
  if (route === null) return null
  if (pathOnly(pathname) !== pathOnly(initialPathname)) return null
  if (isOnRoute(pathname, route)) return null
  return pathOnly(pathname) === '/' || isOnRoute(pathname, VIEWER_HOME_ROUTE) ? route : null
}
