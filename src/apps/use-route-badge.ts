/**
 * use-route-badge — how the app reaches the hub right now: `true` on the local network, `false`
 * remotely, `null` while no live hub address is known (no badge rather than a wrong one). Shell
 * information, so the sheet reads it for every app; the same channel the framed host switches on.
 */
import { isLocalRouteChannel } from '../connection/route-channel.js'
import { useLiveHubUrl } from '../connection/use-live-hub-url.js'
import { useRouteChannel } from '../connection/use-route-channel.js'

export function useRouteBadge(): boolean | null {
  const liveBase = useLiveHubUrl()
  const channel = useRouteChannel()
  return liveBase === null ? null : isLocalRouteChannel(channel)
}
