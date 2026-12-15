/**
 * share-targets — which hub apps the "Send to…" sheet lists for a set of shared files, and where picking one goes.
 */
import type { AppInfo, AppDeclaration, ShellAppEntry } from '../apps/app-catalog.js'
import type { AcceptsFiles } from './accepts-files.js'
import type { SharedManifestEntry } from './share-manifest.js'

/** The query key a plugin reads (`useKitLaunchParams().share`) to find the inbox. */
export const SHARE_PARAM = 'share'

export interface ShareTarget {
  readonly appId: string
  readonly addonId: string
  readonly app: AppDeclaration
  readonly route: string
  /** Names of the files over the app's `maxBytes`; empty when everything fits. */
  readonly tooBig: readonly string[]
  readonly maxBytes: number | null
}

/** The files a limit refuses, by name. A file of unknown size is let through: the hub is the judge of it. */
export function filesOverLimit(files: readonly Pick<SharedManifestEntry, 'name' | 'size'>[], maxBytes: number | undefined): readonly string[] {
  if (maxBytes === undefined) return []
  return files.filter((file) => file.size !== null && file.size > maxBytes).map((file) => file.name)
}

/** The published types' `rn-plugin` entry does not carry the proposed field yet: read it by presence. */
function acceptsOf(entry: ShellAppEntry): AcceptsFiles | undefined {
  return entry.kind === 'rn-plugin' && 'acceptsFiles' in entry ? entry.acceptsFiles : undefined
}

/** The apps that declare `acceptsFiles`, in catalog order, each with the files it would refuse. */
export function shareTargets(apps: readonly AppInfo[], files: readonly Pick<SharedManifestEntry, 'name' | 'size'>[]): readonly ShareTarget[] {
  const targets: ShareTarget[] = []
  for (const info of apps) {
    const accepts = acceptsOf(info.app.entry)
    if (accepts === undefined) continue
    const { route, maxBytes } = accepts
    targets.push({ appId: info.app.id, addonId: info.addonId, app: info.app, route, tooBig: filesOverLimit(files, maxBytes), maxBytes: maxBytes ?? null })
  }
  return targets
}

/** The entry path the plugin opens at: its route with `?share=<inboxId>`. */
export function shareEntryPath(route: string, inboxId: string): string {
  return `${route}?${SHARE_PARAM}=${encodeURIComponent(inboxId)}`
}

/**
 * The app to open without asking: exactly one app takes files AND every file fits it. Zero apps, two or more, or a
 * single app the size limit refuses all keep the sheet, so the person sees the choice (or the reason).
 */
export function soleTarget(targets: readonly ShareTarget[]): ShareTarget | undefined {
  const only = targets.length === 1 ? targets[0] : undefined
  return only !== undefined && only.tooBig.length === 0 ? only : undefined
}
