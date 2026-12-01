/**
 * The native half of "Updates from the hub": the one place that calls
 * `Updates.setUpdateURLAndRequestHeadersOverride`. The rules are in
 * `hub-updates.ts`.
 */
import { Platform } from 'react-native'
import * as Updates from 'expo-updates'

import { log } from '../lib/logger.js'
import { describeUpdateState, type HubUpdatesPlan, type UpdateState } from './hub-updates.js'

export type ApplyHubUpdatesOutcome = 'applied' | 'cleared' | 'unavailable' | 'failed'

/**
 * Point expo-updates at the hub, or back at EAS. `unavailable` on the web and
 * wherever updates are off (a dev client). `failed` when the native side
 * refuses: a build made without `disableAntiBrickingMeasures` throws here, and
 * that must never take the app down.
 */
export function applyHubUpdatesPlan(plan: HubUpdatesPlan): ApplyHubUpdatesOutcome {
  if (Platform.OS === 'web' || !Updates.isEnabled) return 'unavailable'
  try {
    if (plan.kind === 'hub') {
      Updates.setUpdateURLAndRequestHeadersOverride({
        updateUrl: plan.override.updateUrl,
        requestHeaders: { ...plan.override.requestHeaders },
      })
      return 'applied'
    }
    Updates.setUpdateURLAndRequestHeadersOverride(null)
    return 'cleared'
  } catch (e) {
    log.warn('updates', 'update source override refused', {
      plan: plan.kind,
      error: e instanceof Error ? e.message : String(e),
    })
    return 'failed'
  }
}

/** What is running now and where updates come from, read from the native module. */
export function readUpdateState(plan: HubUpdatesPlan): UpdateState {
  return describeUpdateState({
    updatesEnabled: Platform.OS !== 'web' && Updates.isEnabled,
    isEmbeddedLaunch: Updates.isEmbeddedLaunch,
    updateId: Updates.updateId,
    runtimeVersion: Updates.runtimeVersion,
    plan,
  })
}
