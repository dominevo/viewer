/**
 * What a tap on a notification does inside the app (planning#957).
 *
 * The destination comes from the native side: the extension or the delegate
 * stored a pending intent (`consumePendingIntent`), and a plain tap also
 * carries the URL in the notification data. A URL that belongs to this app —
 * its universal-link host or its URL scheme — goes through `applyIncomingLink`
 * and the router, so it lands exactly where a system link would. Any other
 * URL is handed to the system, never routed in-app: a notification payload
 * is not a place an arbitrary address may steer the app from.
 *
 * Everything native is reached through `loadNotifications` and a lazy import
 * of the push kit, so a binary without them (an OTA reaches those) does
 * nothing and never throws.
 */
import { log } from '../lib/logger.js'
import { incomingLinkPath } from '../apps/incoming-link.js'
import { HUB_PARAM } from '../connection/hub-link.js'
import { noteLiveOpenFromPath } from '../live/live-open-intent.js'
import { parseHubOrigin } from '../connection/hub-origin.js'
import { loadNotifications } from './native-support.js'

/** The app's own universal-link host (`app.config.ts` `LINK_HOST`). */
export const OWN_LINK_HOSTS: readonly string[] = ['viewer.dominevo.app']
/** The app's own URL schemes (`config-shared.js`: production and the `.dev` variant). */
export const OWN_SCHEMES: readonly string[] = ['dominevo', 'dominevo.dev']

/**
 * Route families a notification-originated link may open: the ones the hub mints
 * (`viewer-link-url.ts`: camera, events, notifications) plus read-only media and grids, and the shell's
 * landing (`/landing/<app>?t=<kind>:<value>`, what a sealed `open` becomes): the shell resolves it against
 * the hub's own app list and opens the app without a target when it cannot land it. A payload
 * must never reach pairing, add-server, enrolment, sign-in, account or settings.
 */
export const NOTIFICATION_ROUTE_FAMILIES: readonly string[] = [
  '/camera',
  '/events',
  '/notifications',
  '/media',
  '/grid',
  '/grids',
  '/wall',
  '/landing',
]

/** Whether an origin is a hub this app already has saved. */
export type KnownHub = (origin: string) => boolean

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '))
  } catch {
    return text
  }
}

/** A path is traversal-shaped when it can climb, or smuggle a separator, after decoding. */
function hasTraversal(pathname: string): boolean {
  return /\.\.|%2e|%2f|%5c|\\/i.test(pathname)
}

/**
 * The query with the `hub` parameter handled: it OFFERS a hub, so it survives only when it names
 * a hub already saved in the app (the app then asks "Switch?"). A hub that is not saved is
 * dropped, so a payload can never reach the "Add this hub?" login. The key is decoded first
 * (`%68ub=` is `hub=`).
 */
function sanitizedQuery(query: string, isKnownHub: KnownHub): string {
  const kept: string[] = []
  for (const pair of query.split('&')) {
    if (pair === '') continue
    const eq = pair.indexOf('=')
    const key = safeDecode(eq === -1 ? pair : pair.slice(0, eq)).toLowerCase()
    if (key !== HUB_PARAM) {
      kept.push(pair)
      continue
    }
    const origin = parseHubOrigin(safeDecode(eq === -1 ? '' : pair.slice(eq + 1)))
    if (origin !== null && isKnownHub(origin)) kept.push(pair)
  }
  return kept.join('&')
}

/**
 * `^/[^/]`, a whole-segment allow-listed family and no traversal; the result is the
 * path with its query sanitized, or null when the link is refused.
 */
export function allowedNotificationPath(path: string, isKnownHub: KnownHub = () => false): string | null {
  if (!/^\/[^/]/.test(path)) return null
  const queryAt = path.indexOf('?')
  const pathname = (queryAt === -1 ? path : path.slice(0, queryAt)).split('#', 1)[0] ?? ''
  if (hasTraversal(pathname)) return null
  if (!NOTIFICATION_ROUTE_FAMILIES.some((family) => pathname === family || pathname.startsWith(`${family}/`))) {
    return null
  }
  if (queryAt === -1) return pathname
  const query = sanitizedQuery(path.slice(queryAt + 1).split('#', 1)[0] ?? '', isKnownHub)
  return query === '' ? pathname : `${pathname}?${query}`
}

export type LinkDecision =
  | { readonly kind: 'in-app'; readonly path: string }
  | { readonly kind: 'external'; readonly url: string }
  | { readonly kind: 'ignore' }

