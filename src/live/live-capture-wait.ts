/**
 * The host's wait for a stopped live recording to come back from the embed.
 *
 * The clip travels as base64 in chunked `postMessage`s, so how long it takes
 * grows with the clip. A fixed deadline from the `stop` command turned a long
 * recording into "cannot record the live view" while the recording had in fact
 * been made and was still arriving (planning#1337). The deadline is therefore
 * IDLE time: every message of the capture pushes it back, and only silence
 * ends the wait.
 */

/** Silence after which the wait gives up. */
export const LIVE_CAPTURE_IDLE_MS = 20_000

export interface LiveClipBytes {
  readonly mime: string
  readonly base64: string
}

export interface LiveCaptureWait {
  readonly promise: Promise<LiveClipBytes>
  readonly resolve: (clip: LiveClipBytes) => void
  readonly reject: (err: Error) => void
  /** The embed said something about this capture: push the deadline back. */
  readonly touch: () => void
}

export function createLiveCaptureWait(
  idleMs: number = LIVE_CAPTURE_IDLE_MS,
  onTimeout: () => void = () => undefined,
): LiveCaptureWait {
  let timer: ReturnType<typeof setTimeout> | null = null
  let settled = false
  let resolveOuter: (clip: LiveClipBytes) => void = () => undefined
  let rejectOuter: (err: Error) => void = () => undefined
  const promise = new Promise<LiveClipBytes>((resolve, reject) => {
    resolveOuter = resolve
    rejectOuter = reject
  })
  const clear = (): void => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }
  const arm = (): void => {
    clear()
    timer = setTimeout(() => {
      if (settled) return
      settled = true
      onTimeout()
      rejectOuter(new Error('capture timeout'))
    }, idleMs)
  }
  arm()
  return {
    promise,
    resolve: (clip) => {
      if (settled) return
      settled = true
      clear()
      resolveOuter(clip)
    },
    reject: (err) => {
      if (settled) return
      settled = true
      clear()
      rejectOuter(err)
    },
    touch: () => {
      if (!settled) arm()
    },
  }
}
