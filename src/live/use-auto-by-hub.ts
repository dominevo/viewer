/**
 * use-auto-by-hub: the hub decides "Automatic" (planning#1368): its own protocol is chosen, and the hub in use has
 * said that it can. Anything else, not yet heard included, is no: the app's rule for the route holds.
 */
import { useHubWordStore } from '../store/hub-word-store.js'
import { useServerScopeStore } from '../store/server-scope.js'
import { useOffersMedia } from './use-view-opening.js'

export function useAutoByHub(): boolean {
  const offersMedia = useOffersMedia()
  const inUse = useServerScopeStore((s) => s.serverId)
  const saysAuto = useHubWordStore((s) => s.serverId === inUse && (s.features?.includes('auto') ?? false))
  return offersMedia && saysAuto
}
