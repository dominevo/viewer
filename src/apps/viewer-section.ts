/**
 * viewer-section — which entry of the bottom bar the Viewer opens on (planning#1685), as pure rules.
 *
 * Only the section is ever remembered: a detail route or a player never is. The launch asks once, from the front door
 * (as `launchRestoreRoute`): a link, a notification or a tap has already moved the route, and wins. "Reopen the last
 * camera" (`navigation/last-camera.ts`) wins too.
 */
import { navItems } from '../navigation/nav-items.js'
import { pathnameOf } from './place-model.js'
import { VIEWER_HOME_ROUTE } from './native-route.js'

/** The bar entry this pathname IS, or `null` for a page above or beside the bar. */
export function viewerSectionAt(pathname: string): string | null {
  return navItems.find((item) => item.segment === pathnameOf(pathname).replace(/(.)\/+$/, '$1'))?.segment ?? null
}

/** Where the Viewer opens for a stored section: the cameras when the bar has it no more. */
export function viewerHome(stored: string | null): string {
  return stored === null ? VIEWER_HOME_ROUTE : (viewerSectionAt(stored) ?? VIEWER_HOME_ROUTE)
}

/** Whether nothing has moved the session from where it starts. */
export function isFrontDoor(pathname: string): boolean {
  return pathname === '' || pathname === '/' || viewerSectionAt(pathname) === VIEWER_HOME_ROUTE
}

export interface LaunchSectionInput {
  readonly pathname: string
  /** The person touched the page, or a link asked for one (`launch-acts.ts`): nobody is moved from where they are. */
  readonly taken: boolean
  /** The stored places are read. */
  readonly ready: boolean
  /** It is known that no app with a route of its own opens in this launch. */
  readonly noNativeApp: boolean
  /** An app covers the Viewer: nothing moves underneath it. */
  readonly covered: boolean
  /** What "reopen the last camera" decided. */
  readonly lastCamera: 'pending' | 'reopened' | 'none'
  /** `viewerHome` of what is stored, read only when it is needed. */
  readonly home: () => string
}

export type LaunchSection = { readonly kind: 'wait' } | { readonly kind: 'stay' } | { readonly kind: 'open'; readonly route: string }

export function launchSection({ pathname, taken, ready, noNativeApp, covered, lastCamera, home }: LaunchSectionInput): LaunchSection {
  if (!isFrontDoor(pathname) || taken || lastCamera === 'reopened') return { kind: 'stay' }
  if (!ready || !noNativeApp || covered || lastCamera === 'pending') return { kind: 'wait' }
  const route = home()
  return route === VIEWER_HOME_ROUTE ? { kind: 'stay' } : { kind: 'open', route }
}
