/**
 * The app's top-level destinations, and the active-route test — the ONE list.
 *
 * Extracted from `TabsNavigator` so the camera detail (a STACK route pushed above
 * the tabs, with no `<Tabs>` context of its own) can mount the same bottom bar.
 * Two copies of this list would be two answers to "which destination is
 * highlighted". The list is also what the headless tab navigator registers.
 *
 * Pure (no React, no react-native) so the bar and its tests can read it.
 */
import type { Href } from 'expo-router'

import { Video, LayoutGrid, Zap, Settings, Bell, type LucideIcon } from '../lib/icons.js'

export interface NavItem {
  /** expo-router trigger/route name (matches app/(app)/(active-app)/(viewer)/(tabs)/<name>.tsx). */
  readonly name: string
  /** Destination href registered on the hidden TabList. */
  readonly href: Href
  /** i18n key under `nav.*`. */
  readonly key: string
  /** Route segment used for active-state matching (e.g. `/cameras`). */
  readonly segment: string
  readonly icon: LucideIcon
}

export const navItems: readonly NavItem[] = [
  { name: 'cameras', href: '/cameras', key: 'cameras', segment: '/cameras', icon: Video },
  // The Wall (planning#1199): today's grid wall with a picker on top. It replaced the Grids list.
  { name: 'wall', href: '/wall', key: 'wall', segment: '/wall', icon: LayoutGrid },
  // Library — the route stays `/events` so shared deep links keep resolving;
  // only the label moved on (`nav.library`), because the tab holds the events page
  // and the review sections.
  { name: 'events', href: '/events', key: 'library', segment: '/events', icon: Zap },
  // Alerts: which cameras alert this person and for what (planning#1504). Not the Notifications app,
  // which reads what was delivered and holds every rule.
  { name: 'alerts', href: '/alerts' as Href, key: 'alerts', segment: '/alerts', icon: Bell },
  // Settings is a bar entry at every width: the viewer's own settings (the shell's
  // general settings are the rail's / the avatar sheet's).
  { name: 'settings', href: '/settings', key: 'settings', segment: '/settings', icon: Settings },
] as const

/**
 * Notifications is a standalone app with no bar entry and no bell. The route stays
 * registered on the hidden TabList so the app's launch and deep links resolve, but it
 * is not a bottom-bar item. planning#883, planning#964.
 */
export const notificationsItem: NavItem = {
  name: 'notifications',
  href: '/notifications' as Href,
  key: 'notifications',
  segment: '/notifications',
  icon: Bell,
}

/**
 * `/grids` — the retired Grids list. The route stays registered, hidden, so an old link or a stale
 * notification lands on the Wall (its screen redirects) instead of a 404.
 */
export const legacyGridsItem: NavItem = {
  name: 'grids',
  href: '/grids' as Href,
  key: 'grids',
  segment: '/grids',
  icon: LayoutGrid,
}

/** Every route the tab navigator registers: the bar's items plus the hidden ones. */
export const routeItems: readonly NavItem[] = [...navItems, notificationsItem, legacyGridsItem]

/** Active when the current path is exactly the segment or nested under it. */
export function isItemActive(pathname: string, segment: string): boolean {
  return pathname === segment || pathname.startsWith(`${segment}/`)
}

/**
 * The destination a DETAIL route belongs to.
 *
 * `/camera/102` is not any tab's segment, but it was opened from the cameras
 * list and that is the bar entry an operator expects lit while looking at it.
 * Without this the bar on the camera detail highlights nothing, which reads as
 * "you are nowhere".
 */
const DETAIL_HOME: Readonly<Record<string, string>> = Object.freeze({
  '/camera': '/cameras',
  '/grid': '/wall',
})

/**
 * What pressing a nav entry should DO from where we are.
 *
 * The bar used to answer this with one line — `if (isActive) return` — and that
 * line is why pressing "Cameras" while looking at a camera did nothing at all.
 * A detail route LIGHTS its parent entry (see {@link DETAIL_HOME}, which is
 * correct: "you are nowhere" is worse), so `isActive` was true on
 * `/camera/101` and the press was swallowed.
 *
 * The two cases are different questions:
 *   - already AT the entry's own route → nothing to do;
 *   - at a DETAIL above it → go back to the list, which is what every operator
 *     means by pressing the tab they are already lit on.
 */
export function navPressAction(pathname: string, segment: string): 'noop' | 'navigate' {
  return isItemActive(pathname, segment) ? 'noop' : 'navigate'
}

/** Which bar entry a pathname lights up — tab segment, or its detail parent. */
export function activeNavSegment(pathname: string): string | null {
  for (const item of navItems) {
    if (isItemActive(pathname, item.segment)) return item.segment
  }
  for (const [prefix, segment] of Object.entries(DETAIL_HOME)) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) return segment
  }
  return null
}

/** The pages above the bar a person comes back to: one camera, one saved grid. */
const VIEWER_DETAIL = /^\/(?:camera\/\d+|grid\/(?!adhoc$)[^/]+)$/

/** The page above the bar this pathname is, or `null` for anything that is not a place to come back to (an editor, a grid made on the spot). */
export function viewerDetailAt(pathname: string): string | null {
  const bare = pathname.split(/[?#]/, 1)[0]?.replace(/(.)\/+$/, '$1') ?? ''
  return VIEWER_DETAIL.test(bare) ? bare : null
}
