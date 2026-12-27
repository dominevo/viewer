/**
 * AppBuildsBridge — runs the background check of the hub's apps (`app-build-updater.ts`). Renders nothing.
 *
 * A phone only: a browser downloads an app when it is opened. A round starts well after the hub has answered, so it
 * never competes with the first screen, and only while the app is in front of the person and connected. It waits while
 * a video, a call, a clip, an export or a transfer is running (`busy-work.ts`). What a round
 * finds is told by the Activity and by Settings → Versions; no open app is touched.
 */
import { useEffect, useRef, useState } from 'react'
import { Platform } from 'react-native'

import { isPersonBusy } from '../activity/busy-work.js'
import { useServer } from '../app/ServerProvider.js'
import { hubAnswer } from '../apps/app-catalog.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { fetchAppInfos, useAppCatalog } from '../data/use-apps.js'
import { useThumbAuth } from '../data/use-thumb-auth.js'
import { useAppForeground } from '../hooks/use-screen-active.js'
import { log } from '../lib/logger.js'
import { pluginApps, updateAppBuilds, type AppBuildUpdaterDeps } from './app-build-updater.js'
import { useAppBuildsStore } from './app-builds-store.js'
import { confirmBuild } from './confirm-build.js'
import { createDownloadBackoff } from './download-backoff.js'
import { HOST_API } from './host-registry.js'
import { phoneBuilds } from './phone-builds.js'
import { downloadOnce, fetchPluginText, pluginRefOf } from './plugin-loader.js'
import { sha256Hex } from './sha256.js'
import { verifyBuild } from './verify-build.js'

/** From "the hub answered and the app is in front" to the first download. */
export const APP_BUILDS_CHECK_DELAY_MS = 10_000
/** While the app stays open, the hub's list is asked again this often. */
export const APP_BUILDS_RECHECK_MS = 30 * 60_000
/** A round that found the person busy looks again after this long. */
export const APP_BUILDS_BUSY_MS = 60_000

export function AppBuildsBridge(): React.JSX.Element | null {
  return Platform.OS === 'web' ? null : <PhoneBridge />
}

function PhoneBridge(): null {
  const { catalog, refetch } = useAppCatalog()
  const hub = hubAnswer(catalog)
  const apps = hub.status === 'answered' ? hub.apps : null
  const { controller, state } = useConnection()
  const { serverUrl } = useThumbAuth()
  const { server, token } = useServer()
  const hubId = server?.id ?? null
  const active = useAppForeground() && state === 'connected'

  // Read when a download starts, never a reason to start a round.
  const reach = useRef({ serverUrl, token, refetch })
  useEffect(() => {
    reach.current = { serverUrl, token, refetch }
  }, [serverUrl, token, refetch])
  // Rounds never overlap: a new one waits for the app the previous one was on.
  const previous = useRef<Promise<unknown>>(Promise.resolve())

  // For the whole run: a round starts at every return to the foreground.
  const [backoff] = useState(() => createDownloadBackoff())

  // At once, not with a round: the Activity must not offer a restart for an app the hub no longer gives.
  useEffect(() => {
    if (apps === null || hubId === null) return
    useAppBuildsStore.getState().retain(pluginApps(apps).map(({ addonId, app, assets }) => pluginRefOf({ hubId, addonId, entry: app.entry, assets, platform: Platform.OS, serverUrl: '', token: null }).family))
  }, [apps, hubId])

  const known = apps !== null
  useEffect(() => {
    if (!active || !known || hubId === null) return undefined
    const timer = setInterval(() => reach.current.refetch(), APP_BUILDS_RECHECK_MS)
    return () => clearInterval(timer)
  }, [active, known, hubId])

  useEffect(() => {
    if (!active || apps === null || hubId === null) return undefined
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const deps: AppBuildUpdaterDeps = {
      held: phoneBuilds(),
      hostApi: HOST_API,
      alive: () => alive,
      report: useAppBuildsStore.getState().report,
      refOf: ({ addonId, app, assets }) => pluginRefOf({ hubId, addonId, entry: app.entry, assets, platform: Platform.OS, serverUrl: reach.current.serverUrl ?? '', token: reach.current.token }),
      download: (ref) => downloadOnce(ref, (uri, headers, signal) => fetchPluginText(uri, ref, headers, fetch, signal)),
      backoff,
      busy: isPersonBusy,
      digest: sha256Hex,
      moved: () => reach.current.refetch(),
      confirm: ({ addonId, app }, ref, source) =>
        verifyBuild(ref, source, {
          digest: sha256Hex,
          canAlwaysHash: true,
          ask: ({ build }) => confirmBuild({ addonId, appId: app.id, platform: Platform.OS }, build, () => fetchAppInfos(controller.getSystem()?.trpcClient)),
        }),
    }
    const round = async (): Promise<void> => {
      const complete = await updateAppBuilds(apps, deps)
      // Something did not arrive: the list may not move again for hours, so this round comes back by itself.
      if (alive && !complete) timer = setTimeout(start, isPersonBusy() ? APP_BUILDS_BUSY_MS : APP_BUILDS_RECHECK_MS)
    }
    const start = (): void => {
      previous.current = previous.current.then(() => (alive ? round() : undefined)).catch((e: unknown) => {
        log.warn('plugin', 'the background check of the apps stopped', { error: e instanceof Error ? e.message : String(e) })
      })
    }
    timer = setTimeout(start, APP_BUILDS_CHECK_DELAY_MS)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [active, apps, hubId, controller, backoff])

  return null
}
