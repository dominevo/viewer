/**
 * use-view-opening: what a view keeps from its opening until it shows another camera (planning#1368). The same for the
 * app's web view and for the browser's iframe.
 *
 * Which player: the one chosen in the settings. What the hub offers does not change it: a hub without a live connection
 * of its own says so with the ticket (`answer-ticket-request.ts`), and the page shows it.
 *
 * Which quality: "auto" is another one at home and away. An open view on the hub's connection keeps the one it opened
 * with.
 *
 * Who asked: a person opens a view, and that may wake a camera on battery, once: when the hub says that it wakes it, or
 * opens a stream. A page that is loaded again by its host alone after that, or some time after the person asked, must be
 * told that nobody asked.
 */
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { AppState } from 'react-native'

import { useForgetSnapshots } from '../data/use-forget-snapshots.js'
import { useDeviceSettingsStore } from '../store/device-settings-store.js'
import { PinnedHubProtocol } from './pinned-hub-protocol.js'
import type { PlayerStateMessage } from './embed-player-messages.js'
import type { LiveOpenReport } from './live-open-report.js'
import type { PlayerStatus } from './live-view-types.js'
import type { WebrtcTarget } from './signaling-types.js'

/** The live protocol chosen on this device is the hub's own. Nothing that happens to a view changes how it is carried. */
export const useOffersMedia = (): boolean => {
  const pinned = useContext(PinnedHubProtocol)
  return useDeviceSettingsStore((s) => s.settings.liveProtocol === 'hub') || pinned
}

export interface ViewTargetInput {
  readonly deviceId: number
  readonly target: WebrtcTarget
  readonly targetChoice: string | undefined
  readonly offersMedia: boolean
}

export function useViewTarget({ deviceId, target, targetChoice, offersMedia }: ViewTargetInput): WebrtcTarget {
  const now = { deviceId, targetChoice, target }
  const [opened, setOpened] = useState(now)
  const isAsked =
    !offersMedia ||
    targetChoice === undefined ||
    opened.deviceId !== deviceId ||
    opened.targetChoice !== targetChoice
  const isNew = opened.deviceId !== deviceId || opened.targetChoice !== targetChoice || opened.target !== target
  if (isAsked && isNew) setOpened(now)
  return isAsked ? target : opened.target
}

export interface OpeningPass {
  /** A person opens the view, or asks for it again. */
  readonly asked: () => void
  readonly pageSaid: (message: PlayerStateMessage) => void
  readonly pageReported: (report: LiveOpenReport) => void
  /** A page loaded now is loaded without a person. */
  readonly isUsed: () => boolean
}

/** What a page says of the camera it was on before is late: it says nothing of this one. */
export const isAbout = (message: { readonly deviceId?: number }, deviceId: number): boolean =>
  message.deviceId === undefined || message.deviceId === deviceId

/** The player's own `WAKE_MAX_MS`: that module draws in a page, and is not for the app. A spec holds the two together. */
export const WAKE_MAX_MS = 30_000

export function useOpeningPass(deviceId: number): OpeningPass {
  const [openedAt] = useState(() => Date.now())
  /** `null`: the wake was used. */
  const askedAt = useRef<number | null>(openedAt)
  useEffect(() => {
    // What is opened when the app is back is nobody's action.
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background') askedAt.current = null
    })
    return () => sub.remove()
  }, [])
  return useMemo(
    () => ({
      asked: () => {
        askedAt.current = Date.now()
      },
      pageSaid: (message) => {
        if (!isAbout(message, deviceId)) return
        if (message.isWaking === true || message.state === 'playing') askedAt.current = null
      },
      pageReported: (report) => {
        if (!isAbout(report, deviceId)) return
        if (report.step === 'connected' || report.step === 'drawn') askedAt.current = null
      },
      isUsed: () => askedAt.current === null || Date.now() - askedAt.current > WAKE_MAX_MS,
    }),
    [deviceId],
  )
}

export interface DeniedView {
  /** The person may not see this camera: no picture of it, not even the poster, until the hub shows one again. */
  readonly isDenied: boolean
  /** What the page says of the camera it is on. */
  readonly heard: (status: PlayerStatus) => void
}

export function useDeniedView(deviceId: number): DeniedView {
  const [denied, setDenied] = useState<number | null>(null)
  const forgetSnapshots = useForgetSnapshots()
  /** The page says it again after each question. */
  const forgotten = useRef<number | null>(null)
  const heard = useCallback(
    (status: PlayerStatus): void => {
      if (status.isDenied === true) {
        setDenied(deviceId)
        // Also for the next opening, which knows nothing of this one.
        if (forgotten.current !== deviceId) forgetSnapshots(deviceId)
        forgotten.current = deviceId
      } else if (status.state === 'playing') {
        setDenied(null)
        forgotten.current = null
      }
    },
    [deviceId, forgetSnapshots],
  )
  return { isDenied: denied === deviceId, heard }
}
