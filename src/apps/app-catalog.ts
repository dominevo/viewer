/**
 * app-catalog — the apps the shell may offer, as pure rules over the answer of
 * `apps.listApps` (D1096).
 *
 * No app id is spelled here: an app exists because the hub listed it. The app the
 * shell draws itself (the native Viewer) is the one whose ENTRY says so — a
 * `native` entry, or a web entry at the viewer's own mount — never one picked by
 * name. An app is absent only from a list that ANSWERED (D315): pending and a
 * failed read are their own states.
 */
import type { AppAuthor, AppBuildSignature, AppDeclaration as WireAppDeclaration, AppEntry, AppLabel, AppNavItem, AppNavSection } from '@dominevo/types'
import type { UpdateTrack } from '../app/update-track.js'
import type { ViewerFeatureId } from '../hooks/viewer-features.js'

import { isRecord } from '../data/cap-query.js'
import { parseSignature } from '../plugins/build-proof.js'
import { parseAcceptsTargets } from './accepts-targets.js'
import { parseAcceptsFiles, type AcceptsFiles } from '../share/accepts-files.js'

/**
 * An app's icon, as `AppDeclaration.icon` in `@dominevo/types` (server 0.1.24+,
 * `app-source.cap.ts`): a glyph NAME, or an image the providing addon ships (served at
 * `/api/addon-assets/<addonId>/<asset>`; `darkAsset` for a dark surface). Defined here
 * because the pinned types release still declares the old string form.
 */
export type AppIcon =
  | { readonly kind: 'glyph'; readonly name: string }
  | { readonly kind: 'image'; readonly asset: string; readonly darkAsset?: string }

/** The glyph an app gets when its icon cannot be read: an icon never hides an app. */
export const DEFAULT_APP_ICON: AppIcon = { kind: 'glyph', name: 'layers' }

/** One build of an app. */
export interface PluginBuildFiles {
  readonly native: string
  readonly web: string
  readonly hostApi: number
  readonly version: string
  /** The host modules the bundle asks for, when it says. */
  readonly nativeModules?: readonly string[]
  /** Who built it, as the hub passes it on. Absent: not signed, or not readable. */
  readonly signature?: AppBuildSignature
}

/** A build the installed app cannot run. */
export interface UnfitBuild {
  readonly version: string
  readonly hostApi: number
  /** The modules it asks for that this app does not have. */
  readonly missing: readonly string[]
  /** It is the build of the entry itself: no build of the app runs here. */
  readonly followed: boolean
}

/**
 * An app the shell runs from a React Native bundle the hub serves (`kind: 'rn-plugin'`, issue
 * planning#908). `native` / `web` are asset paths under `/api/addon-assets/<addonId>/`; `hostApi` is
 * the host contract the bundle was built for; `version` is what a person reads. Defined here because
 * the shell adds what it chose, and reads fields the pinned types release does not have.
 */
export interface RnPluginEntry extends PluginBuildFiles {
  readonly kind: 'rn-plugin'
  /** A second build of the same app, as the hub listed it. Gone once `build-choice.ts` chose. */
  readonly beta?: PluginBuildFiles
  /** The hub lists no stable build: the fields above are the beta's. */
  readonly betaOnly?: true
  /** Which build the fields above are. Set by `build-choice.ts`, as is the rest. */
  readonly track?: UpdateTrack
  /** A better build than the one above, or that very one when none fits, needs a newer version of this app. */
  readonly needsApp?: UnfitBuild
  /** The other build of the app, when this app can run it: for a phone where the one above does not work. */
  readonly fallback?: PluginBuildFiles & { readonly track: UpdateTrack }
  /** Every build this install could follow is withdrawn, and the fields above are of one of them (`withdrawn-builds.ts`). */
  readonly withdrawn?: true
  /** The asset of the stable build, which copies of the app were kept under before they went by app id. */
  readonly home?: string
  /** Takes files from the share sheet (planning#1264). PROPOSED server field: absent or invalid means the app is not offered. */
  readonly acceptsFiles?: AcceptsFiles
}

