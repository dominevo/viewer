import { useEffect } from 'react'
import { useServer } from './ServerProvider.js'
import { useLiveHubUrl } from '../connection/use-live-hub-url.js'
import { configureLogShipping, log } from '../lib/logger.js'

/**
 * Ships the client log to the route the connection layer resolved as live —
 * never the saved profile URL, which can be a dead domain (#800: the clientlog
 * calls returned status 0 while the app worked through the LAN). Mounted inside
 * `ConnectionProvider`; `LoggerBridge` only switches shipping off without a
 * session.
 */
export function LiveLogShipping(): null {
  const { token } = useServer()
  const serverUrl = useLiveHubUrl()
  useEffect(() => {
    if (serverUrl === null || !token) return undefined
    configureLogShipping({ serverUrl, token })
    log.info('app', 'log shipping configured', { serverUrl })
    return () => configureLogShipping(null)
  }, [serverUrl, token])
  return null
}
