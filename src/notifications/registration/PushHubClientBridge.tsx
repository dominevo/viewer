/**
 * Hands the connected hub's client to the push registration runtime, which is not a React tree.
 * Renders nothing; mounted once inside `ConnectionProvider`.
 */
import { useEffect } from 'react'
import { useConnection } from '../../connection/ConnectionProvider.js'
import { isCapClient } from '../../data/cap-query.js'
import { useActiveServerId } from '../../store/server-scope.js'
import { bindPushHubClient } from './runtime.js'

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
  return null
}
