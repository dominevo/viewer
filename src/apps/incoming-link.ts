/**
 * incoming-link — what a link that OPENS the app does to the framed app.
 *
 * The store's framed app wins over the route (`effectiveAppId`), so a notification tap that lands
 * on `/camera/<id>` would stay hidden behind the app the operator used last. A link into the
 * Viewer's own routes clears the frame; drawer navigation never goes through here.
 */
import { isStashableDeepLink } from '../navigation/pending-deep-link.js'
import type { AppId } from './app-launch.js'
import { noteCamerasAsked } from './launch-acts.js'

/** The expo-router path of a system link (a full URL, a custom-scheme URL or a bare path). */
export function incomingLinkPath(raw: string): string {
  if (raw.startsWith('/')) return raw
  const match = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]*)([^?#]*)(\?[^#]*)?/i.exec(raw)
  if (match === null) return raw
  const [, host = '', path = '', query = ''] = match
  const isWeb = raw.startsWith('http')
  return `${isWeb ? '' : `/${host}`}${path}${query}`
}

/** The home a design widget's tap names (`<scheme>://home`, planning#1353): the cameras, the default landing. */
export const WIDGET_HOME_LINK_PATH = '/home'

/**
 * The route a system link opens. A widget's `device/<id>` and `camera/<id>` are already the device and camera routes;
 * only `home` is no route of its own, and opens the cameras. Any other link is unchanged. A link to the cameras is noted:
 * the launch starts there too, and would otherwise move on to the section the person left (planning#1685).
 */
export function systemLinkRoute(raw: string): string {
  const path = incomingLinkPath(raw)
  const route = path === WIDGET_HOME_LINK_PATH ? '/cameras' : raw
  if (route === '/cameras' || path.split('?', 1)[0] === '/cameras') noteCamerasAsked()
  return route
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
