/**
 * Mounted once inside `ConnectionProvider`: lines the personal-device reporting up whenever the app comes to the
 * foreground, opens the first-run setup once per sign-in, on a binary that can report, and asks a person who had
 * turned the position off whether it may go (`position-consent.ts`). Renders nothing.
 */
import { useEffect, useRef } from 'react'
import { useRouter } from 'expo-router'
import { useServer } from '../app/ServerProvider.js'
import { serverLabelOf } from '../connection/server-name.js'
import { useAppForeground } from '../hooks/use-screen-active.js'
import { PERSONAL_DEVICE_SETUP_ROUTE } from '../screens/settings/PersonalDeviceSection.js'
import { personalDeviceSupported } from './native.js'
import { onForeground } from './runtime.js'
import { needsPositionAnswer } from './settings.js'
import { usePersonalDevice } from './use-personal-device.js'
import { usePositionQuestion } from './use-position-consent.js'

export function PersonalDeviceBridge(): null {
  const router = useRouter()
  const foreground = useAppForeground()
  const { serverId, settings, loaded } = usePersonalDevice()
  const { loading, token, server } = useServer()
  // `listMine` / `register` are per user: without a live session of the active server nothing is offered or reported.
  const signedIn = !loading && token !== null
  const offered = useRef<string | null>(null)
  usePositionQuestion(foreground && signedIn && loaded && personalDeviceSupported() && needsPositionAnswer(settings), server === null ? '' : serverLabelOf(server))

  useEffect(() => {
    if (foreground && serverId !== null && signedIn) void onForeground(serverId)
  }, [foreground, serverId, signedIn])

  useEffect(() => {
    if (!signedIn) {
      // A later sign-in (maybe another user) is offered the setup again.
      offered.current = null
      return
    }
    if (!loaded || serverId === null || !personalDeviceSupported()) return
    if (settings.setupDone || settings.deviceId !== null || offered.current === serverId) return
    offered.current = serverId
    router.push(PERSONAL_DEVICE_SETUP_ROUTE)
  }, [signedIn, loaded, serverId, settings.setupDone, settings.deviceId, router])

  return null
}
