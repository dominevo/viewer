/** `useKitFeature` — see `kit-feature-model.ts`. */
import { useCallback, useMemo } from 'react'

import { useConnection } from '../connection/ConnectionProvider.js'
import { holdsFeatureId } from '../hooks/viewer-features.js'
import { useMe } from '../data/use-me.js'
import { featureStateOf, type KitFeatureState } from './kit-feature-model.js'

/**
 * Whether this session holds the named feature (`auth.me.scope.features`; an admin holds every one). The hub's list
 * decides, also for an id this build does not know: the app that asks may be newer than the viewer.
 */
export function useKitFeature(feature: string): KitFeatureState {
  const me = useMe()
  const { state } = useConnection()
  const granted = useMemo(() => (holdsFeatureId(me.data, feature) ? [feature] : []), [me.data, feature])
  return featureStateOf({ hasData: me.data !== undefined, isError: me.isError, paused: me.fetchStatus === 'paused', disconnected: state === 'disconnected', granted }, feature)
}

/**
 * Asks the hub again who this session is, after `useKitFeature` said `unavailable`. It joins a read already in flight
 * (never cancels it) and does nothing while the hub is not connected: the read would only fail again and park the
 * query in error. The reconnect itself re-reads.
 */
export function useKitFeatureRetry(): () => void {
  const { refetch } = useMe()
  const { state } = useConnection()
  return useCallback(() => {
    if (state !== 'connected') return
    void refetch({ cancelRefetch: false })
  }, [refetch, state])
}
