/**
 * Which top bar a route wears — ONE pure map, so "does this screen have a bar"
 * is answered in one place and pinned by a spec instead of by each screen.
 *
 *   - `home`  the list pages (Cameras, Library, the Wall, Alerts, Notifications, Settings
 *             root): avatar · title · bell · Activity on a phone (48 px), the
 *             56 px top bar (title · bell · Activity) beside the shell rail.
 *   - `inner` a detail page that is read or edited (a settings sub-page, a rule,
 *             a device): the shell frame's inner top bar — ‹ Back · title · actions
 *             (`shell/ShellTopBar.tsx`) — which the page fills through `ScreenHeader`
 *             (it declares, the frame draws). No ☰, no avatar, no bell.
 *   - `none`  a picture (the live camera, a grid wall) or anything not listed:
 *             full height, with its own overlay controls. An unknown route is
 *             `none` on purpose — a new screen never grows a bar by accident.
 *
 * Pure (no React, no expo-router) so the specs read it directly.
 */

export type BarKind = 'home' | 'inner' | 'none'

/** The tab routes, exactly (`/settings` is the root; `/settings/…` is inner). */
const HOME_ROUTES: readonly string[] = ['/', '/cameras', '/events', '/wall', '/grids', '/alerts', '/notifications', '/settings']

/** Stacked detail routes that read or edit something, matched by prefix. */
const INNER_PREFIXES: readonly string[] = [
  '/settings/',
  '/alerts/',
  '/account',
  '/general-settings',
  '/notifications/',
  '/rule/',
  '/timelapse-rule/',
  '/summary-rule/',
  '/device/',
  '/retrain/',
  '/remote/',
  '/artifacts',
  '/exports',
]

function cleanPath(pathname: string): string {
  const bare = pathname.split('?')[0] ?? pathname
  return bare.length > 1 && bare.endsWith('/') ? bare.slice(0, -1) : bare
}

export function barKindForPath(pathname: string): BarKind {
  const path = cleanPath(pathname)
  if (HOME_ROUTES.includes(path)) return 'home'
  // A grid wall is a picture; its editor is a form.
  if (path === '/grid/adhoc') return 'none'
  if (/^\/grid\/[^/]+\/edit$/.test(path)) return 'inner'
  if (INNER_PREFIXES.some((prefix) => path === prefix.replace(/\/$/, '') || path.startsWith(prefix))) return 'inner'
  return 'none'
}

/** The alerts of one camera: a page of the Alerts entry, whose bottom bar is the one of the list it opens from. */
const ALERTS_PAGES = '/alerts/'

/**
 * Whether the bottom bar carries the Activity button: where no top bar has it, except on a camera's
 * alerts, whose bar must not move from the one of the Alerts list.
 */
export function bottomBarCarriesActivity(pathname: string): boolean {
  return barKindForPath(pathname) !== 'home' && !cleanPath(pathname).startsWith(ALERTS_PAGES)
}

/** The home bar's two shapes: the phone's 52 px bar (a 44 pt hit plus 4 above and below) (it carries the avatar), the wide window's 56 px bar beside the shell rail. */
export type HomeBarVariant = 'phone' | 'wide'

export const PHONE_BAR_HEIGHT = 52
export const WIDE_BAR_HEIGHT = 56

/** Beside the shell rail the bar is the wide one; with no rail it is the phone's bar, avatar included. */
export function homeBarVariant({ railShown }: { readonly railShown: boolean }): HomeBarVariant {
  return railShown ? 'wide' : 'phone'
}

export function homeBarHeight(variant: HomeBarVariant): number {
  return variant === 'wide' ? WIDE_BAR_HEIGHT : PHONE_BAR_HEIGHT
}
