/**
 * Mounted once inside `ConnectionProvider`: lines the personal-device reporting up whenever the app comes to the
 * foreground, opens the first-run setup once per sign-in, on a binary that can report, and asks a person who had
 * turned the position off whether it may go (`position-consent.ts`). Renders nothing.
 */
import { useEffect } from 'react'
import { useAppStore } from '../apps/app-store.js'
import { useServer } from '../app/ServerProvider.js'
import { serverLabelOf } from '../connection/server-name.js'
import { useAppForeground } from '../hooks/use-screen-active.js'
import { personalDeviceSupported } from './native.js'
import { onForeground } from './runtime.js'
import { needsPositionAnswer } from './settings.js'
import { useSetupOffer } from './setup-offer.js'
import { usePersonalDevice } from './use-personal-device.js'
import { usePositionQuestion } from './use-position-consent.js'

export function PersonalDeviceBridge(): null {
  const foreground = useAppForeground()
  const { serverId, settings, loaded } = usePersonalDevice()
  const { loading, token, server } = useServer()
  // Until then the launch may still open its own page in the place of the setup, or an app over it.
  const launched = useAppStore((s) => s.launchSettled && s.launchRouted)
  // `listMine` / `register` are per user: without a live session of the active server nothing is offered or reported.
  const signedIn = !loading && token !== null
  usePositionQuestion(foreground && signedIn && loaded && personalDeviceSupported() && needsPositionAnswer(settings), server === null ? '' : serverLabelOf(server))

  useEffect(() => {
    if (foreground && serverId !== null && signedIn) void onForeground(serverId)
  }, [foreground, serverId, signedIn])

  useSetupOffer({
    signedIn,
    due: launched && loaded && serverId !== null && personalDeviceSupported() && !settings.setupDone && settings.deviceId === null,
  })

  return null
}
