/** Whether what a download brought is the build it was asked as (planning#909). */
import { log } from '../lib/logger.js'
import type { BuildVerdict, PluginRef } from './plugin-loader.js'

export interface BuildCheck {
  readonly digest: (source: string) => Promise<string>
  /** Asks the hub which build it lists now: all there is when it gives no checksum. */
  readonly ask: (ref: PluginRef) => Promise<BuildVerdict>
  /** A browser on a plain-http page cannot hash: there the hub is asked instead. A phone always can. */
  readonly canAlwaysHash: boolean
}

export async function verifyBuild(ref: PluginRef, source: string, { digest, ask, canAlwaysHash }: BuildCheck): Promise<BuildVerdict> {
  if (ref.sha256 === null) return ask(ref)
  try {
    return (await digest(source)) === ref.sha256 ? 'same' : 'changed'
  } catch (e) {
    log.info('plugin', 'a downloaded bundle could not be hashed', { key: ref.cacheKey, error: e instanceof Error ? e.message : String(e) })
    return canAlwaysHash ? 'unknown' : ask(ref)
  }
}
