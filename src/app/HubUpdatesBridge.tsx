/**
 * HubUpdatesBridge — keeps expo-updates pointed where the device setting says.
 *
 * Renders nothing. After the device settings are read, it applies the plan for
 * (setting, active hub) and, when that moved the app TO a hub, checks for an
 * update right away. The override is stored natively and survives a relaunch,
 * so a switched-off app clears it here on its first launch after the switch.
 * Mounted before `AppUpdateActivityBridge`, so its effect runs first.
 */
import { useEffect, useRef } from 'react'

import { runUpdateCheck } from '../activity/app-update-activity.js'
import { useDeviceSettingsStore } from '../store/device-settings-store.js'
import { useServer } from './ServerProvider.js'
import { applyHubUpdatesPlan } from './hub-updates-native.js'
import { planHubUpdates, samePlanTarget, type HubUpdatesPlan } from './hub-updates.js'

export function HubUpdatesBridge(): null {
  const hydrated = useDeviceSettingsStore((s) => s.hydrated)
  const enabled = useDeviceSettingsStore((s) => s.settings.hubUpdates)
  const { server, token, loading } = useServer()
  const serverUrl = server?.serverUrl ?? null
  const applied = useRef<HubUpdatesPlan | null>(null)

  useEffect(() => {
    if (!hydrated || loading) return
    const plan = planHubUpdates({ enabled, serverUrl, token })
    if (samePlanTarget(applied.current, plan)) return
    const outcome = applyHubUpdatesPlan(plan)
    if (outcome === 'unavailable') return
    applied.current = plan
    if (outcome === 'applied') void runUpdateCheck(false)
  }, [hydrated, loading, enabled, serverUrl, token])

  return null
}
