/**
 * use-view-opening: what a view keeps from its opening until it shows another camera (planning#1368). The same for the
 * app's web view and for the browser's iframe.
 *
 * Which player: decided once, when the view opens. The hub's live connection only where the hub is known to offer it;
 * while it has not said so, WebRTC. What the hub says later is for the views opened later, so a page that has to be
 * loaded again comes back on the player it had.
 *
 * Who asked: a person opens a view, and that may wake a camera on battery. The page that did so may be loaded again by
 * its host alone, and must then be told that nobody asked. A page that never said a word opened nothing.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { useDeviceSettingsStore } from '../store/device-settings-store.js'
import { askLivePlaneAgain, useLivePlaneStore } from './live-plane.js'
import type { PlayerStatus } from './live-view-types.js'

export interface MediaOffer {
  /** The hub's live connection is the one set on this device. */
  readonly isHubChosen: boolean
  /** The page may use it for this view. */
  readonly offersMedia: boolean
}

export function useMediaOffer(deviceId: number): MediaOffer {
  const isHubChosen = useDeviceSettingsStore((s) => s.settings.liveProtocol === 'hub')
  const plane = useLivePlaneStore((s) => s.plane)
  const now = { deviceId, isHubChosen, offersMedia: isHubChosen && plane === 'offered' }
  const [opened, setOpened] = useState(now)
  const isNew = opened.deviceId !== deviceId || opened.isHubChosen !== isHubChosen
  if (isNew) setOpened(now)
  const { offersMedia } = isNew ? now : opened

  useEffect(() => {
    // For the views to come: this one does not wait for the answer.
    if (isHubChosen && !offersMedia) void askLivePlaneAgain()
  }, [deviceId, isHubChosen, offersMedia])

  return { isHubChosen, offersMedia }
}

export interface OpeningPass {
  /** A person opens the view, or asks for it again. */
  readonly asked: () => void
  /** The page speaks: whatever it opens, it has opened. */
  readonly used: () => void
  /** A page loaded now is loaded without a person. */
  readonly isUsed: () => boolean
}

export function useOpeningPass(): OpeningPass {
  const isUsed = useRef(false)
  return useMemo(
    () => ({
      asked: () => {
        isUsed.current = false
      },
      used: () => {
        isUsed.current = true
      },
      isUsed: () => isUsed.current,
    }),
    [],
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
  const heard = useCallback(
    (status: PlayerStatus): void => {
      if (status.isDenied === true) setDenied(deviceId)
      else if (status.state === 'playing') setDenied(null)
    },
    [deviceId],
  )
  return { isDenied: denied === deviceId, heard }
}