/** What an app's entry can be: the published kinds, the plugin as the shell reads it. */
export type ShellAppEntry = Exclude<AppEntry, { readonly kind: 'rn-plugin' }> | RnPluginEntry

export type AppDeclaration = Omit<WireAppDeclaration, 'icon' | 'takesSharedSearch' | 'entry'> & {
  readonly icon: AppIcon
  readonly entry: ShellAppEntry
  /** The landing target kinds the app parses (planning#1441). Absent: none declared. */
  readonly acceptsTargets?: readonly string[]
}
/** What the hub says of one file it serves. */
export interface AppAsset {
  /** 64 lowercase hex digits. */
  readonly sha256: string
  readonly bytes: number
}

export interface AppInfo {
  readonly addonId: string
  /** The package the app is published in: part of what a build is signed over. Absent from an older hub. */
  readonly packageName?: string
  /** The key the hub accepted for the author of a package that is not this project's. */
  readonly author?: AppAuthor
  /** The version of the addon that ships the app; absent when the hub predates the field. */
  readonly addonVersion?: string
  /** The app's files by asset path. Absent: a hub that gives no checksums. A path missing from it: a file the hub could not read. */
  readonly assets?: Readonly<Record<string, AppAsset>>
  readonly app: AppDeclaration
}

/** Where the hub serves the viewer web build. A path, not an app id. */
export const VIEWER_WEB_MOUNT = '/viewer/dominevo'

export type AppCatalog =
  | { readonly status: 'pending' }
  | { readonly status: 'unknown' }
  | {
      readonly status: 'answered'
      readonly apps: readonly AppInfo[]
      /** The list is the one kept on the phone, not the hub's: where the hub's own answer stands (`app-list-cache.ts`). */
      readonly saved?: 'pending' | 'unknown'
    }

export interface CatalogQueryResult {
  readonly status: 'pending' | 'error' | 'success'
  readonly data: unknown
}

/** `listApps` as a catalog: no answer yet, an answer that could not be read, or the list. */
export function catalogOf(result: CatalogQueryResult): AppCatalog {
  if (result.status === 'pending') return { status: 'pending' }
  // A refetch that fails keeps the last ANSWERED list: a hiccup must not unmount the app on screen.
  const apps = Array.isArray(result.data) ? parseAppInfos(result.data) : null
  return apps === null ? { status: 'unknown' } : { status: 'answered', apps }
}

const HUB_PENDING: AppCatalog = { status: 'pending' }
const HUB_UNKNOWN: AppCatalog = { status: 'unknown' }

/**
 * What the HUB said, the saved list left out. Every rule that concludes something from an app being ABSENT (leave the
 * app on screen, drop a preference, fall back to a built-in page) reads this: the saved list proves presence only.
 */
export function hubAnswer(catalog: AppCatalog): AppCatalog {
  if (catalog.status !== 'answered' || catalog.saved === undefined) return catalog
  return catalog.saved === 'pending' ? HUB_PENDING : HUB_UNKNOWN
}

/** The catalog to decide on opening `appId`: the saved list when it holds that app as a bundle, else the hub's answer. */
export function catalogToOpen(catalog: AppCatalog, appId: string | null): AppCatalog {
  if (appId === null) return hubAnswer(catalog)
  return findApp(catalog, appId)?.app.entry.kind === 'rn-plugin' ? catalog : hubAnswer(catalog)
}

function str(v: unknown): string | null {
  return typeof v === 'string' ? v : null
}

function parseIcon(raw: unknown): AppIcon {
  if (isRecord(raw)) {
    if (raw.kind === 'glyph') {
      const name = str(raw.name)
      if (name !== null && name !== '') return { kind: 'glyph', name }
    }
    if (raw.kind === 'image') {
      const asset = str(raw.asset)
      const darkAsset = str(raw.darkAsset)
      if (asset !== null && asset !== '') return { kind: 'image', asset, ...(darkAsset !== null && darkAsset !== '' ? { darkAsset } : {}) }
    }
  }
  return DEFAULT_APP_ICON
}

