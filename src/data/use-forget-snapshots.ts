/**
 * use-forget-snapshots: the person may not see this camera, so no picture of it stays on the device. The poster would
 * otherwise be drawn again from a cache the next time the camera is opened, until the hub answers.
 *
 * In the app the frames are files of our own (`snapshot-file-store.ts`), and expo-image holds the drawn ones in memory.
 * In a browser there are only the links: without one nothing is drawn. The hub names the camera again if it may be seen.
 */
import { Image } from 'expo-image'
import { useCallback } from 'react'

import { log } from '../lib/logger.js'
import { useForgetSnapshotLinks } from './SnapshotOverviewProvider.js'
import { getSnapshotFileStore } from './snapshot-file-system.js'

async function forgetCachedSnapshots(deviceId: number): Promise<void> {
  try {
    await getSnapshotFileStore()?.forget(deviceId)
    // It has no way to drop one picture. The other cameras are drawn again from their files.
    await Image.clearMemoryCache()
  } catch (error) {
    log.warn('media:snapshot', 'snapshots of a camera could not be forgotten', {
      error: error instanceof Error ? error.message : String(error),
      tags: { deviceId },
    })
  }
}

export function useForgetSnapshots(): (deviceId: number) => void {
  const forgetLinks = useForgetSnapshotLinks()
  return useCallback(
    (deviceId) => {
      forgetLinks(deviceId)
      void forgetCachedSnapshots(deviceId)
    },
    [forgetLinks],
  )
}
