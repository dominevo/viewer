/**
 * use-shell-status — the shell's status for the hub it is on (planning#1223): connection state, the shared route
 * channel and this phone's notification registration, folded by `shellStatus`. The tile's route dot and bell and the
 * sheet's status line read it, so they cannot disagree.
 */
import { useMemo } from 'react'

import { useConnection } from '../connection/ConnectionProvider.js'
import { useLiveHubUrl } from '../connection/use-live-hub-url.js'
import { useRouteChannel } from '../connection/use-route-channel.js'
import { useNotificationsRowState } from '../notifications/use-notifications-row-state.js'
import { shellStatus, type ShellStatus } from './shell-status.js'

export function useShellStatus(): ShellStatus {
  const { state } = useConnection()
  const liveBase = useLiveHubUrl()
  const channel = useRouteChannel()
  const notifications = useNotificationsRowState()
  return useMemo(
    () => shellStatus({ connection: state, channel: liveBase === null ? null : channel, notifications }),
    [state, liveBase, channel, notifications],
  )
}
