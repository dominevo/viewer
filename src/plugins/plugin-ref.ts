/**
 * plugin-ref — which build of an app a phone or a browser asks for, and under which name its copy is kept
 * (planning#909). Pure.
 */
import type { AppInfo, PluginBuildFiles, RnPluginEntry, UnfitBuild } from '../apps/app-catalog.js'
import { addonAssetRequest } from '../apps/app-icons.js'
import type { SignedBuild } from './build-proof.js'
import type { AppPublisher } from './build-signature.js'
import { buildKey } from './held-index.js'

export interface PluginRef {
  /**
   * What a cached bundle is a build OF; older builds of one family are evicted. On a phone `hub|addon|app:<id>`: both
   * tracks of an app are one family whatever their files are called, so bytes held as beta are held as stable. In a
   * browser, which follows one track, `hub|addon|asset`.
   */
  readonly family: string
  /** Where a phone kept the copies of this app before: `hub|addon|asset` of its stable build. */
  readonly formerly: string
  /** The beta build. */
  readonly beta: boolean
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
  /** The other build of the app, for a phone where this one does not work. */
  readonly fallback: PluginRef | null
  /** This app cannot run it: the host modules it asks for that are not here, or a higher host API. */
  readonly unfit: Pick<UnfitBuild, 'hostApi' | 'missing'> | null
  /** It is withdrawn: it is neither fetched nor opened. */
  readonly withdrawn: boolean
  /** What its signature speaks for. */
  readonly signed: SignedBuild
  /** Who publishes the app, as the hub says now: what the signature is held against. */
  readonly publisher: AppPublisher
}

/**
 * The file of every build has one address, so what a download brought is not the listed build for sure: an update in
 * between would store the new bytes under the old name. Its checksum tells, and with a hub that gives none, whether
 * the build is still listed AFTERWARDS. `unknown`: nothing said it.
 */
export type BuildVerdict = 'same' | 'changed' | 'unknown'

type EntryFiles = Pick<PluginBuildFiles, 'native' | 'web' | 'version'>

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

/** What to download for this platform, and under which cache key (per hub, per addon, per app, per build). */
export function pluginRefOf(input: {
  readonly hubId: string
  readonly addonId: string
  readonly appId: string
  readonly entry: PluginBuildFiles & Pick<RnPluginEntry, 'track' | 'home' | 'needsApp' | 'fallback' | 'withdrawn'>
  readonly assets: AppInfo['assets']
  readonly packageName?: AppInfo['packageName']
  readonly author?: AppInfo['author']
  readonly platform: string
  readonly serverUrl: string
  readonly token: string | null
}): PluginRef {
  const { hubId, addonId, appId, entry, assets, platform, serverUrl, token } = input
  const asset = assetOf(entry, platform)
  const byAsset = (path: string): string => `${hubId}|${addonId}|${path}`
  const family = platform === 'web' ? byAsset(asset) : byAsset(`app:${appId}`)
  const listed = listedBuildOf(entry, assets, platform)
  const digestOf = (path: string): string | null => assets?.[path]?.sha256 ?? null
  return {
    family,
    formerly: byAsset(entry.home ?? asset),
    beta: entry.track === 'beta',
    ...listed,
    cacheKey: buildKey(family, listed.build),
    request: addonAssetRequest(platform, serverUrl, addonId, asset, token),
    hostApi: entry.hostApi,
    fallback: entry.fallback === undefined ? null : pluginRefOf({ ...input, entry: { ...entry.fallback, home: entry.home ?? asset } }),
    unfit: entry.needsApp?.followed === true ? entry.needsApp : null,
    withdrawn: entry.withdrawn === true,
    signed: { addonId, appId, version: entry.version, hostApi: entry.hostApi, nativeSha256: digestOf(entry.native), webSha256: digestOf(entry.web), signature: entry.signature ?? null },
    publisher: { packageName: input.packageName ?? null, author: input.author ?? null },
  }
}
