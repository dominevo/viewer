/**
 * HubUpdatesBridge — keeps expo-updates pointed at the active hub.
 *
 * Renders nothing. Once the active server is known, it takes the decision of
 * `decideHubUpdatesAction` for that hub: apply the hub override and check for an
 * update, clear the override when there is no usable hub, or do nothing. The
 * override is stored natively and survives a relaunch. Mounted before
 * `AppUpdateActivityBridge`, so its effect runs first.
 */
import { useEffect, useRef } from 'react'

import { runUpdateCheck } from '../activity/app-update-activity.js'
import { useDeviceSettingsStore } from '../store/device-settings-store.js'
import { useServer } from './ServerProvider.js'
import { applyHubUpdatesPlan } from './hub-updates-native.js'
import { useUpdateTrack } from './update-track-native.js'
import { decideHubUpdatesAction, planHubUpdates, type HubUpdatesPlan } from './hub-updates.js'

export function HubUpdatesBridge(): null {
  const { server, loading } = useServer()
  const serverUrl = server?.serverUrl ?? null
  const { track } = useUpdateTrack()
  // The track comes from the device settings: applying before they are read would ask the hub
  // (and check) with the default track, then again with the stored one.
  const hydrated = useDeviceSettingsStore((s) => s.hydrated)
  const applied = useRef<HubUpdatesPlan | null>(null)

  useEffect(() => {
    if (loading || !hydrated) return
    const plan = planHubUpdates({ serverUrl, track })
    const action = decideHubUpdatesAction(plan, applied.current)
    if (action === 'none') return
    const outcome = applyHubUpdatesPlan(plan)
    if (outcome === 'unavailable' || outcome === 'failed') return
    applied.current = plan
    if (action === 'apply') void runUpdateCheck(false)
  }, [loading, hydrated, serverUrl, track])

  return null
}
