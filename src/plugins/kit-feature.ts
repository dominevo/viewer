/** `useKitFeature` — see `kit-feature-model.ts`. */
import { useCallback, useMemo } from 'react'

import { useConnection } from '../connection/ConnectionProvider.js'
import { grantedFeatures } from '../hooks/viewer-features.js'
import { useMe } from '../data/use-me.js'
import { featureStateOf, type KitFeatureState } from './kit-feature-model.js'

/**
 * Whether this session holds the named feature (`auth.me.scope.features`; an admin holds every one). An id this build
 * does not know is `denied`: only the hub's catalog ids can be granted.
 */
export function useKitFeature(feature: string): KitFeatureState {
  const me = useMe()
  const { state } = useConnection()
  const granted = useMemo(() => grantedFeatures(me.data), [me.data])
  return featureStateOf({ hasData: me.data !== undefined, isError: me.isError, paused: me.fetchStatus === 'paused', disconnected: state === 'disconnected', granted }, feature)
}

/**
 * Asks the hub again who this session is, after `useKitFeature` said `unavailable`. A no-op while the answer is
 * already being read; the state goes back to `pending` only if the read has nothing cached, as it does on any refetch.
 */
export function useKitFeatureRetry(): () => void {
  const { refetch } = useMe()
  return useCallback(() => {
    void refetch()
  }, [refetch])
}
