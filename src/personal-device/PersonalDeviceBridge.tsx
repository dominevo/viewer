/**
 * Mounted once inside `ConnectionProvider`: lines the personal-device reporting up whenever the app comes to the
 * foreground, and opens the first-run setup once, after sign-in, on a binary that can report. Renders nothing.
 */
import { useEffect, useRef } from 'react'
import { useRouter } from 'expo-router'
import { useAppForeground } from '../hooks/use-screen-active.js'
import { PERSONAL_DEVICE_SETUP_ROUTE } from '../screens/settings/PersonalDeviceSection.js'
import { personalDeviceSupported } from './native.js'
import { onForeground } from './runtime.js'
import { usePersonalDevice } from './use-personal-device.js'

export function PersonalDeviceBridge(): null {
  const router = useRouter()
  const foreground = useAppForeground()
  const { serverId, settings, loaded } = usePersonalDevice()
  const offered = useRef<string | null>(null)

  useEffect(() => {
    if (foreground && serverId !== null) void onForeground(serverId)
  }, [foreground, serverId])

  useEffect(() => {
    if (!loaded || serverId === null || !personalDeviceSupported()) return
    if (settings.setupDone || settings.deviceId !== null || offered.current === serverId) return
    offered.current = serverId
    router.push(PERSONAL_DEVICE_SETUP_ROUTE)
  }, [loaded, serverId, settings.setupDone, settings.deviceId, router])

  return null
}
