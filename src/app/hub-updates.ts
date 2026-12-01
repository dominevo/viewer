/**
 * hub-updates — the pure rules of "Updates from the hub" (planning#821).
 *
 * When the hidden setting is ON, the app asks the ACTIVE hub for JS updates
 * instead of EAS: expo-updates is told, at runtime, to use
 * `<hub>/viewer/dominevo/_updates/manifest` as its update URL. When it is OFF the
 * override is cleared and the build-time EAS URL answers again.
 *
 * Nothing here touches a native module (the node-env suite loads it as is); the
 * native calls are in `hub-updates-native.ts`, the mount point in
 * `HubUpdatesBridge.tsx`.
 */

/** Where a hub serves the Expo Updates v1 manifest (relative to its origin). */
export const HUB_UPDATES_MANIFEST_PATH = '/viewer/dominevo/_updates/manifest'

/** What `Updates.setUpdateURLAndRequestHeadersOverride` takes. */
export interface UpdateUrlOverride {
  readonly updateUrl: string
  readonly requestHeaders: Readonly<Record<string, string>>
}

export type HubUpdatesFallbackReason = 'off' | 'no-hub' | 'bad-url'

/** What the app should do about the update source. */
export type HubUpdatesPlan =
  | { readonly kind: 'hub'; readonly override: UpdateUrlOverride }
  | { readonly kind: 'eas'; readonly reason: HubUpdatesFallbackReason }

export interface HubUpdatesInput {
  /** The device setting. */
  readonly enabled: boolean
  /** The active server's stored address, or `null` with none selected. */
  readonly serverUrl: string | null | undefined
}

/**
 * The manifest URL for a hub address, or `null` when the address cannot serve
 * one (not http(s), or no host). Trailing slashes are dropped; a path prefix in
 * the address (a hub behind a reverse proxy) is kept.
 */
export function hubUpdateManifestUrl(serverUrl: string | null | undefined): string | null {
  if (typeof serverUrl !== 'string') return null
  const trimmed = serverUrl.trim().replace(/\/+$/, '')
  if (trimmed === '') return null
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return null
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
  if (parsed.host === '' || parsed.search !== '' || parsed.hash !== '') return null
  return `${trimmed}${HUB_UPDATES_MANIFEST_PATH}`
}

/**
 * The decision. ON without a usable hub answers EAS, not a half override: an
 * override to nowhere would leave the app asking a dead address for updates.
 * No auth header: the manifest route is public, and the override is persisted
 * natively (UserDefaults / SharedPreferences) and never refreshed, so a token
 * there would be a stored credential that goes stale.
 */
export function planHubUpdates(input: HubUpdatesInput): HubUpdatesPlan {
  if (!input.enabled) return { kind: 'eas', reason: 'off' }
  if (input.serverUrl === null || input.serverUrl === undefined || input.serverUrl.trim() === '') {
    return { kind: 'eas', reason: 'no-hub' }
  }
  const updateUrl = hubUpdateManifestUrl(input.serverUrl)
  if (updateUrl === null) return { kind: 'eas', reason: 'bad-url' }
  return { kind: 'hub', override: { updateUrl, requestHeaders: {} } }
}

/** Two plans that need no second native call (the token alone does not count). */
export function samePlanTarget(a: HubUpdatesPlan | null, b: HubUpdatesPlan): boolean {
  if (a === null || a.kind !== b.kind) return false
  if (a.kind === 'hub' && b.kind === 'hub') return a.override.updateUrl === b.override.updateUrl
  return true
}

export type HubUpdatesAction = 'apply' | 'clear' | 'none'

/**
 * What to do NOW. `applied` is the hub target this session already installed;
 * `overrideStored` is whether a native override is known to be saved (persisted
 * flag). A switched-off app clears once, and only when one was saved: with
 * nothing set it never calls the native module (a dev or preview build would
 * warn on every launch).
 */
export function decideHubUpdatesAction(
  plan: HubUpdatesPlan,
  applied: HubUpdatesPlan | null,
  overrideStored: boolean,
): HubUpdatesAction {
  if (plan.kind === 'hub') return samePlanTarget(applied, plan) ? 'none' : 'apply'
  return overrideStored ? 'clear' : 'none'
}

export interface UpdateStateInput {
  /** `Updates.isEnabled`. */
  readonly updatesEnabled: boolean
  readonly isEmbeddedLaunch: boolean
  readonly updateId: string | null | undefined
  readonly runtimeVersion: string | null | undefined
  readonly plan: HubUpdatesPlan
}

export type UpdateSource = 'hub' | 'eas' | 'disabled'

export interface UpdateState {
  readonly source: UpdateSource
  /** The hub the updates come from (`source: 'hub'`), for display. */
  readonly hubManifestUrl: string | null
  readonly embedded: boolean
  readonly updateId: string | null
  readonly runtime: string | null
}

/** The facts the setting row shows: where updates come from and what runs now. */
export function describeUpdateState(input: UpdateStateInput): UpdateState {
  const source: UpdateSource = !input.updatesEnabled ? 'disabled' : input.plan.kind === 'hub' ? 'hub' : 'eas'
  return {
    source,
    hubManifestUrl: input.plan.kind === 'hub' ? input.plan.override.updateUrl : null,
    embedded: input.isEmbeddedLaunch,
    updateId: input.updateId ?? null,
    runtime: input.runtimeVersion ?? null,
  }
}
