/**
 * admin-frame — how the Admin app is put on screen, as pure rules.
 *
 * The Admin UI is loaded from the base URL the viewer's own endpoint race won
 * (LAN at home, the tunnel away): each origin is its own browser origin, so each
 * gets its own one-time handoff. On the web the viewer is served by the hub at
 * `/viewer/dominevo/`, so the Admin is a same-origin iframe and nothing is
 * handed over; a viewer that is NOT on the hub's origin cannot frame it (the hub
 * answers `frame-ancestors 'self'`) and opens a tab instead.
 */
import type { ShellAppEntry } from './app-catalog.js'

import { sameHubOrigin } from '../connection/hub-origin.js'
import type { CapabilityState } from '../platform/capabilities.js'

/** What the Admin app renders as. */
export type AdminFramePlan =
  /** Native: a WebView signed in by a one-time handoff. */
  | { readonly kind: 'webview-handoff' }
  /** Web, viewer on the hub's origin: a same-origin iframe, session shared. */
  | { readonly kind: 'iframe'; readonly src: string }
  /** Web, viewer elsewhere: the hub refuses to be framed — open a new tab. */
  | { readonly kind: 'new-tab'; readonly href: string }
  /** Web inside the desktop shell: the shell frames the app in a hub-session view over a placeholder. */
  | { readonly kind: 'desktop-view' }

export interface AdminFrameInput {
  readonly os: 'ios' | 'android' | 'web' | 'windows' | 'macos'
  /** The base URL the endpoint race won (no trailing slash needed). */
  readonly baseUrl: string
  /** `window.location.origin` on the web; `null` elsewhere. */
  readonly pageOrigin: string | null
  /** The hub-relative path the app is served at (its entry's `path`). Defaults to the hub root. */
  readonly path?: string
  /** How the app signs in: a one-time handoff (native) or the browser's own session cookie. Defaults to `handoff`. */
  readonly auth?: 'handoff' | 'session-cookie'
  /** `platformCapabilities().appFrame`: on the web, `present` means the desktop shell can frame a foreign-origin app. */
  readonly appFrame?: CapabilityState
}

/** The URL of an embedded app: the base the race won plus the app's own path. */
export function appUrl(baseUrl: string, path: string): string {
  return `${trimBase(baseUrl)}${path.startsWith('/') ? path : `/${path}`}`
}

export function trimBase(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '')
}

export function adminRootUrl(baseUrl: string): string {
  return `${trimBase(baseUrl)}/`
}

/** Where the admin SPA serves an addon page alone, with no sidebar or top bar: `/app/:pagePath`. */
export const ADDON_PAGE_ALONE_MOUNT = '/app'

/** What to frame for an app entry: the hub-relative path and how the frame signs in. */
export interface FrameTarget {
  readonly path: string
  readonly auth: 'handoff' | 'session-cookie'
  /** A handoff lands on the admin root: the page the frame must be sent to once it says `ready`. */
  readonly openAfterHandoff: string | null
  /**
   * A `session-cookie` page is not an admin-SPA route: after the handoff signed the
   * frame in (the landing mirrors the token into the httpOnly cookie) the frame does a
   * FULL PAGE LOAD of this hub-relative path, never a bridge `navigate`.
   */
  readonly loadAfterHandoff: string | null
}

/** The frame an entry is shown in, or `null` for an entry the shell draws itself (`native`). */
export function frameTargetOf(entry: ShellAppEntry): FrameTarget | null {
  if (entry.kind === 'web') return { path: entry.path, auth: entry.auth, openAfterHandoff: null, loadAfterHandoff: entry.auth === 'session-cookie' ? entry.path : null }
  if (entry.kind === 'addon-page') {
    const path = `${ADDON_PAGE_ALONE_MOUNT}/${encodeURIComponent(entry.pageId)}`
    return { path, auth: 'handoff', openAfterHandoff: path, loadAfterHandoff: null }
  }
  return null
}

/** A hub-relative path the shell may be asked to show: one slash first, never a protocol-relative or backslash form. */
function isHubPath(path: string): boolean {
  return path.startsWith('/') && !path.startsWith('//') && !path.includes('\\')
}

/**
 * The hub path the desktop view shows once the handoff landed. The view has no bridge to navigate with,
 * so everything the page must open is decided here: a deep link a search result asked for, else the page
 * the person left, else the entry's own landing, else the entry's path when it is not the admin root (the
 * handoff lands there).
 */
