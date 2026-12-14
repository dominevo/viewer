/**
 * shell-status — what the shell says about the hub it is on, pure (planning#1223).
 *
 * The app tile carries ONE route dot and the sheet one status line; both read this model so they never
 * disagree. Precedence: a connection that is not up outranks the route (a route channel keeps its last value
 * while the link is down, so "LAN" there would be a stale claim), then a LAN or loopback route is `success`,
 * a public one `warning`, and a route nothing could name stays `hollow`.
 */
import type { ConnState } from '../connection/recheck-policy.js'
import { isLocalRouteChannel, type RouteChannel } from '../connection/route-channel.js'
import type { NotificationsRowState } from '../notifications/notifications-row.js'

/** `neutral` = offline, `pulsing` = connecting, `hollow` = connected over a route nobody could name. */
export type ShellTone = 'neutral' | 'pulsing' | 'success' | 'warning' | 'hollow'

export interface ShellStatusInput {
  readonly connection: ConnState
  /** The live route's channel; `null` while no live hub address is known. */
  readonly channel: RouteChannel | null
  /** The notification row's state for the active hub; `null` where notifications cannot work. */
  readonly notifications: NotificationsRowState | null
}

export interface ShellStatus {
  readonly tone: ShellTone
  /** This phone is registered for push at the active hub. */
  readonly notificationsOn: boolean
  /** i18n keys, in reading order; the sheet translates and joins them with " · ". */
  readonly statusLine: readonly string[]
}

export const SHELL_STATUS_KEYS = {
  connected: 'v2.apps.statusConnected',
  connecting: 'v2.apps.statusConnecting',
  offline: 'v2.apps.statusOffline',
  local: 'v2.apps.routeLocal',
  remote: 'v2.apps.routeRemote',
  notificationsOn: 'v2.apps.statusNotificationsOn',
} as const

function routeTone(channel: RouteChannel | null): ShellTone {
  if (channel === null || channel === 'unknown') return 'hollow'
  return isLocalRouteChannel(channel) ? 'success' : 'warning'
}

export function shellStatus({ connection, channel, notifications }: ShellStatusInput): ShellStatus {
  const notificationsOn = notifications === 'on'
  const tail = notificationsOn ? [SHELL_STATUS_KEYS.notificationsOn] : []
  if (connection === 'disconnected') return { tone: 'neutral', notificationsOn, statusLine: [SHELL_STATUS_KEYS.offline, ...tail] }
  if (connection === 'connecting') return { tone: 'pulsing', notificationsOn, statusLine: [SHELL_STATUS_KEYS.connecting, ...tail] }
  const tone = routeTone(channel)
  const route = tone === 'success' ? [SHELL_STATUS_KEYS.local] : tone === 'warning' ? [SHELL_STATUS_KEYS.remote] : []
  return { tone, notificationsOn, statusLine: [SHELL_STATUS_KEYS.connected, ...route, ...tail] }
}
