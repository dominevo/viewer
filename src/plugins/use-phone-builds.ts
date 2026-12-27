/** What this phone holds of each hub app, for the screens that name versions (Settings → Versions, About this app). */
import { useEffect, useState } from 'react'
import { Platform } from 'react-native'

import { useServer } from '../app/ServerProvider.js'
import type { AppInfo } from '../apps/app-catalog.js'
import { log } from '../lib/logger.js'
import { pluginApps } from './app-build-updater.js'
import { useAppBuildsStore, type AppBuildPhase } from './app-builds-store.js'
import type { HeldBuild } from './held-builds.js'
import { phoneBuilds } from './phone-builds.js'
import { pluginRefOf } from './plugin-ref.js'

export interface PhoneBuild extends HeldBuild {
  readonly phase: AppBuildPhase
  /** The copy that runs is the build the hub's list names. */
  readonly listed: boolean
}

const NONE: Readonly<Record<string, PhoneBuild>> = {}

/** By app id. An app is absent until its copies were read; in a browser every app is. */
export function usePhoneBuilds(apps: readonly AppInfo[]): Readonly<Record<string, PhoneBuild>> {
  const { server } = useServer()
  const hubId = server?.id ?? null
  // Read again whenever the background check reports: what it stored is on disk by then.
  const reported = useAppBuildsStore((s) => s.byFamily)
  const [builds, setBuilds] = useState(NONE)
  useEffect(() => {
    if (Platform.OS === 'web' || hubId === null) return undefined
    let alive = true
    const read = async (): Promise<void> => {
      const entries: [string, PhoneBuild][] = []
      for (const { addonId, app, assets } of pluginApps(apps)) {
        const { family, formerly, build, identified } = pluginRefOf({ hubId, addonId, appId: app.id, entry: app.entry, assets, platform: Platform.OS, serverUrl: '', token: null })
        await phoneBuilds().rehome(formerly, family)
        const held = await phoneBuilds().inspect(family)
        entries.push([app.id, { ...held, listed: identified && held.running === build, phase: reported[family]?.phase ?? 'idle' }])
      }
      if (alive) setBuilds(Object.fromEntries(entries))
    }
    void read().catch((e: unknown) => log.warn('plugin', 'the app copies on this phone could not be read', { error: String(e) }))
    return () => {
      alive = false
    }
  }, [apps, hubId, reported])
  return builds
}
