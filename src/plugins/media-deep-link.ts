/**
 * media-deep-link — a `/media/...` link opens the Media app. While the hub still declares Media as a
 * native route of the viewer the route renders itself; once the catalog's media entry is an
 * `rn-plugin` the link opens the plugin app on the mapped sub-path instead. Pure rules; the gate
 * (`MediaPluginGate.tsx`) executes the answer.
 */
import type { AppCatalog } from '../apps/app-catalog.js'

/** The hub app id of the Media app. */
export const MEDIA_APP_ID = 'media'

/**
 * The path inside the plugin for a viewer media path: `/media` → `/`, `/media/series` → `/series`,
 * `/media/movie/<id>` → `/movie/<id>`, `/media/series/<id>` (+ `season`) → `/series/<id>?season=N`,
 * `/media/play/<id>`, `/media/search`, `/media/settings`, `/media/movies`. Anything else opens the root.
 */
export function mediaPluginPath(pathname: string, season?: string | null): string {
  const bare = (pathname.split('?')[0] ?? pathname).replace(/\/+$/, '')
  if (bare !== '/media' && !bare.startsWith('/media/')) return '/'
  const parts = bare.slice('/media'.length).split('/').filter((p) => p !== '')
  const [head, id, ...rest] = parts
  if (head === undefined) return '/'
  if (rest.length === 0) {
    if (id === undefined && (head === 'series' || head === 'movies' || head === 'search' || head === 'settings')) return `/${head}`
    if (id !== undefined && (head === 'movie' || head === 'play')) return `/${head}/${id}`
    if (id !== undefined && head === 'series') {
      const n = season === undefined || season === null ? null : /^\d+$/.test(season) ? season : null
      return n === null ? `/series/${id}` : `/series/${id}?season=${n}`
    }
  }
  return '/'
}

export type MediaDeepLinkDecision =
  | { readonly kind: 'wait' }
  | { readonly kind: 'native' }
  | { readonly kind: 'plugin'; readonly appId: string; readonly initialPath: string }

export interface MediaDeepLinkContext {
  /** The hub connection is up: a pending catalog is then about to answer, otherwise it never will. */
  readonly connected: boolean
  /** The bounded wait for that answer is over. */
  readonly waitedOut: boolean
}

/**
 * What a media link does: wait for the catalog, render the native route, or open the plugin. A
 * catalog that is not coming (offline, or still silent after the bounded wait) renders the native
 * route as it always did: a link must never land on a blank page with nothing to tap.
 */
export function mediaDeepLinkDecision(catalog: AppCatalog, pathname: string, season: string | null | undefined, context: MediaDeepLinkContext): MediaDeepLinkDecision {
  if (catalog.status === 'pending') return context.connected && !context.waitedOut ? { kind: 'wait' } : { kind: 'native' }
  if (catalog.status === 'unknown') return { kind: 'native' }
  const media = catalog.apps.find((info) => info.app.id === MEDIA_APP_ID)
  if (media === undefined || media.app.entry.kind !== 'rn-plugin') return { kind: 'native' }
  return { kind: 'plugin', appId: media.app.id, initialPath: mediaPluginPath(pathname, season) }
}
