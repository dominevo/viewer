/**
 * kit-frame — what a plugin app can know about the frame it runs in (host API 9, planning#1247):
 * whether it is the app on screen (`useKitFrameActive`) and the opt-in to stay mounted, hidden, when
 * the user switches to another app (`useKitKeepFrame`).
 *
 * A kept frame is still mounted but its host-owned side effects are off: it claims no shell header,
 * no immersive mode and no Back while hidden (`useFrameVisible`).
 */
import { createContext, useContext, useEffect, useState } from 'react'
import { AppState } from 'react-native'

import { useKeepAliveStore } from '../apps/kept-frame-store.js'

export interface KitFrameValue {
  /** The app id of the frame; `null` outside a plugin frame (a gallery, a test). */
  readonly appId: string | null
  /** The frame is the visible app (not kept hidden behind another). */
  readonly visible: boolean
}

export const KitFrameContext = createContext<KitFrameValue>({ appId: null, visible: true })

/** Whether the frame is the one on screen. Host side effects (header, Back, immersive) follow this. */
export function useFrameVisible(): boolean {
  return useContext(KitFrameContext).visible
}

/**
 * `true` while this plugin's frame is the visible app AND the application is in the foreground.
 * A kept frame, or an app in the background, answers `false`: stop timers, streams and polling.
 */
export function useKitFrameActive(): boolean {
  const visible = useFrameVisible()
  const [foreground, setForeground] = useState(() => AppState.currentState !== 'background')
  useEffect(() => {
    setForeground(AppState.currentState !== 'background')
    const sub = AppState.addEventListener('change', (status) => setForeground(status !== 'background'))
    return () => sub.remove()
  }, [])
  return visible && foreground
}

/**
 * Ask the shell to keep this app's frame mounted (hidden) when the user switches to another app, so
 * its state and connections survive the switch. One frame is kept at a time: another app that asked
 * takes the slot. The frame is released after 10 minutes hidden, on a memory warning, or on a server
 * change, and comes back as a fresh mount; a deep link into the app also opens it fresh.
 */
export function useKitKeepFrame(enabled = true): void {
  const { appId } = useContext(KitFrameContext)
  useEffect(() => {
    if (appId === null || !enabled) return undefined
    useKeepAliveStore.getState().setOptedIn(appId, true)
    return () => useKeepAliveStore.getState().setOptedIn(appId, false)
  }, [appId, enabled])
}
