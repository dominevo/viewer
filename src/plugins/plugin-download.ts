/**
 * plugin-download — brings the file of one build from the hub (planning#909): one request however many ask, given up
 * when nothing arrives, and by checksum where the hub gives one.
 */
import { foregroundTimeout } from '../lib/foreground-timeout.js'
import type { PluginRef } from './plugin-ref.js'

/** What a request says while it runs, so that a slow one is told apart from one that stalls. */
export interface DownloadWatch {
  /** Something arrived. */
  readonly heard: () => void
  /** The rest arrives in one piece: nothing will be heard until its end. */
  readonly blind: () => void
}

/** `signal` ends the request when it is given up. */
export type FetchText = (uri: string, headers: Record<string, string> | undefined, signal: AbortSignal, watch: DownloadWatch, ref: PluginRef) => Promise<string>

/** A download that brings nothing for this long is given up. One that is only slow goes on: a new one starts from zero. */
export const APP_DOWNLOAD_SILENCE_MS = 30_000

const BLIND_FLOOR_MS = 120_000
/** 16 KB a second: slower than any connection an app is usable on. */
const BLIND_BYTES_PER_MS = 16

/**
 * How long a download may take that cannot say its progress. `fetch` hands over the body piece by piece on every
 * platform this app ships on; this is for an engine that has no stream or cannot decode one.
 */
export function downloadLimitMs(bytes: number | null): number {
  return Math.max(BLIND_FLOOR_MS, (bytes ?? 0) / BLIND_BYTES_PER_MS)
}

interface Download {
  /** The request that took its place, for who already waited. */
  replacedBy: Download | null
  readonly text: Promise<string>
  readonly abort: (reason: Error) => void
  /** Calls `onSilent` once nothing arrived for `ms`, from now on. The answer ends the watch. */
  readonly watch: (ms: number, onSilent: () => void) => () => void
}
const downloads = new Map<string, Download>()

function startDownload(key: string, ref: PluginRef, fetchText: FetchText): Download {
  const { request, bytes } = ref
  const controller = new AbortController()
  let abort: (reason: Error) => void = () => undefined
  // Raced, not only aborted: a request that ignores its signal must still end here.
  const given = new Promise<never>((_resolve, reject) => {
    abort = (reason) => {
      reject(reason)
      controller.abort()
    }
  })
  let blind = false
  const rearms = new Set<() => void>()
  const heard = (): void => rearms.forEach((rearm) => rearm())
  const watch: Download['watch'] = (ms, onSilent) => {
    let stop = (): void => undefined
    const arm = (): void => {
      stop()
      stop = foregroundTimeout(onSilent, blind ? downloadLimitMs(bytes) : ms)
    }
    rearms.add(arm)
    arm()
    return () => {
      rearms.delete(arm)
      stop()
    }
  }
  const unwatch = watch(APP_DOWNLOAD_SILENCE_MS, () => abort(new Error('the download stalled'))) // i18n-ok: logged diagnostic, never drawn
  const says: DownloadWatch = {
    heard,
    blind: () => {
      blind = true
      heard()
    },
  }
  const text = Promise.race([fetchText(request.uri, request.headers, controller.signal, says, ref), given]).finally(() => {
    unwatch()
    if (downloads.get(key) === download) downloads.delete(key)
  })
  const download: Download = { replacedBy: null, text, abort, watch }
  return download
}

/**
 * Downloads a build once, however many ask for it at the same time (the frame and the background check), per address:
 * the hub by another route is another request. `again` replaces the one under way, and who waited for it gets the new one.
 * With `patienceMs` the caller stops waiting after that much silence, and the download goes on for the others.
 */
export function downloadOnce(ref: PluginRef, fetchText: FetchText, again = false, patienceMs: number | null = null): Promise<string> {
  const key = `${ref.cacheKey} ${ref.request.uri}`
  const current = downloads.get(key)
  if (current !== undefined && !again) return follow(current, patienceMs)
  const next = startDownload(key, ref, fetchText)
  downloads.set(key, next)
  if (current !== undefined) {
    current.replacedBy = next
    current.abort(new Error('replaced by a new request')) // i18n-ok: logged diagnostic, never drawn
  }
  return follow(next, patienceMs)
}

async function follow(download: Download, patienceMs: number | null): Promise<string> {
  let unwatch = (): void => undefined
  try {
    if (patienceMs === null) return await download.text
    const silent = new Promise<never>((_resolve, reject) => {
      unwatch = download.watch(patienceMs, () => reject(new Error('the hub is silent'))) // i18n-ok: logged diagnostic, never drawn
    })
    return await Promise.race([download.text, silent])
  } catch (e) {
    if (download.replacedBy !== null) return follow(download.replacedBy, patienceMs)
    throw e
  } finally {
    unwatch()
  }
}

interface PluginResponse {
  readonly ok: boolean
  readonly status: number
  readonly body?: ReadableStream<Uint8Array> | null
  text(): Promise<string>
}
type FetchLike = (uri: string, init?: { readonly headers?: Record<string, string>; readonly cache?: 'no-store'; readonly signal?: AbortSignal }) => Promise<PluginResponse>

/** The hub's file is not the build that was asked (HTTP 409): its list has to be read again. */
export class BuildMovedError extends Error {}

/** The hub refused the checksum itself (HTTP 400): a fault of this app, which asking again does not mend. */
export class InvalidChecksumError extends Error {}

function joinBytes(pieces: readonly Uint8Array[]): Uint8Array {
  const all = new Uint8Array(pieces.reduce((sum, piece) => sum + piece.byteLength, 0))
  let at = 0
  for (const piece of pieces) {
    all.set(piece, at)
    at += piece.byteLength
  }
  return all
}

/** The body as text, saying each piece as it arrives. */
async function readText(response: PluginResponse, watch: DownloadWatch | undefined): Promise<string> {
  const { body } = response
  if (watch === undefined || body === undefined || body === null || typeof TextDecoder === 'undefined') {
    watch?.blind()
    return response.text()
  }
  watch.heard()
  const reader = body.getReader()
  const pieces: Uint8Array[] = []
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return new TextDecoder().decode(joinBytes(pieces))
    watch.heard()
    pieces.push(value)
  }
}

/**
 * Downloads a bundle. The hub serves it at one URL per build with a day of HTTP caching, so a rebuild
 * could come back as the OLD source and be stored under the NEW version: the URL carries the version
 * and the request bypasses the HTTP cache. The version cache is ours. With a checksum the URL asks for
 * those very bytes, and the hub refuses when its file is another one.
 */
export async function fetchPluginText(uri: string, { version, sha256 }: Pick<PluginRef, 'version' | 'sha256'>, headers: Record<string, string> | undefined, doFetch: FetchLike, signal?: AbortSignal, watch?: DownloadWatch): Promise<string> {
  const url = `${uri}${uri.includes('?') ? '&' : '?'}${sha256 === null ? `v=${encodeURIComponent(version)}` : `sha256=${sha256}`}`
  const response = await doFetch(url, { cache: 'no-store', ...(headers !== undefined ? { headers } : {}), ...(signal !== undefined ? { signal } : {}) })
  if (sha256 !== null && response.status === 409) throw new BuildMovedError('the hub has another build now') // i18n-ok: logged diagnostic, never drawn
  if (sha256 !== null && response.status === 400) throw new InvalidChecksumError('the hub refused the checksum') // i18n-ok: logged diagnostic, never drawn
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return readText(response, watch)
}
