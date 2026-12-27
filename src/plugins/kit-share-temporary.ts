/**
 * kit-share-temporary — a file by URL into the system share panel, with no copy left behind (host API 31,
 * planning#1577). Behind `useKitShareMedia().shareTemporary`.
 *
 * Phone: the bytes go to a cache folder of this one share, the panel opens, and the folder is deleted when the
 * panel closes: after a share, a cancel or a failure. `sweepTemporaryShares` runs at the next start and clears
 * what an app killed half-way left. Android answers when the person comes back to this app, which can be before the
 * other one has read the file, so there the folder goes a minute after the answer.
 * Browser: the bytes stay in memory, and a browser with no share panel is `unavailable`, never a download. When the
 * panel needs a new tap, the file waits a short while for the next call.
 */
import { Platform } from 'react-native'
import * as FileSystem from 'expo-file-system/legacy'

import { log } from '../lib/logger.js'
import { whileWorking } from '../lib/running-work.js'
import { fileAddress } from './kit-share-file.js'

/**
 * `shared`: the panel opened and closed (a phone does not say whether anything was sent). `cancelled`: the caller's
 * signal, or, in a browser, the person closed the panel. `unavailable`: this device or browser cannot share this
 * file. `needs-tap`: the browser opens its panel only right after a tap, and the copy took longer; the same request
 * again, from a tap within two minutes, shares the bytes that already came. `failed`: the rest.
 */
export type KitShareTemporaryResult = 'shared' | 'cancelled' | 'unavailable' | 'needs-tap' | 'failed'

export interface KitShareProgress {
  readonly receivedBytes: number
  /** `null` when the hub did not say how large the file is. */
  readonly totalBytes: number | null
}

export interface KitShareTemporaryOptions {
  readonly onProgress?: (progress: KitShareProgress) => void
  /** Aborting it stops the copy; once the panel is open it changes nothing. */
  readonly signal?: AbortSignal
}

/** The file `canShare` is asked about; a browser refuses some types. */
export interface KitShareCandidate {
  readonly fileName?: string
  readonly mimeType?: string
}

export interface TemporaryShareTarget {
  readonly url: string
  readonly headers: Record<string, string> | undefined
  readonly fileName: string
  readonly mime: string
}

/** Its own folder: `kit-share/` is emptied by every ordinary share, which would take a copy still in use. */
const TEMPORARY_FOLDER = 'kit-share-temporary/'

/** Android: how long the app that was given the copy has to read it, after the answer. */
const READING_TIME_MS = 60_000

/** The shares whose copy is on the phone now, one being read included. */
const inProgress = new Set<string>()
let nextShare = 0

const temporaryRoot = (): string => `${FileSystem.cacheDirectory ?? ''}${TEMPORARY_FOLDER}`

async function removeFolder(folder: string): Promise<void> {
  try {
    await FileSystem.deleteAsync(folder, { idempotent: true })
  } catch (error) {
    log.warn('kit-share-temporary', 'temporary copy not deleted', { error: error instanceof Error ? error.message : String(error) })
  }
}

async function endShare(folder: string): Promise<void> {
  await removeFolder(folder)
  inProgress.delete(folder)
}

/** App start: delete the copies a killed app left. Leaves a share in progress alone. Never throws. */
export async function sweepTemporaryShares(): Promise<void> {
  if (Platform.OS === 'web' || inProgress.size > 0) return
  await removeFolder(temporaryRoot())
}

/** Whether a share panel exists here for such a file. Always true on a phone. */
export function canShareFile({ fileName = 'file.txt', mimeType = 'text/plain' }: KitShareCandidate = {}): boolean {
  if (Platform.OS !== 'web') return true
  if (typeof navigator === 'undefined' || typeof File === 'undefined' || typeof navigator.share !== 'function') return false
  try {
    return navigator.canShare?.({ files: [new File([], fileName, { type: mimeType })] }) === true
  } catch {
    return false
  }
}

/** The copy, or `null` when the caller cancelled it. */
async function copyToPhone(
  { url, headers }: TemporaryShareTarget,
  target: string,
  { onProgress, signal }: KitShareTemporaryOptions,
): Promise<{ readonly uri: string; readonly status: number } | null> {
  const task = FileSystem.createDownloadResumable(
    url,
    target,
    // FOREGROUND: the default background session aborts the app on iOS 27.
    { headers: headers ?? {}, sessionType: FileSystem.FileSystemSessionType.FOREGROUND },
    ({ totalBytesWritten, totalBytesExpectedToWrite }) =>
      onProgress?.({ receivedBytes: totalBytesWritten, totalBytes: totalBytesExpectedToWrite > 0 ? totalBytesExpectedToWrite : null }),
  )
  if (signal === undefined) return (await task.downloadAsync()) ?? null
  let stop = (): void => undefined
  // The native download may never answer once cancelled, so the cancel answers in its place.
  const cancelled = new Promise<null>((resolve) => {
    stop = () => void task.cancelAsync().catch(() => undefined).then(() => resolve(null))
  })
  signal.addEventListener('abort', stop)
  try {
    return (await Promise.race([task.downloadAsync(), cancelled])) ?? null
  } finally {
    signal.removeEventListener('abort', stop)
  }
}

