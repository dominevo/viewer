/**
 * HubUpdatesBridge — keeps expo-updates pointed where the device setting says.
 *
 * Renders nothing. After the device settings and the saved-override flag are
 * read, it takes the decision of `decideHubUpdatesAction` for (setting, active
 * hub): apply the hub override and check for an update, clear a saved override
 * once, or do nothing. The override is stored natively and survives a relaunch;
 * the flag in `hub-updates-flag.ts` is how a build with nothing set stays
 * silent. Mounted before `AppUpdateActivityBridge`, so its effect runs first.
 */
import { useEffect, useRef, useState } from 'react'

import { runUpdateCheck } from '../activity/app-update-activity.js'
import { useDeviceSettingsStore } from '../store/device-settings-store.js'
import { useServer } from './ServerProvider.js'
import { readOverrideSaved, writeOverrideSaved } from './hub-updates-flag.js'
import { applyHubUpdatesPlan } from './hub-updates-native.js'
import { decideHubUpdatesAction, planHubUpdates, type HubUpdatesPlan } from './hub-updates.js'

export function HubUpdatesBridge(): null {
  const hydrated = useDeviceSettingsStore((s) => s.hydrated)
  const enabled = useDeviceSettingsStore((s) => s.settings.hubUpdates)
  const { server, loading } = useServer()
  const serverUrl = server?.serverUrl ?? null
  const applied = useRef<HubUpdatesPlan | null>(null)
  const saved = useRef(false)
  const [flagRead, setFlagRead] = useState(false)

  useEffect(() => {
    void readOverrideSaved().then((v) => {
      saved.current = v
      setFlagRead(true)
    })
  }, [])

  useEffect(() => {
    if (!hydrated || loading || !flagRead) return
    const plan = planHubUpdates({ enabled, serverUrl })
    const action = decideHubUpdatesAction(plan, applied.current, saved.current)
    if (action === 'none') return
    const outcome = applyHubUpdatesPlan(plan)
    if (outcome === 'unavailable' || outcome === 'failed') return
    applied.current = plan
    saved.current = action === 'apply'
    void writeOverrideSaved(saved.current)
    if (action === 'apply') void runUpdateCheck(false)
  }, [hydrated, loading, flagRead, enabled, serverUrl])

  return null
}
