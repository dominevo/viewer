/**
 * kit-photo-desk — the one place of the shell where a photo is taken and drawn anew (planning#1665). Pure: what needs a
 * screen is done by `KitPhotoHost.tsx`, which is mounted once and draws what this asks for.
 *
 * - SHRINK. The photo is opened by a bundled page that reaches nothing (`assets/photos/shrink-page.html`): it decodes a
 *   file somebody else made, away from the app, and gives back a smaller JPEG drawn from its pixels, so nothing the file
 *   said about itself comes along. The page is there only while there is work, one photo at a time.
 * - The page is told the photo in parts, the next one after it took the one before: a phone's bridge carries text only.
 * - CAPTURE. One screen of the camera at a time; whoever asks while it is open gets nothing.
 * - Nobody is left waiting: without a host, when the page ends, and after `SHRINK_WAIT_MS`, the answer is `failed`. A page
 *   the system ended while it was drawing is one whose photo needs too much memory: `too-large`, as it would end again.
 */
import { bytesToBase64 } from '../lib/bytes-to-base64.js'
import { base64ToBytes, type PhotoFormat } from './kit-photo-bytes.js'
import type { LockedPageBroken } from '../components/locked-page/locked-page-props.js'
import { field } from './kit-ai-parse.js'
import type { AiTimerClear, AiTimers } from './kit-ai-timers.js'
import { KIT_PHOTO_MAX_BYTES } from './kit-photos-model.js'

export interface ShrinkStep {
  /** The most pixels of the longer side. */
  readonly side: number
  readonly quality: number
}
/** The first that fits is taken. */
export const SHRINK_STEPS: readonly ShrinkStep[] = [
  { side: 1600, quality: 0.85 },
  { side: 1600, quality: 0.7 },
  { side: 1280, quality: 0.65 },
  { side: 1024, quality: 0.5 },
]
/** A small file can say that it has any size: one with more pixels than any camera's is not drawn. */
export const SHRINK_MAX_PIXELS = 120_000_000
/** One part of a photo. A multiple of 3, so every part is whole base64. */
export const SHRINK_PART_BYTES = 768 * 1024
export const SHRINK_WAIT_MS = 45_000

export type ShrinkFailure = 'unreadable' | 'too-large' | 'failed'
export type ShrinkResult = { readonly ok: true; readonly jpeg: Uint8Array } | { readonly ok: false; readonly why: ShrinkFailure }

export type CaptureResult =
  | { readonly state: 'taken'; readonly photo: Uint8Array }
  | { readonly state: 'closed' }
  | { readonly state: 'permission-denied' }
  | { readonly state: 'failed' }

export interface ShrinkPort {
  readonly send: (message: object) => void
}

/** What the host draws. A new object at every change. */
export interface PhotoDeskView {
  /** The page to draw; another number is another page. `null`: none. */
  readonly page: number | null
  /** The camera's screen to draw. */
  readonly capture: number | null
}

export interface PhotoDesk {
  shrink(photo: Uint8Array, format: PhotoFormat): Promise<ShrinkResult>
  capture(): Promise<CaptureResult>
  view(): PhotoDeskView
  subscribe(listener: () => void): () => void
  /** The host is mounted. What is waiting when it goes ends as `failed`. */
  setHost(mounted: boolean): void
  setPort(page: number, port: ShrinkPort | null): void
  hear(page: number, raw: unknown): void
  broken(page: number, why: LockedPageBroken): void
  captured(capture: number, result: CaptureResult): void
}

interface Job {
  readonly id: number
  readonly photo: Uint8Array
  readonly format: PhotoFormat
  readonly done: (result: ShrinkResult) => void
}

const FAILED: ShrinkResult = { ok: false, why: 'failed' }

function said(raw: unknown): unknown {
  if (typeof raw !== 'string') return null
  try {
    const parsed: unknown = JSON.parse(raw)
    return parsed
  } catch {
    return null
  }
}