function parseLabel(raw: unknown): AppLabel | null {
  if (!isRecord(raw)) return null
  const key = str(raw.key)
  const fallback = str(raw.fallback)
  return key !== null && key !== '' && fallback !== null ? { key, fallback } : null
}

function parseBuildFiles(raw: unknown): PluginBuildFiles | null {
  if (!isRecord(raw)) return null
  const native = str(raw.native)
  const web = str(raw.web)
  const version = str(raw.version)
  const hostApi = typeof raw.hostApi === 'number' && Number.isInteger(raw.hostApi) ? raw.hostApi : null
  if (native === null || native === '' || web === null || web === '' || version === null || version === '' || hostApi === null) return null
  const nativeModules = Array.isArray(raw.nativeModules) ? raw.nativeModules.filter((name): name is string => typeof name === 'string' && name !== '') : []
  const signature = parseSignature(raw.signature)
  return { native, web, hostApi, version, ...(nativeModules.length > 0 ? { nativeModules } : {}), ...(signature !== null ? { signature } : {}) }
}

function parseEntry(raw: unknown): ShellAppEntry | null {
  if (!isRecord(raw)) return null
  if (raw.kind === 'native') {
    const route = str(raw.route)
    return route === null ? null : { kind: 'native', route }
  }
  if (raw.kind === 'web') {
    const path = str(raw.path)
    if (path === null) return null
    return { kind: 'web', path, auth: raw.auth === 'handoff' ? 'handoff' : 'session-cookie' }
  }
  if (raw.kind === 'addon-page') {
    const pageId = str(raw.pageId)
    return pageId === null ? null : { kind: 'addon-page', pageId }
  }
  if (raw.kind === 'rn-plugin') {
    // A list this app wrote is read again (`app-list-cache.ts`): there the fields of an app with only a beta are the beta's.
    const stable = raw.betaOnly === true ? null : parseBuildFiles(raw)
    // The hub passes the beta on as the addon wrote it: one that cannot be read is none.
    const beta = parseBuildFiles(raw.beta)
    const files = stable ?? beta
    if (files === null) return null
    const acceptsFiles = parseAcceptsFiles(raw.acceptsFiles)
    return { kind: 'rn-plugin', ...files, ...(beta !== null ? { beta } : {}), ...(stable === null ? { betaOnly: true } : {}), ...(acceptsFiles !== null ? { acceptsFiles } : {}) }
  }
  return null
}

function parseReach(raw: unknown): AppDeclaration['reach'] {
  if (isRecord(raw)) {
    if (raw.kind === 'lan-only') return { kind: 'lan-only' }
    if (raw.kind === 'node' && typeof raw.nodeId === 'string') return { kind: 'node', nodeId: raw.nodeId }
  }
  return { kind: 'hub' }
}

function parseNavItem(raw: unknown): AppNavItem | null {
  if (!isRecord(raw)) return null
  const id = str(raw.id)
  const icon = str(raw.icon)
  const path = str(raw.path)
  const label = parseLabel(raw.label)
  if (id === null || icon === null || path === null || label === null) return null
  const keywords = Array.isArray(raw.keywords) ? raw.keywords.filter((k): k is string => typeof k === 'string') : undefined
  return {
    id,
    label,
    icon,
    path,
    ...(raw.adminOnly === true ? { adminOnly: true } : {}),
    ...(keywords !== undefined ? { keywords } : {}),
    ...(typeof raw.badgeKey === 'string' ? { badgeKey: raw.badgeKey } : {}),
    ...(typeof raw.requiresCapability === 'string' ? { requiresCapability: raw.requiresCapability } : {}),
  }
}

function parseSection(raw: unknown): AppNavSection | null {
  if (!isRecord(raw)) return null
  const id = str(raw.id)
  if (id === null || !Array.isArray(raw.items)) return null
  const items = raw.items.map(parseNavItem).filter((i): i is AppNavItem => i !== null)
  return { id, label: parseLabel(raw.label), items }
}

