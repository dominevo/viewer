/**
 * AppUpdateActivityBridge — feeds what a restart will apply into the Activity: the app's own
 * update, and the newer copies of the hub's apps the background check stored (planning#909).
 *
 * Replaces the launch modal (`OtaUpdateGate`): `expo-updates` fetches an OTA in
 * the background and applies it on the next cold start, which looked like "the
 * update never arrived". This checks at launch, and the download is announced
 * as an Activity row that ends with "Restart now" — the operator restarts when
 * it suits them; nothing interrupts what they are doing.
 *
 * `useUpdates()` re-renders on every progress tick, so it lives HERE, in a leaf
 * that renders nothing and writes only to the activity store — never in a
 * provider above the tree. On the web, and wherever updates are disabled (a
 * dev client), nothing is mounted.
 */
import { useEffect, useMemo } from 'react'
import { Platform } from 'react-native'
import * as Updates from 'expo-updates'

import { useActivityStore } from '../activity/activity-instance.js'
import {
  appUpdateDraft,
  isManualCheckRequested,
  runUpdateCheck,
} from '../activity/app-update-activity.js'
import { readyAppUpdates, useAppBuildsStore } from '../plugins/app-builds-store.js'

export function AppUpdateActivityBridge(): React.JSX.Element | null {
  if (Platform.OS === 'web' || !Updates.isEnabled) return null
  return <NativeBridge />
}

function NativeBridge(): null {
  const status = Updates.useUpdates()
  const setAppUpdate = useActivityStore((s) => s.setAppUpdate)
  const builds = useAppBuildsStore((s) => s.byFamily)
  const apps = useMemo(() => readyAppUpdates(builds), [builds])

  useEffect(() => {
    void runUpdateCheck(false)
  }, [])

  const { isChecking, isDownloading, isUpdatePending, downloadProgress, checkError, downloadError } = status
  const downloadedManifest = status.downloadedUpdate?.manifest
  useEffect(() => {
    setAppUpdate(
      appUpdateDraft(
        { isChecking, isDownloading, isUpdatePending, downloadProgress, checkError, downloadError, downloadedManifest },
        isManualCheckRequested(),
        apps,
      ),
    )
  }, [setAppUpdate, isChecking, isDownloading, isUpdatePending, downloadProgress, checkError, downloadError, downloadedManifest, apps])

  return null
}