export function createPhotoDesk(timers: AiTimers): PhotoDesk {
  let hosted = false
  let view: PhotoDeskView = { page: null, capture: null }
  let listeners: readonly (() => void)[] = []
  let numbers = 0
  let queue: readonly Job[] = []
  let port: ShrinkPort | null = null
  let ready = false
  let sent = 0
  /** The page has the whole photo. */
  let drawing = false
  let clearWait: AiTimerClear = () => undefined
  let endCapture: ((result: CaptureResult) => void) | null = null

  const next = (): number => {
    numbers += 1
    return numbers
  }
  const show = (change: Partial<PhotoDeskView>): void => {
    view = { ...view, ...change }
    for (const listener of listeners) listener()
  }

  const sendPart = (job: Job): void => {
    if (sent >= job.photo.byteLength) {
      drawing = true
      port?.send({ t: 'end', job: job.id })
      return
    }
    const part = job.photo.subarray(sent, sent + SHRINK_PART_BYTES)
    sent += part.byteLength
    port?.send({ t: 'part', job: job.id, b64: bytesToBase64(part) })
  }

  /** Hands the first photo to the page, once the page is there. */
  const begin = (): void => {
    const job = queue[0]
    if (job === undefined || port === null || !ready) return
    sent = 0
    drawing = false
    port.send({ t: 'begin', job: job.id, format: job.format, steps: SHRINK_STEPS, maxBytes: KIT_PHOTO_MAX_BYTES, maxPixels: SHRINK_MAX_PIXELS })
    sendPart(job)
  }

  /** `another`: the page is spent, the next photo gets a new one. */
  const finish = (result: ShrinkResult, another: boolean): void => {
    const [job, ...rest] = queue
    if (job === undefined) return
    clearWait()
    queue = rest
    drawing = false
    if (another || rest.length === 0) {
      port = null
      ready = false
      show({ page: rest.length === 0 ? null : next() })
    }
    job.done(result)
    if (rest.length > 0) {
      wait()
      begin()
    }
  }
  const wait = (): void => {
    clearWait()
    clearWait = timers.set(() => finish(FAILED, true), SHRINK_WAIT_MS)
  }

  const captured = (result: CaptureResult): void => {
    const end = endCapture
    endCapture = null
    show({ capture: null })
    end?.(result)
  }

  return {
    shrink(photo, format) {
      if (!hosted) return Promise.resolve(FAILED)
      return new Promise((done) => {
        queue = [...queue, { id: next(), photo, format, done }]
        if (queue.length > 1) return
        wait()
        show({ page: next() })
      })
    },
    capture() {
      if (!hosted) return Promise.resolve({ state: 'failed' })
      if (endCapture !== null) return Promise.resolve({ state: 'closed' })
      return new Promise((done) => {
        endCapture = done
        show({ capture: next() })
      })
    },
    view: () => view,
    subscribe(listener) {
      listeners = [...listeners, listener]
      return () => {
        listeners = listeners.filter((other) => other !== listener)
      }
    },
    setHost(mounted) {
      hosted = mounted
      if (mounted) return
      while (queue.length > 0) finish(FAILED, true)
      if (endCapture !== null) captured({ state: 'closed' })
    },
    setPort(page, given) {
      if (page !== view.page) return
      port = given
      begin()
    },
    hear(page, raw) {
      if (page !== view.page) return
      const message = said(raw)
      const kind = field(message, 't')
      if (kind === 'ready') {
        if (ready) return
        ready = true
        begin()
        return
      }
      const job = queue[0]
      if (job === undefined || field(message, 'job') !== job.id) return
      if (kind === 'taken') return sendPart(job)
      if (kind === 'no') {
        const why = field(message, 'why')
        return finish({ ok: false, why: why === 'unreadable' || why === 'too-large' ? why : 'failed' }, false)
      }
      if (kind !== 'done') return
      const b64 = field(message, 'b64')
      const jpeg = typeof b64 === 'string' ? base64ToBytes(b64) : null
      finish(jpeg === null ? FAILED : { ok: true, jpeg }, false)
    },
    broken(page, why) {
      if (page === view.page) finish(why === 'process-ended' && drawing ? { ok: false, why: 'too-large' } : FAILED, true)
    },
    captured(capture, result) {
      if (capture === view.capture) captured(result)
    },
  }
}

const realTimers: AiTimers = {
  set(run, ms) {
    const timer = setTimeout(run, ms)
    return () => clearTimeout(timer)
  },
}

/** The one desk of this shell. Making it does nothing. */
export const photoDesk: PhotoDesk = createPhotoDesk(realTimers)
