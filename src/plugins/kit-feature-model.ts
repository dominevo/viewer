/**
 * kit-feature-model — "does the signed-in user hold feature X", with the state in which the hub has not said yet
 * (host API 24, planning#1475). A bare boolean cannot tell "may not" from "not known": a screen that claims a refusal
 * while `auth.me` is in flight, or after it failed, says something the hub never said (D315).
 */

/**
 * `pending`: `auth.me` has not answered. `unavailable`: it did not and cannot now (failed, waiting for the network, or the hub is disconnected and nothing is cached).
 * `granted` / `denied`: the hub answered, and this session does / does not hold the feature.
 */
export type KitFeatureState = 'pending' | 'granted' | 'denied' | 'unavailable'

/** The slice of the `auth.me` query a verdict is read from. */
export interface KitFeatureSource {
  readonly hasData: boolean
  readonly isError: boolean
  /** The read is waiting for the network. */
  readonly paused: boolean
  /** The hub connection is down for good (past its reconnect grace), not merely re-dialling. */
  readonly disconnected: boolean
  /** The feature ids this session holds; read only when `hasData`. */
  readonly granted: readonly string[]
}

export function featureStateOf(source: KitFeatureSource, feature: string): KitFeatureState {
  if (source.hasData) return source.granted.includes(feature) ? 'granted' : 'denied'
  if (source.isError || source.paused || source.disconnected) return 'unavailable'
  return 'pending'
}
