/**
 * incoming-link — what a link that OPENS the app does to the framed app.
 *
 * The store's framed app wins over the route (`effectiveAppId`), so a notification tap that lands
 * on `/camera/<id>` would stay hidden behind the app the operator used last. A link into the
 * Viewer's own routes clears the frame; drawer navigation never goes through here.
 */
import { isStashableDeepLink } from '../navigation/pending-deep-link.js'
import type { AppId } from './app-launch.js'

/** The expo-router path of a system link (a full URL, a custom-scheme URL or a bare path). */
export function incomingLinkPath(raw: string): string {
  if (raw.startsWith('/')) return raw
  const match = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]*)([^?#]*)(\?[^#]*)?/i.exec(raw)
  if (match === null) return raw
  const [, host = '', path = '', query = ''] = match
  const isWeb = raw.startsWith('http')
  return `${isWeb ? '' : `/${host}`}${path}${query}`
}

export interface IncomingLinkInput {
  readonly storeAppId: AppId
  readonly path: string
}

/** Whether the link targets one of the Viewer's own routes. */
export function opensViewerRoute(path: string): boolean {
  return isStashableDeepLink(path)
}

/** The framed app that stays after the link: `null` when it targets a Viewer route, else unchanged. */
export function framedAppAfterIncomingLink({ storeAppId, path }: IncomingLinkInput): AppId {
  return opensViewerRoute(path) ? null : storeAppId
}