async function shareOnPhone(target: TemporaryShareTarget, options: KitShareTemporaryOptions): Promise<KitShareTemporaryResult> {
  // Read here, so the web bundle never resolves the native module.
  const Sharing = await import('expo-sharing')
  if (!(await Sharing.isAvailableAsync())) return 'unavailable'
  nextShare += 1
  const folder = `${temporaryRoot()}${Date.now()}-${nextShare}/`
  inProgress.add(folder)
  let handedOver = false
  try {
    await FileSystem.makeDirectoryAsync(folder, { intermediates: true })
    if (isAborted(options.signal)) return 'cancelled'
    const copy = await whileWorking('download', () => copyToPhone(target, fileAddress(folder, target.fileName), options))
    if (copy === null || isAborted(options.signal)) return 'cancelled'
    if (copy.status < 200 || copy.status >= 300) return 'failed'
    // iOS reads the type from the file name; a declared type that disagrees with it makes the module keep a renamed second copy.
    await Sharing.shareAsync(copy.uri, Platform.OS === 'android' ? { mimeType: target.mime } : undefined)
    // Only now: it rejects when the panel never opened, and then no app has the copy. While the panel is up nothing here
    // runs, suspended or not, and the copy stays; an app killed there leaves it to `sweepTemporaryShares`.
    handedOver = true
    return 'shared'
  } finally {
    if (handedOver && Platform.OS === 'android') setTimeout(() => void endShare(folder), READING_TIME_MS)
    else await endShare(folder)
  }
}

/** The body as a `Blob`, counted as it arrives where the browser lets us read it in pieces. */
async function readBody(response: Response, onProgress: KitShareTemporaryOptions['onProgress']): Promise<Blob> {
  const reader = onProgress === undefined ? undefined : response.body?.getReader()
  if (reader === undefined) return response.blob()
  const declared = Number(response.headers.get('content-length'))
  const totalBytes = Number.isFinite(declared) && declared > 0 ? declared : null
  const parts: Uint8Array<ArrayBuffer>[] = []
  let receivedBytes = 0
  for (let piece = await reader.read(); !piece.done; piece = await reader.read()) {
    parts.push(new Uint8Array(piece.value))
    receivedBytes += piece.value.byteLength
    onProgress?.({ receivedBytes, totalBytes })
  }
  return new Blob(parts)
}

/** Read afresh each time: the signal changes while a call waits. */
const isAborted = (signal: AbortSignal | undefined): boolean => signal?.aborted === true

/** By name, not by class: a `DOMException` is not an `Error` everywhere. */
const namedError = (error: unknown, name: string): boolean => typeof error === 'object' && error !== null && 'name' in error && error.name === name

/** How long a file waits in memory for the tap the browser asked for. */
const WAITING_TIME_MS = 120_000

interface WaitingFile {
  readonly request: string
  readonly file: File
  readonly expiry: ReturnType<typeof setTimeout>
}
let waiting: WaitingFile | null = null

/** The credential counts: the bytes one person was allowed to read are not given to the next. */
const requestOf = ({ url, headers, fileName, mime }: TemporaryShareTarget): string => JSON.stringify([url, fileName, mime, headers ?? null])

/** The file the last call left for this very request. Whatever was waiting is let go. */
function takeWaiting(target: TemporaryShareTarget): File | null {
  const held = waiting
  waiting = null
  if (held === null) return null
  clearTimeout(held.expiry)
  return held.request === requestOf(target) ? held.file : null
}

function keepWaiting(target: TemporaryShareTarget, file: File): void {
  if (waiting !== null) clearTimeout(waiting.expiry)
  waiting = { request: requestOf(target), file, expiry: setTimeout(() => (waiting = null), WAITING_TIME_MS) }
}

/** `null` when the hub refused it. */
async function fetchFile({ url, headers, fileName, mime }: TemporaryShareTarget, { onProgress, signal }: KitShareTemporaryOptions): Promise<File | null> {
  // `no-store`: the browser keeps no copy either.
  const response = await fetch(url, { cache: 'no-store', ...(headers === undefined ? {} : { headers }), ...(signal === undefined ? {} : { signal }) })
  return response.ok ? new File([await readBody(response, onProgress)], fileName, { type: mime }) : null
}

async function shareInBrowser(target: TemporaryShareTarget, options: KitShareTemporaryOptions): Promise<KitShareTemporaryResult> {
  if (!canShareFile({ fileName: target.fileName, mimeType: target.mime })) return 'unavailable'
  const file = takeWaiting(target) ?? (await fetchFile(target, options))
  if (file === null) return 'failed'
  if (isAborted(options.signal)) return 'cancelled'
  try {
    await navigator.share({ files: [file] })
    return 'shared'
  } catch (error) {
    if (!namedError(error, 'NotAllowedError')) throw error
    keepWaiting(target, file)
    return 'needs-tap'
  }
}

/** Never throws. */
export async function shareTemporaryCopy(target: TemporaryShareTarget, options: KitShareTemporaryOptions = {}): Promise<KitShareTemporaryResult> {
  if (isAborted(options.signal)) return 'cancelled'
  try {
    return Platform.OS === 'web' ? await shareInBrowser(target, options) : await shareOnPhone(target, options)
  } catch (error) {
    if (isAborted(options.signal) || namedError(error, 'AbortError')) return 'cancelled'
    log.warn('kit-share-temporary', 'share failed', { error: error instanceof Error ? error.message : String(error) })
    return 'failed'
  }
}
