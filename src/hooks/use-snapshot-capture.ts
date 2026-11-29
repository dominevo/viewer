/**
 * useSnapshotCapture — "take the picture on screen and put it in Activity",
 * as one hook, for every surface that has a player.
 *
 * Extracted from `CameraDetailScreen` so the wall's tiles do the exact same
 * thing: the frame comes from the player's own capture (live or recorded),
 * never from a hub call — the operator asked for the picture they are looking
 * at, and the hub only knows the camera's present. A refusal is said once, in
 * a notice, and logged with the device id.
 */
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'

import { useActivityStore } from '../activity/activity-instance.js'
import { snapshotItemFrom } from '../activity/activity-model.js'
import { saveSnapshot } from '../activity/save-snapshot.js'
import { useNotice } from '../components/ui/confirm.js'
import { log } from '../lib/logger.js'
import type { LiveViewHandle } from '../live/live-view-types.js'

export interface SnapshotCaptureInput {
  readonly deviceId: number
  readonly cameraName: string
  /** The player to cut the frame from, read at press time. */
  readonly getPlayer: () => Pick<LiveViewHandle, 'captureSnapshot'> | null
  /** The instant on the frame (a recorded playhead), or `null` for "now". */
  readonly getAtMs?: () => number | null
}

/** Returns the press handler. */
export function useSnapshotCapture({
  deviceId,
  cameraName,
  getPlayer,
  getAtMs,
}: SnapshotCaptureInput): () => void {
  const { t } = useTranslation()
  const notice = useNotice()
  const addActivity = useActivityStore((s) => s.add)

  return useCallback((): void => {
    void (async () => {
      const failed = (): void =>
        notice({ title: t('v2.activity.title'), message: t('v2.activity.snapshotFailed') })
      const player = getPlayer()
      if (player === null) {
        failed()
        return
      }
      try {
        const frame = await player.captureSnapshot()
        const now = Date.now()
        const atMs = getAtMs?.() ?? now
        const saved = await saveSnapshot(frame.base64, `snapshot-${deviceId}-${atMs}`)
        if (saved === null) {
          failed()
          return
        }
        addActivity(
          snapshotItemFrom({
            uid: `${deviceId}-${now.toString(36)}`,
            deviceId,
            cameraName,
            atMs,
            fileUri: saved.uri,
            mime: saved.mime,
            now,
          }),
        )
        notice({ title: t('v2.activity.title'), message: t('v2.activity.snapshotSaved') })
      } catch (error) {
        log.warn('activity', 'snapshot failed', {
          deviceId,
          error: error instanceof Error ? error.message : String(error),
        })
        failed()
      }
    })()
  }, [addActivity, deviceId, cameraName, getPlayer, getAtMs, notice, t])
}
