/**
 * update-state — what the "Viewer bundle" row of Settings → About says, as pure rules over what
 * `expo-updates` reports (planning#1229), and the two actions the row offers: check now, and
 * re-download (fetch the bundle again, then restart into it). No React, no native module: the
 * `expo-updates` calls are injected, so every branch is a spec.
 *
 * A failure names its reason (the message `expo-updates` gave); a state that cannot be known (updates
 * disabled on a dev client) says so instead of reading "up to date".
 */
import type { UpdateErrorLike } from '../../activity/app-update-activity.js'

/** The slice of `Updates.useUpdates()` / `Updates.isEnabled` the row depends on. */
export interface UpdatesFlags {
  readonly isEnabled: boolean
  readonly isChecking: boolean
  readonly isDownloading: boolean
  readonly isUpdatePending: boolean
  readonly isUpdateAvailable: boolean
  readonly downloadProgress: number | undefined
  readonly checkError: UpdateErrorLike
  readonly downloadError: UpdateErrorLike
}

export type BundleState =
  /** Updates are off here (a dev client): nothing to check, nothing to say about being current. */
  | { readonly kind: 'disabled' }
  | { readonly kind: 'checking' }
  | { readonly kind: 'downloading'; readonly progress: number | null }
  /** Downloaded; applied by a restart. */
  | { readonly kind: 'restart' }
  /** The server has a newer bundle that is not downloaded yet. */
  | { readonly kind: 'available' }
  | { readonly kind: 'failed'; readonly reason: string | null }
  | { readonly kind: 'upToDate' }

function reasonOf(error: UpdateErrorLike): string | null {
  if (typeof error !== 'object' || error === null) return null
  const message = error.message
  return typeof message === 'string' && message !== '' ? message : null
}

const present = (error: UpdateErrorLike): boolean => typeof error === 'object' && error !== null

/** A failure outranks the rest: a download that broke is not "downloading". */
export function bundleState(flags: UpdatesFlags): BundleState {
  if (!flags.isEnabled) return { kind: 'disabled' }
  if (present(flags.downloadError)) return { kind: 'failed', reason: reasonOf(flags.downloadError) }
  if (flags.isDownloading) return { kind: 'downloading', progress: flags.downloadProgress ?? null }
  if (flags.isUpdatePending) return { kind: 'restart' }
  if (present(flags.checkError)) return { kind: 'failed', reason: reasonOf(flags.checkError) }
  if (flags.isChecking) return { kind: 'checking' }
  if (flags.isUpdateAvailable) return { kind: 'available' }
  return { kind: 'upToDate' }
}

/** The `expo-updates` calls the actions make. */
export interface UpdatesCalls {
  readonly checkForUpdateAsync: () => Promise<{ readonly isAvailable: boolean }>
  readonly fetchUpdateAsync: () => Promise<unknown>
  /** The ONE restart door (`reloadRuntimeForUpdate`), so the exit marker and the native drain happen. */
  readonly reload: () => Promise<void>
}

export type ActionOutcome =
  | { readonly kind: 'done'; readonly available: boolean }
  | { readonly kind: 'failed'; readonly reason: string | null }

function failure(e: unknown): ActionOutcome {
  return { kind: 'failed', reason: e instanceof Error && e.message !== '' ? e.message : null }
}

/** Ask the update server. A newer bundle is only reported: fetching it is "Re-download" or the launch check. */
export async function checkNow(calls: UpdatesCalls): Promise<ActionOutcome> {
  try {
    const check = await calls.checkForUpdateAsync()
    return { kind: 'done', available: check.isAvailable }
  } catch (e) {
    return failure(e)
  }
}

/** Restart into the bundle already downloaded. A restart that throws is told, not dropped. */
export async function restartNow(calls: UpdatesCalls): Promise<ActionOutcome> {
  try {
    await calls.reload()
    return { kind: 'done', available: false }
  } catch (e) {
    return failure(e)
  }
}

/** Fetch the bundle again, then restart into it. A failed fetch restarts nothing. */
export async function redownload(calls: UpdatesCalls): Promise<ActionOutcome> {
  try {
    await calls.fetchUpdateAsync()
  } catch (e) {
    return failure(e)
  }
  try {
    await calls.reload()
    return { kind: 'done', available: false }
  } catch (e) {
    return failure(e)
  }
}
