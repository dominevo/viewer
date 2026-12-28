/**
 * use-live-plane-question: asks each hub the app connects to, once, whether it offers the live connection
 * (`live-plane.ts`), so that the first view need not. With WebRTC chosen it asks nothing. Mounted once.
 */
import { useEffect } from 'react'

import { useServer } from '../app/ServerProvider.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { useDeviceSettingsStore } from '../store/device-settings-store.js'
import { askLivePlane, forgetLivePlane, learnLivePlane } from './live-plane.js'

export function useLivePlaneQuestion(): void {
  const { controller, state } = useConnection()
  const { getLiveToken } = useServer()
  const isChosen = useDeviceSettingsStore((s) => s.settings.liveProtocol === 'hub')
  const isConnected = state === 'connected'

  useEffect(() => (isChosen ? forgetLivePlane : undefined), [controller, isChosen])

  useEffect(() => {
    if (!isChosen || !isConnected) return undefined
    const hubUrl = controller.getSystem()?.serverUrl
    if (hubUrl === undefined) return undefined
    return learnLivePlane(() => askLivePlane(hubUrl, getLiveToken()))
  }, [controller, isChosen, isConnected, getLiveToken])
}
