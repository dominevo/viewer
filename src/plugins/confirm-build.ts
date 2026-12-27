/** Asks the hub which build of an app it lists NOW: the second half of a download without a checksum (`BuildVerdict`). */
import type { AppInfo } from '../apps/app-catalog.js'
import { log } from '../lib/logger.js'
import { listedBuildOf, type BuildVerdict } from './plugin-loader.js'

export interface ListedApp {
  readonly addonId: string
  readonly appId: string
  readonly platform: string
}

export async function confirmBuild(app: ListedApp, build: string, readApps: () => Promise<readonly AppInfo[]>): Promise<BuildVerdict> {
  try {
    const info = (await readApps()).find((listed) => listed.addonId === app.addonId && listed.app.id === app.appId)
    if (info?.app.entry.kind !== 'rn-plugin') return 'changed'
    const listed = listedBuildOf(info.app.entry, info.assets, app.platform)
    if (!listed.identified) return 'unknown'
    return listed.build === build ? 'same' : 'changed'
  } catch (e) {
    log.info('plugin', 'the hub did not say which build it lists', { app: app.appId, error: e instanceof Error ? e.message : String(e) })
    return 'unknown'
  }
}