/** Own domain or own scheme: in-app. Anything else that is http(s) or mailto-like: external. Garbage: ignore. */
export function classifyNotificationUrl(raw: string, isKnownHub: KnownHub = () => false): LinkDecision {
  const text = raw.trim()
  const match = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)/i.exec(text)
  if (match === null) return { kind: 'ignore' }
  const scheme = (match[1] ?? '').toLowerCase()
  const host = (match[2] ?? '').toLowerCase().replace(/:\d+$/, '')
  const own = (scheme === 'https' && OWN_LINK_HOSTS.includes(host)) || OWN_SCHEMES.includes(scheme)
  if (own) {
    const path = allowedNotificationPath(incomingLinkPath(text), isKnownHub)
    return path === null ? { kind: 'ignore' } : { kind: 'in-app', path }
  }
  if (scheme === 'https' || scheme === 'http') return { kind: 'external', url: text }
  return { kind: 'ignore' }
}

export interface RoutingDeps {
  applyIncomingLink(path: string): void
  navigate(path: string): void
  openExternal(url: string): void
  /** Whether a hub origin is already saved; absent means none is. */
  isKnownHub?(origin: string): boolean
}

export function routeNotificationUrl(raw: string, deps: RoutingDeps): LinkDecision {
  const decision = classifyNotificationUrl(raw, deps.isKnownHub?.bind(deps))
  if (decision.kind === 'in-app') {
    noteLiveOpenFromPath(decision.path, 'notification')
    deps.applyIncomingLink(decision.path)
    deps.navigate(decision.path)
  } else if (decision.kind === 'external') {
    deps.openExternal(decision.url)
  }
  return decision
}

/** Minimal shape of a response; the listener only reads these fields. */
interface ResponseLike {
  readonly actionIdentifier: string
  readonly notification: {
    readonly date: number
    readonly request: { readonly identifier: string; readonly content: { readonly data?: Record<string, unknown> } }
  }
}

const TAP_URL_KEY = 'pushKitTapURL'

/**
 * The intent is consumed either way; it is returned only for the notification that wrote it.
 * One that belongs to another notification (or to none) is stale: discarded, never applied.
 */
async function nativeIntentUrl(requestIdentifier: string | null): Promise<string | null> {
  try {
    const kit = await import('dominevo-push-kit')
    const intent = await kit.consumePendingIntent()
    if (intent === null || intent.requestIdentifier === undefined || intent.requestIdentifier !== requestIdentifier) {
      return null
    }
    return intent.url ?? null
  } catch (e) {
    log.warn('notifications', 'pending intent read failed', { error: e instanceof Error ? e.message : String(e) })
    return null
  }
}

function responseKey(response: ResponseLike): string {
  return `${response.notification.request.identifier}|${response.actionIdentifier}|${response.notification.date}`
}

/**
 * Listens for taps while running and reads what launched the app on a cold
 * start. A response is routed once even when it reaches both paths.
 */
export function installNotificationResponseRouting(deps: RoutingDeps): () => void {
  let disposed = false
  let unsubscribe: (() => void) | null = null
  const handled = new Set<string>()
  const route = async (response: ResponseLike | null, defaultActionId: string): Promise<void> => {
    if (response !== null) {
      const key = responseKey(response)
      if (handled.has(key)) return
      handled.add(key)
    }
    // The URL in the data belongs to a plain tap. A button (a silenced call, say) must not
    // fall back to it: only the intent a button stored may route.
    const fromData =
      response?.actionIdentifier === defaultActionId ? response.notification.request.content.data?.[TAP_URL_KEY] : undefined
    // The intent is read even when the data carries a URL: it must be consumed, or it would fire at the next launch.
    const fromIntent = await nativeIntentUrl(response?.notification.request.identifier ?? null)
    const url = fromIntent ?? (typeof fromData === 'string' ? fromData : null)
    if (url !== null) routeNotificationUrl(url, deps)
  }
  void loadNotifications()
    .then(async (notifications) => {
      if (notifications === null) return
      if (disposed) return
      const defaultId = notifications.DEFAULT_ACTION_IDENTIFIER
      const subscription = notifications.addNotificationResponseReceivedListener((response) => void route(response, defaultId))
      unsubscribe = () => subscription.remove()
      await route(notifications.getLastNotificationResponse(), defaultId)
    })
    .catch((e: unknown) => {
      log.error('notifications', 'response routing install failed', {
        error: e instanceof Error ? e.message : String(e),
      })
    })
  return () => {
    disposed = true
    unsubscribe?.()
  }
}