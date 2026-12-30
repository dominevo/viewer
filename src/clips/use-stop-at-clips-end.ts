/**
 * useStopAtClipsEnd: what the camera page does at the end of the last clip (planning#1368). Over the hub's own live
 * connection a clip of the hub's recordings is the recording between two moments, and the page stops it at the second.
 * With WebRTC chosen the recording goes on, as it always did.
 */
import { type RefObject, useCallback } from 'react'

import { log } from '../lib/logger.js'
import type { LiveViewHandle } from '../live/live-view-types.js'
import { useDeviceSettingsStore } from '../store/device-settings-store.js'

export function useStopAtClipsEnd(
  deviceId: number,
  player: RefObject<LiveViewHandle | null>,
  setPaused: (isPaused: boolean) => void,
): (() => void) | undefined {
  const isHubChosen = useDeviceSettingsStore((s) => s.settings.liveProtocol === 'hub')
  const stop = useCallback((): void => {
    log.info('playback', 'the last clip ended: paused', { tags: { deviceId } })
    setPaused(true)
    player.current?.setRate(0)
  }, [deviceId, player, setPaused])
  return isHubChosen ? stop : undefined
}