function parseDeclaration(raw: unknown): AppDeclaration | null {
  if (!isRecord(raw)) return null
  const id = str(raw.id)
  const label = parseLabel(raw.label)
  const entry = parseEntry(raw.entry)
  if (id === null || id === '' || label === null || entry === null) return null
  const nav = Array.isArray(raw.nav) ? raw.nav.map(parseSection).filter((s): s is AppNavSection => s !== null) : []
  const settingsRaw = raw.settings
  const settingsPath = isRecord(settingsRaw) ? str(settingsRaw.path) : null
  const settingsLabel = isRecord(settingsRaw) ? parseLabel(settingsRaw.label) : null
  const acceptsTargets = parseAcceptsTargets(raw)
  return {
    id,
    label,
    icon: parseIcon(raw.icon),
    ...(acceptsTargets !== null ? { acceptsTargets } : {}),
    ...(typeof raw.order === 'number' ? { order: raw.order } : {}),
    entry,
    reach: parseReach(raw.reach),
    adminOnly: raw.adminOnly === true,
    nav,
    settings: settingsPath === null ? null : { path: settingsPath, ...(settingsLabel !== null ? { label: settingsLabel } : {}) },
  }
}

const SHA256_HEX = /^[0-9a-f]{64}$/

/** A file whose checksum cannot be read is left out, which is how the hub itself says it could not read it. */
function parseAssets(raw: unknown): AppInfo['assets'] {
  if (!isRecord(raw)) return undefined
  return Object.fromEntries(
    Object.entries(raw).flatMap(([path, asset]): [string, AppAsset][] => {
      if (!isRecord(asset)) return []
      const { sha256, bytes } = asset
      if (typeof sha256 !== 'string' || !SHA256_HEX.test(sha256) || typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes < 0) return []
      return [[path, { sha256, bytes }]]
    }),
  )
}

/** A base64 key of 32 bytes and hex fingerprints, by length alone: whether they hold is the signature check's to say. */
function parseAuthor(raw: unknown): AppAuthor | null {
  if (!isRecord(raw)) return null
  const { acceptedKey, fingerprint, pendingFingerprint } = raw
  if (typeof acceptedKey !== 'string' || acceptedKey.length !== 44 || typeof fingerprint !== 'string' || !SHA256_HEX.test(fingerprint)) return null
  return { acceptedKey, fingerprint, ...(typeof pendingFingerprint === 'string' && SHA256_HEX.test(pendingFingerprint) ? { pendingFingerprint } : {}) }
}

/** The list as the hub sent it, field by field; `null` when it is not a list at all. */
export function parseAppInfos(raw: unknown): readonly AppInfo[] | null {
  if (!Array.isArray(raw)) return null
  const infos: AppInfo[] = []
  for (const entry of raw) {
    if (!isRecord(entry)) continue
    const addonId = str(entry.addonId)
    const app = parseDeclaration(entry.app)
    const addonVersion = str(entry.addonVersion)
    const assets = parseAssets(entry.assets)
    const packageName = str(entry.packageName)
    const author = parseAuthor(entry.author)
    const publisher = { ...(packageName !== null && packageName !== '' ? { packageName } : {}), ...(author !== null ? { author } : {}) }
    if (addonId !== null && app !== null) infos.push({ addonId, ...publisher, ...(addonVersion !== null && addonVersion !== '' ? { addonVersion } : {}), ...(assets !== undefined ? { assets } : {}), app })
  }
  return infos
}

/**
 * Whether the shell draws this app itself (the native Viewer): the web entry at the viewer's own
 * mount, the way the hub declares it. Any native entry is another app with its own route (see
 * {@link nativeRouteOf}).
 */
export function isHostedEntry(entry: ShellAppEntry): boolean {
  return entry.kind === 'web' && entry.path.replace(/\/+$/, '') === VIEWER_WEB_MOUNT
}

/**
 * A web app: one the shell draws a frame around (a framed page or a plugin), as opposed to a
 * native-route app and the hosted Viewer itself. The shell's web strip is drawn exactly for these.
 */
export function isWebApp(info: AppInfo | null): info is AppInfo {
  return info !== null && info.app.entry.kind !== 'native' && !isHostedEntry(info.app.entry)
}

