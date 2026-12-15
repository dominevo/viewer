/**
 * Hands the connected hub's client to the push registration runtime, which is not a React tree.
 * Renders nothing; mounted once inside `ConnectionProvider`.
 */
import { useEffect, useRef } from 'react'
import { useServer } from '../../app/ServerProvider.js'
import { useConnection } from '../../connection/ConnectionProvider.js'
import { isCapClient } from '../../data/cap-query.js'
import { useActiveServerId } from '../../store/server-scope.js'
import { bindPushHubClient, bindPushHubHttp } from './runtime.js'
import { useForegroundRegistration } from './use-foreground-registration.js'

export function PushHubClientBridge(): null {
  const { controller } = useConnection()
  const serverId = useActiveServerId()
  const { server, token } = useServer()
  // The live token is renewed in place: read it at call time, never re-bind on a renewal.
  const tokenRef = useRef(token)
  tokenRef.current = token
  const serverUrl = server?.serverUrl ?? null
  useEffect(() => {
    bindPushHubHttp(() => {
      const url = controller.getSystem()?.serverUrl ?? serverUrl
      return url === null || tokenRef.current === null ? null : { serverUrl: url, token: tokenRef.current }
    })
    return () => bindPushHubHttp(null)
  }, [controller, serverUrl])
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
  return null
}
