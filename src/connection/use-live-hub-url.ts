import { useConnection } from './ConnectionProvider.js'
import { useLiveSystem } from './use-live-system.js'
import { useServer } from '../app/ServerProvider.js'
import { pickLiveHubUrl } from './live-hub-url.js'

/** Raced hub origin for native embeds. Re-renders when the connection state
 *  moves so a LAN switch is visible to the WebView injection. */
export function useLiveHubUrl(): string | null {
  const { controller, state } = useConnection()
  const { server } = useServer()
  const system = useLiveSystem(controller)
  const live = state === 'connecting' && system === null ? null : system?.serverUrl
  return pickLiveHubUrl(live, server?.serverUrl ?? null)
}