export function desktopLoadAfter(target: FrameTarget, entryPath: string | null, remembered: string | null = null): string | null {
  if (entryPath !== null && isHubPath(entryPath)) return entryPath
  if (remembered !== null && isHubPath(remembered)) return remembered
  const own = target.openAfterHandoff ?? target.loadAfterHandoff ?? (target.path !== '/' ? target.path : null)
  return own !== null && isHubPath(own) ? own : null
}

export function planAdminFrame(input: AdminFrameInput): AdminFramePlan {
  const href = appUrl(input.baseUrl, input.path ?? '/')
  if (input.os !== 'web') {
    // A webview carries no browser session: the handoff signs it in (and mirrors the cookie a
    // `session-cookie` page needs); the frame then loads the entry path (`loadAfterHandoff`).
    return { kind: 'webview-handoff' }
  }
  // The desktop shell's origin is never the hub's: its own view signs in by handoff, like a WebView.
  if (input.appFrame === 'present') return { kind: 'desktop-view' }
  if (input.pageOrigin !== null && sameHubOrigin(input.baseUrl, input.pageOrigin)) {
    return { kind: 'iframe', src: href }
  }
  return { kind: 'new-tab', href }
}

/**
 * The `auth.createBrowserHandoff` landing every `auth: 'handoff'` web app signs
 * in through. The hub knows only `account | admin` (a landing kind, not an app
 * id); the app's own entry path is what the frame then opens.
 */
export const HANDOFF_LANDING = 'admin'

/** What `auth.createBrowserHandoff` is asked for. `next` is a hub-relative path the landing opens itself. */
export interface HandoffRequest {
  readonly destination: typeof HANDOFF_LANDING
  readonly next?: string
}

const NEXT_MAX_LENGTH = 2048
const ENCODED_TRICKS = /%5c|%2e%2e|%2e\.|\.%2e/i

/** The hub's same-origin rule for a handoff `next` (mirror of its shared check): one path, never absolute or protocol-relative. */
export function isSameOriginNext(raw: string): boolean {
  if (raw.length === 0 || raw.length > NEXT_MAX_LENGTH) return false
  if (!raw.startsWith('/') || raw.startsWith('//')) return false
  if (raw.includes('\\') || raw.includes('://') || raw.includes('..') || ENCODED_TRICKS.test(raw)) return false
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return false
  }
  return !(raw === '/login' || raw.startsWith('/login?') || raw.startsWith('/login/'))
}

/**
 * The handoff to mint for a frame. A `session-cookie` web app on a WebView names its page as `next`: the
 * landing signs in and navigates there itself, so the app never swaps the page after `ready`. So does the page
 * the person left (`remembered`): the frame opens on it without showing Home first.
 */
export function handoffRequestFor(planKind: AdminFramePlan['kind'], target: FrameTarget | null, remembered: string | null = null): HandoffRequest {
  const next = remembered ?? target?.loadAfterHandoff ?? null
  if (planKind !== 'webview-handoff' || next === null || !isSameOriginNext(next)) return { destination: HANDOFF_LANDING }
  return { destination: HANDOFF_LANDING, next }
}

/** The hub path a handoff mint must answer with; anything else is not trusted. */
export const HANDOFF_PATH_PREFIX = '/api/auth/browser-handoff?'

/** The hub-relative handoff path, or `null` when the answer is not one. */
export function parseHandoffPath(raw: unknown): string | null {
  if (typeof raw !== 'object' || raw === null) return null
  const path: unknown = Reflect.get(raw, 'path')
  return typeof path === 'string' && path.startsWith(HANDOFF_PATH_PREFIX) ? path : null
}

/** The absolute URL a WebView loads to be signed in: base + the one-time path. */
export function handoffUrl(baseUrl: string, path: string): string {
  return `${trimBase(baseUrl)}${path}`
}

/**
 * Whether to OFFER switching to a faster route: the page was loaded on a remote
 * route and the race now sits on a local one. Never reload under the user — the
 * caller shows a banner and waits for a tap.
 */
export function shouldOfferLocalSwitch(loadedLocal: boolean, nowLocal: boolean, loadedBase: string, nowBase: string): boolean {
  return !loadedLocal && nowLocal && trimBase(loadedBase) !== trimBase(nowBase)
}

/**
 * The script a native frame runs before its page loads, telling the app the
 * viewer is hosting it (the older signal). The `hello` bridge message is the one
 * an app reads to hide the controls the shell already owns (the account, the app
 * switcher); the app keeps drawing its own navigation. Idempotent.
 */
export const EMBEDDED_BY_VIEWER_SCRIPT = 'window.__DOMINEVO_VIEWER_EMBED__ = true; true;'
