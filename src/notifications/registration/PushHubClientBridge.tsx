/**
 * Hands the connected hub's client to the push registration runtime, which is not a React tree.
 * Renders nothing; mounted once inside `ConnectionProvider`.
 */
import { useEffect } from 'react'
import { useConnection } from '../../connection/ConnectionProvider.js'
import { isCapClient } from '../../data/cap-query.js'
import { useActiveServerId } from '../../store/server-scope.js'
import { bindPushHubClient } from './runtime.js'
import { useCallPushRefresh } from './use-call-push-refresh.js'
import { useForegroundRegistration } from './use-foreground-registration.js'

export function PushHubClientBridge(): null {
  const { controller } = useConnection()
  const serverId = useActiveServerId()
  useEffect(() => {
    bindPushHubClient(() => {
      const system = controller.getSystem()
      const client = system === null ? null : system.trpcClient
      return isCapClient(client) ? client : null
    }, serverId)
    return () => bindPushHubClient(null)
  }, [controller, serverId])
  // AFTER the bind effects (effects run in order): a pass never sees an unbound hub.
  // Once per foreground, so a native upgrade reaches the hub without a visit to Settings.
  useForegroundRegistration()
  useCallPushRefresh()
  return null
}
