/** Asks the hub which build of an app it lists NOW: the second half of a download (`BuildVerdict`). */
import type { AppInfo } from '../apps/app-catalog.js'
import { log } from '../lib/logger.js'
import { buildIdOf, type BuildVerdict } from './plugin-loader.js'

export interface ListedApp {
  readonly addonId: string
  readonly appId: string
}

export async function confirmBuild(app: ListedApp, build: string, readApps: () => Promise<readonly AppInfo[]>): Promise<BuildVerdict> {
  try {
    const entry = (await readApps()).find((info) => info.addonId === app.addonId && info.app.id === app.appId)?.app.entry
    return entry?.kind === 'rn-plugin' && buildIdOf(entry) === build ? 'same' : 'changed'
  } catch (e) {
    log.info('plugin', 'the hub did not say which build it lists', { app: app.appId, error: e instanceof Error ? e.message : String(e) })
    return 'unknown'
  }
}
