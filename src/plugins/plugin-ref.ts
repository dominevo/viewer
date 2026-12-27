/**
 * plugin-ref — which build of an app a phone or a browser asks for, and under which name its copy is kept
 * (planning#909). Pure.
 */
import type { AppInfo } from '../apps/app-catalog.js'
import { addonAssetRequest } from '../apps/app-icons.js'
import { buildKey } from './held-index.js'

export interface PluginRef {
  /** `hub|addon|asset` — what a cached bundle is a version OF; older versions of one family are evicted. */
  readonly family: string
  /** Which build of it the hub lists ({@link listedBuildOf}). */
  readonly build: string
  /** What the hub calls that build; a label, never compared. */
  readonly version: string
  /** The checksum of its bytes, from a hub that gives one. */
  readonly sha256: string | null
  /** The size of the file, from a hub that gives one. */
  readonly bytes: number | null
  /** `false`: the hub could not read the file, so nothing says which build it is. Never an update. */
  readonly identified: boolean
  /** `<family>@<build>` — a new build is a new key. */
  readonly cacheKey: string
  readonly request: { readonly uri: string; readonly headers?: Record<string, string> }
  /** The host API the app entry declares. */
  readonly hostApi: number
}

/**
 * The file of every build has one address, so what a download brought is not the listed build for sure: an update in
 * between would store the new bytes under the old name. Its checksum tells, and with a hub that gives none, whether
 * the build is still listed AFTERWARDS. `unknown`: nothing said it.
 */
export type BuildVerdict = 'same' | 'changed' | 'unknown'

type EntryFiles = { readonly native: string; readonly web: string; readonly version: string }

const assetOf = (entry: EntryFiles, platform: string): string => (platform === 'web' ? entry.web : entry.native)

/**
 * What identifies the build the hub lists for a platform: the only place that decides it. The checksum of its bytes
 * where the hub gives checksums (equal bytes are then one copy, whatever the version says), the version where it gives none.
 */
export function listedBuildOf(entry: EntryFiles, assets: AppInfo['assets'], platform: string): Pick<PluginRef, 'build' | 'version' | 'sha256' | 'bytes' | 'identified'> {
  const asset = assets?.[assetOf(entry, platform)]
  const sha256 = asset?.sha256 ?? null
  return { build: sha256 ?? entry.version, version: entry.version, sha256, bytes: asset?.bytes ?? null, identified: assets === undefined || sha256 !== null }
}

/** What to download for this platform, and under which cache key (per hub, per addon, per asset, per version). */
export function pluginRefOf(input: {
  readonly hubId: string
  readonly addonId: string
  readonly entry: EntryFiles & { readonly hostApi: number }
  readonly assets: AppInfo['assets']
  readonly platform: string
  readonly serverUrl: string
  readonly token: string | null
}): PluginRef {
  const { hubId, addonId, entry, assets, platform, serverUrl, token } = input
  const asset = assetOf(entry, platform)
  const family = `${hubId}|${addonId}|${asset}`
  const listed = listedBuildOf(entry, assets, platform)
  return {
    family,
    ...listed,
    cacheKey: buildKey(family, listed.build),
    request: addonAssetRequest(platform, serverUrl, addonId, asset, token),
    hostApi: entry.hostApi,
  }
}