/** The viewer route a native app opens on; `null` for any other entry. */
export function nativeRouteOf(entry: ShellAppEntry): string | null {
  return entry.kind === 'native' ? entry.route : null
}

/** The app the shell hosts, once the list answered. */
export function hostedAppOf(catalog: AppCatalog): AppInfo | null {
  if (catalog.status !== 'answered') return null
  return catalog.apps.find((info) => isHostedEntry(info.app.entry)) ?? null
}

/** An app by id, from an answered list. */
export function findApp(catalog: AppCatalog, appId: string): AppInfo | null {
  if (catalog.status !== 'answered') return null
  return catalog.apps.find((info) => info.app.id === appId) ?? null
}

/** The hub's order, then label: what the drawer lists. */
export function orderApps(apps: readonly AppInfo[]): readonly AppInfo[] {
  return [...apps].sort((a, b) => (a.app.order ?? 1000) - (b.app.order ?? 1000) || a.app.label.fallback.localeCompare(b.app.label.fallback))
}

/**
 * The viewer feature that gates a native route family. An app declaration has no
 * feature field, so the shell hides a native-route app whose route belongs to a
 * family listed here when the session lacks that feature — the same check
 * `FeatureRouteGate` makes when the route itself is opened.
 */
export const FEATURE_GATED_ROUTE_FAMILIES: Readonly<Record<string, ViewerFeatureId>> = { '/media': 'media.library', '/calendar': 'calendars.view' }

function gatingFeature(entry: ShellAppEntry): ViewerFeatureId | null {
  if (entry.kind !== 'native') return null
  const route = entry.route.split(/[?#]/, 1)[0] ?? entry.route
  for (const [family, feature] of Object.entries(FEATURE_GATED_ROUTE_FAMILIES)) {
    if (route === family || route.startsWith(`${family}/`)) return feature
  }
  return null
}

/** The route family of the household walkie-talkie: it exists only on a device that can join the channel (planning#1305). */
export const INTERCOM_ROUTE_FAMILY = '/intercom'

/**
 * Every route family a native-route app opens on (`/media`, `/calendar`, `/intercom`). The shell frame
 * declares each one (viewer-app.ts) and a spec walks this list, so a new native app cannot ship without its bar.
 */
export const NATIVE_APP_ROUTE_FAMILIES: readonly string[] = [...Object.keys(FEATURE_GATED_ROUTE_FAMILIES), INTERCOM_ROUTE_FAMILY]

/** What THIS device can run, as opposed to what the session may use. */
export interface DeviceSupport {
  readonly walkie: boolean
}

/** The app id of the Intercom: a bundle entry (`rn-plugin`) names no route, so the id is what identifies it (planning#1475). */
const INTERCOM_APP_ID = 'intercom'

function isIntercomApp({ app: { id, entry } }: AppInfo): boolean {
  if (entry.kind === 'rn-plugin') return id === INTERCOM_APP_ID
  if (entry.kind !== 'native') return false
  const route = entry.route.split(/[?#]/, 1)[0] ?? entry.route
  return route === INTERCOM_ROUTE_FAMILY || route.startsWith(`${INTERCOM_ROUTE_FAMILY}/`)
}

/** Drops an app this device cannot run, built in or served by the hub: the Intercom where the walkie is not available (Android, web, .dev). */
export function filterAppsByDevice(catalog: AppCatalog, support: DeviceSupport): AppCatalog {
  if (catalog.status !== 'answered' || support.walkie) return catalog
  const apps = catalog.apps.filter((info) => !isIntercomApp(info))
  return apps.length === catalog.apps.length ? catalog : { ...catalog, apps }
}

/** Drops the apps whose native route needs a feature the session does not hold. */
export function filterAppsByFeature(catalog: AppCatalog, granted: readonly ViewerFeatureId[]): AppCatalog {
  if (catalog.status !== 'answered') return catalog
  const apps = catalog.apps.filter((info) => {
    const feature = gatingFeature(info.app.entry)
    return feature === null || granted.includes(feature)
  })
  return apps.length === catalog.apps.length ? catalog : { ...catalog, apps }
}
