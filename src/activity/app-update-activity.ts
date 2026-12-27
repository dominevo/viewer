/**
 * app-update-activity — what a restart will apply, told through the Activity: the
 * app's own update and the newer copies of the hub's apps, in ONE row with one restart.
 *
 * The update is no longer a modal: it is a row that shows the download, ends
 * with "Restart now", and can be dismissed ("later"). This file holds the
 * pure translation from what `expo-updates` and the app copies on the phone
 * (`plugins/app-builds-store.ts`) report to that row, and the two
 * things the row can do. The bridge that feeds it lives in
 * `app/AppUpdateActivityBridge.tsx`.
 */
import * as Updates from 'expo-updates'

import { splitPluginVersion } from '../apps/app-versions.js'
import { reloadRuntimeForUpdate } from '../lib/reload-runtime.js'
import type { ReadyAppUpdate } from '../plugins/app-builds-store.js'
import type { AppUpdateDraft, ReadyUpdate } from './activity-model.js'

/** What the native update state machine reports for an error: a plain object
 *  with a `message`, NOT an `Error` instance, and `null` — not `undefined` —
 *  when there is none (the iOS context is a Swift dictionary whose nil values
 *  cross the bridge as null). 1.0.678 compared with `!== undefined`, took that
 *  null for a failure and threw `null.message` from the bridge's effect on
 *  every launch: the root boundary drew before the first connect. */
export type UpdateErrorLike = { readonly message?: unknown } | null | undefined

/** The slice of `Updates.useUpdates()` the row depends on. */
export interface AppUpdateStatus {
  readonly isChecking: boolean
  readonly isDownloading: boolean
  readonly isUpdatePending: boolean
  readonly downloadProgress: number | undefined
  readonly checkError: UpdateErrorLike
  readonly downloadError: UpdateErrorLike
  /** `downloadedUpdate.manifest`, as the native side hands it over. */
  readonly downloadedManifest?: unknown
}

function field(value: unknown, name: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, name) : undefined
}

/** The version an update says it is (the app config inside its manifest); `null` when it says none. */
export function updateVersionOf(manifest: unknown): string | null {
  const version = field(field(field(manifest, 'extra'), 'expoClient'), 'version')
  return typeof version === 'string' && version !== '' ? version : null
}

/**
 * What the row says now, or `null` for no row. A check is shown only when the
 * operator asked for it (Settings): the launch check merely looking, or failing
 * offline, is not news and must not light the Activity button on every start.
 * Something ready to apply wins over a check or a failure of the app's own update:
 * the restart is what the operator can act on.
 */
export function appUpdateDraft(status: AppUpdateStatus, manual: boolean, apps: readonly ReadyAppUpdate[] = []): AppUpdateDraft | null {
  const downloadFailed = hasError(status.downloadError)
  if (status.isDownloading && !downloadFailed) {
    return { state: 'downloading', progress: status.downloadProgress ?? null, updates: [], error: null }
  }
  const itself: readonly ReadyUpdate[] = status.isUpdatePending && !downloadFailed ? [{ label: null, version: updateVersionOf(status.downloadedManifest) }] : []
  const updates: readonly ReadyUpdate[] = [...itself, ...apps.map(({ version, ...app }) => ({ ...app, version: version === null ? null : splitPluginVersion(version).version }))]
  if (updates.length > 0) return { state: 'ready', progress: null, updates, error: null }
  if (hasError(status.downloadError)) return failed(status.downloadError)
  if (manual && hasError(status.checkError)) return failed(status.checkError)
  if (manual && status.isChecking) return { state: 'checking', progress: null, updates: [], error: null }
  return null
}

function hasError(error: UpdateErrorLike): error is { readonly message?: unknown } {
  return typeof error === 'object' && error !== null
}

function failed(error: { readonly message?: unknown }): AppUpdateDraft {
  const message = typeof error.message === 'string' && error.message !== '' ? error.message : null
  return { state: 'failed', progress: null, updates: [], error: message }
}

/** "Restart now" — the one door, so the exit marker and the native drain happen. */
export function restartForUpdate(): Promise<void> {
  return reloadRuntimeForUpdate('activity')
}

// ── Asking the update server ────────────────────────────────────────────────

export type UpdateCheckOutcome = 'disabled' | 'up-to-date' | 'downloaded' | 'failed'

// Sticky for the session: once the operator asked, a failure stays visible.
let manualRequested = false

/** Whether the operator asked for a check (Settings) this session. */
export function isManualCheckRequested(): boolean {
  return manualRequested
}

/**
 * Ask the update server and fetch what is there. The result is shown by the
 * Activity bridge (it watches `useUpdates`); the return value is only for the
 * caller that must say "up to date" or "disabled", which have no row.
 */
export async function runUpdateCheck(manual: boolean): Promise<UpdateCheckOutcome> {
  if (!Updates.isEnabled) return 'disabled'
  if (manual) manualRequested = true
  try {
    const check = await Updates.checkForUpdateAsync()
    if (!check.isAvailable) return 'up-to-date'
    await Updates.fetchUpdateAsync()
    return 'downloaded'
  } catch {
    // Offline or a malformed manifest: `useUpdates` reports it as checkError /
    // downloadError, and the row shows it when the operator asked.
    return 'failed'
  }
}
